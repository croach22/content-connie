// Project → Premiere-importable FCP7 XML pointing at the full-res originals. Port of
// remotion-drafts/scripts/export-xml.ts to the editor's format: cuts, track layout, scale/position
// and volume travel; captions, text, grades and fades (anything drawn in React) do not.
import path from "node:path";
import { hydrateState, tracksToFile, type ProjectFile } from "../src/local/project-format";
import type { EditorStarterItem } from "../src/components/nle-editor/editor/items/item-type";
import type { VideoItem } from "../src/components/nle-editor/editor/items/video/video-item-type";
import type { AudioItem } from "../src/components/nle-editor/editor/items/audio/audio-item-type";
import { probe, type Probe } from "./media";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const projectToXml = async (file: ProjectFile) => {
  const { state } = file;
  const fps = state.fps;
  const W = state.compositionWidth, H = state.compositionHeight;
  const tb = Math.round(fps);
  const ntsc = Math.abs(fps - tb) > 0.001 ? "TRUE" : "FALSE";
  const rate = `<rate><timebase>${tb}</timebase><ntsc>${ntsc}</ntsc></rate>`;

  const probes: Record<string, Probe> = {};
  for (const a of Object.values(state.assets)) if (a.path) probes[a.id] = await probe(a.path);
  const media = (it: EditorStarterItem): it is VideoItem | AudioItem => (it.type === "video" || it.type === "audio") && Boolean(probes[it.assetId]);

  const fileSeen = new Set<string>();
  const fileXml = (assetId: string) => {
    const id = `file-${assetId}`;
    if (fileSeen.has(id)) return `<file id="${esc(id)}"/>`;
    fileSeen.add(id);
    const a = state.assets[assetId], p = probes[assetId];
    const frames = Math.round(p.durationInSeconds * fps);
    const video = p.kind === "video" ? `<video><samplecharacteristics>${rate}<width>${p.width}</width><height>${p.height}</height></samplecharacteristics></video>` : "";
    const audio = p.audioChannels ? `<audio><samplecharacteristics><depth>16</depth><samplerate>${p.audioSampleRate}</samplerate></samplecharacteristics><channelcount>${p.audioChannels}</channelcount></audio>` : "";
    return `<file id="${esc(id)}"><name>${esc(path.basename(a.path!))}</name><pathurl>file://localhost${encodeURI(a.path!)}</pathurl>${rate}<duration>${frames}</duration><media>${video}${audio}</media></file>`;
  };

  const gainOf = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));
  const levels = (g: number) =>
    Math.abs(g - 1) < 1e-4 ? "" : `<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><valuemin>0</valuemin><valuemax>3.98109</valuemax><value>${g}</value></parameter></effect></filter>`;
  const motion = (it: VideoItem) => {
    const p = probes[it.assetId];
    const scale = +((Math.max(it.width / p.width, it.height / p.height)) * 100).toFixed(3);
    const cx = (it.left + it.width / 2 - W / 2) / W, cy = (it.top + it.height / 2 - H / 2) / H;
    return `<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype><parameter><parameterid>scale</parameterid><name>Scale</name><valuemin>0</valuemin><valuemax>1000</valuemax><value>${scale}</value></parameter><parameter><parameterid>center</parameterid><name>Center</name><value><horiz>${cx}</horiz><vert>${cy}</vert></value></parameter></effect></filter>`;
  };
  const startOf = (it: VideoItem | AudioItem) => (it.type === "video" ? it.videoStartFromInSeconds : it.audioStartFromInSeconds);
  const clipBase = (it: VideoItem | AudioItem) => {
    const inF = Math.round(startOf(it) * fps);
    const name = path.basename(state.assets[it.assetId].path!);
    return `<name>${esc(name)}</name><enabled>TRUE</enabled><duration>${Math.round(probes[it.assetId].durationInSeconds * fps)}</duration>${rate}<start>${it.from}</start><end>${it.from + it.durationInFrames}</end><in>${inF}</in><out>${inF + it.durationInFrames}</out>`;
  };

  let nextId = 1;
  type XItem = { id: string; track: number; index: number; media: "video" | "audio"; xml: (links: string) => string; links?: string };
  const videoTracks: XItem[][] = [];
  const audioTracks: XItem[][] = [];

  // File order is already XML order: V1..Vn (bottom up), then A1..An. Normalised through the
  // editor's own mapping so older files with earlier track kinds export the same way.
  const fileTracks = tracksToFile(hydrateState(state, "").tracks);
  for (const t of fileTracks) {
    const its = t.items.map((id) => state.items[id]).filter(media).sort((a, b) => a.from - b.from);
    if (!its.length) continue;
    const isVisual = t.type === "video";
    const audible = (it: VideoItem | AudioItem) => !t.muted && gainOf(it.decibelAdjustment) > 0;
    const maxCh = Math.max(0, ...its.map((it) => (audible(it) ? probes[it.assetId].audioChannels : 0)));
    const aFirst = audioTracks.length;
    for (let i = 0; i < (isVisual ? maxCh : Math.max(maxCh, 2)); i++) audioTracks.push([]);
    const vt: XItem[] = [];
    if (isVisual) videoTracks.push(vt);
    for (const it of its) {
      const group: XItem[] = [];
      if (it.type === "video" && isVisual) {
        const id = `clipitem-${nextId++}`;
        const x: XItem = { id, media: "video", track: videoTracks.length, index: vt.length + 1, xml: (links) => `<clipitem id="${id}">${clipBase(it)}${fileXml(it.assetId)}${motion(it)}${links}</clipitem>` };
        vt.push(x);
        group.push(x);
      }
      for (let ch = 0; audible(it) && ch < probes[it.assetId].audioChannels; ch++) {
        const id = `clipitem-${nextId++}`;
        const at = audioTracks[aFirst + ch];
        const x: XItem = {
          id, media: "audio", track: aFirst + ch + 1, index: at.length + 1,
          xml: (links) => `<clipitem id="${id}">${clipBase(it)}${fileXml(it.assetId)}<sourcetrack><mediatype>audio</mediatype><trackindex>${ch + 1}</trackindex></sourcetrack>${levels(gainOf(it.decibelAdjustment))}${links}</clipitem>`,
        };
        at.push(x);
        group.push(x);
      }
      const links = group.length > 1 ? group.map((g) => `<link><linkclipref>${g.id}</linkclipref><mediatype>${g.media}</mediatype><trackindex>${g.track}</trackindex><clipindex>${g.index}</clipindex></link>`).join("") : "";
      for (const g of group) g.links = links;
    }
  }

  const duration = Math.max(1, ...Object.values(state.items).map((it) => it.from + it.durationInFrames));
  const trackXml = (items: XItem[], extra = "") => `<track>${extra}${items.map((i) => i.xml(i.links ?? "")).join("")}</track>`;
  const videoXml = videoTracks.map((t) => trackXml(t)).join("");
  const audioXml = audioTracks.map((t, i) => trackXml(t, `<outputchannelindex>${(i % 2) + 1}</outputchannelindex>`)).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="sequence-1"><name>${esc(file.name)}</name><duration>${duration}</duration>${rate}
<media><video><format><samplecharacteristics>${rate}<width>${W}</width><height>${H}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>${videoXml}</video>
<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>${audioXml}</audio></media></sequence></xmeml>
`;
};
