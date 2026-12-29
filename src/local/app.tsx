// Connie's shell. With ?project=<path> it opens that file in the editor (media
// browser on the left, live reload from disk, render/XML export in the header); without one it
// shows the home screens: projects, one project's clips, inspiration, library and settings.
import type { PlayerRef } from "@remotion/player";
import { Loader2, TriangleAlert, Upload } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast, Toaster } from "sonner";
import { ActionRow } from "@/components/nle-editor/editor/action-row/action-row";
import { AutoSave } from "@/components/nle-editor/editor/auto-save";
import { UseLocalCachedAssets } from "@/components/nle-editor/editor/caching/use-local-cached-assets";
import { ContextProvider } from "@/components/nle-editor/editor/context-provider";
import { PlayerScrubProvider } from "@/components/nle-editor/editor/context/player-scrub-context";
import { DragOverlayProvider } from "@/components/nle-editor/editor/drag-overlay-provider";
import "@/components/nle-editor/editor/editor-starter.css";
import "./proto.css";
import { ForceSpecificCursor } from "@/components/nle-editor/editor/force-specific-cursor";
import { PreviewSizeProvider } from "@/components/nle-editor/editor/preview-size-provider";
import { triggerBackendRender } from "@/components/nle-editor/editor/rendering/render-state";
import exportService from "@/services/export.service";
import { saveState } from "@/components/nle-editor/editor/state/persistance";
import { ensureCanonicalTrackLayout } from "@/components/nle-editor/editor/tracks/track-kinds";
import { getCompositionDuration } from "@/components/nle-editor/editor/utils/get-composition-duration";
import { useFps, useFullState, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import { WaitForInitialized } from "@/components/nle-editor/editor/wait-for-initialized";
import { ActivityPill } from "./activity-pill";
import { DirectorView } from "./director/director-view";
import { DirectorProvider } from "./director/provider";
import { EditorView } from "./paper/editor-view";
import { Palette } from "./palette";
import { BoardIcon, BrandIcon, FlowIcon, FolderIcon, GearIcon, HomeIcon, SearchIcon, SparkIcon } from "./proto-icons";
import { HoldToCompare } from "./paper/hold-to-compare";
import { TopBar, type EditorView as EditorViewName } from "./paper/top-bar";
import { getProjectName, getProjectPath, watchProject } from "./project-api";
import { LibrarySection } from "./library-section";
import { InspirationSection } from "./inspiration-section";
import { BrandSection } from "./brand-section";
import { SoundsSection, WorkflowsSection } from "./packs-pages";
import { ConnieHome } from "./projects/connie-home";
import { go } from "./projects/api";
import { ProjectsHome } from "./projects/home";
import { ProjectPage } from "./projects/project-page";
import { ClipReview } from "./review/clip-review";
import { ReviewSection } from "./review/review-section";
import { SettingsSection } from "./settings-section";
import { TrendBuild } from "./trends/build-screen";
import { LocalTranscriptsProvider } from "./transcripts";

// Swaps in the file's contents when it changes on disk (Claude editing the JSON). Undoable.
const LiveReload: React.FC = () => {
  const { setState } = useWriteContext();
  useEffect(
    () =>
      watchProject((next) => {
        setState({
          commitToUndoStack: true,
          update: (s) => {
            const tracks = ensureCanonicalTrackLayout(next.tracks);
            return {
              ...s,
              undoableState: { ...next, tracks },
              selectedItems: s.selectedItems.filter((id) => id in next.items),
              assetStatus: Object.fromEntries(Object.keys(next.assets).map((id) => [id, s.assetStatus[id] ?? { type: "uploaded" as const }])),
            };
          },
        });
        toast("Reloaded from disk", { duration: 1500 });
      }),
    [setState],
  );
  return null;
};

// Answers at once and stays busy while this project's render is starting, queued or running,
// so a second click can't queue another; the server also joins a repeat request to the running one.
const ExportButton: React.FC = () => {
  const state = useFullState();
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const [starting, setStarting] = useState(false);
  const guard = useRef(false);
  const active = state.renderingTasks.find((t) => t.status.type === "render-initiated" || t.status.type === "in-progress");
  const progress = active?.status.type === "in-progress" ? Math.round(active.status.overallProgress * 100) : 0;
  const busy = starting || !!active;

  // After a reload mid-export, pick the running render back up so the button keeps its progress.
  // Once per page: setState changes identity on every edit, and each run would follow the render again.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    void exportService.findRunningExport().then((exportId) => {
      if (!exportId) return;
      void triggerBackendRender({ projectId: 0, projectName: getProjectName(), compositionDurationInSeconds: getCompositionDuration(Object.values(state.undoableState.items)) / fps, setState, exportId });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the editor opens
  }, [setState]);

  const render = async () => {
    if (guard.current || active) return;
    guard.current = true;
    setStarting(true);
    try {
      await saveState(state.undoableState, state.assetStatus);
      void triggerBackendRender({
        projectId: 0,
        projectName: getProjectName(),
        compositionDurationInSeconds: getCompositionDuration(Object.values(state.undoableState.items)) / fps,
        setState,
      });
    } finally {
      guard.current = false;
      setStarting(false);
    }
  };

  return (
    <button className="le-btn-primary h-9 rounded-[12px] px-4 text-[13px] disabled:opacity-80" disabled={busy} aria-busy={busy} onClick={() => void render()}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
      {!busy ? "Export" : progress > 0 ? `Exporting ${progress}%` : "Starting export"}
    </button>
  );
};

// Director (watch and comment) or Editor (every layer). A link can ask for one with &view=; otherwise the last used.
const VIEW_STORE = "local-editor:view";
const initialView = (): EditorViewName => {
  const asked = new URLSearchParams(location.search).get("view") ?? localStorage.getItem(VIEW_STORE);
  return asked === "editor" ? "editor" : "director";
};

const EditorScreen: React.FC = () => {
  const playerRef = useRef<PlayerRef | null>(null);
  const [view, setView] = useState<EditorViewName>(initialView);
  useEffect(() => localStorage.setItem(VIEW_STORE, view), [view]);
  // Each view mounts its own player, so the playhead is carried across by hand.
  const changeView = (v: EditorViewName) => {
    const frame = playerRef.current?.getCurrentFrame() ?? 0;
    const old = playerRef.current;
    setView(v);
    const restore = () => (playerRef.current && playerRef.current !== old ? playerRef.current.seekTo(frame) : requestAnimationFrame(restore));
    if (v !== view) requestAnimationFrame(restore);
  };
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    document.title = `${getProjectPath()?.split("/").pop()?.replace(/\.editor\.json$/, "")} · Connie`;
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app-canvas text-ink">
      <ContextProvider>
        <WaitForInitialized>
          <LocalTranscriptsProvider>
          <DirectorProvider>
          <DragOverlayProvider playerRef={playerRef}>
            <PlayerScrubProvider playerRef={playerRef}>
              <PreviewSizeProvider>
                <TopBar
                  view={view}
                  onView={changeView}
                  left={
                    saveError && (
                      <div role="alert" title={saveError} className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-red-600">
                        <TriangleAlert className="size-3.5" />
                        Not saved
                      </div>
                    )
                  }
                  right={
                    <>
                      <ActivityPill />
                      {view === "editor" && <ActionRow playerRef={playerRef} />}
                      <ExportButton />
                    </>
                  }
                />
                {view === "director" ? <DirectorView playerRef={playerRef} /> : <EditorView playerRef={playerRef} />}
              </PreviewSizeProvider>
              <AutoSave onResult={setSaveError} />
              <LiveReload />
              <HoldToCompare />
            </PlayerScrubProvider>
          </DragOverlayProvider>
          </DirectorProvider>
          </LocalTranscriptsProvider>
        </WaitForInitialized>
        <ForceSpecificCursor />
        <UseLocalCachedAssets />
        <Toaster theme="light" />
      </ContextProvider>
    </div>
  );
};

type HomeSection = "home" | "projects" | "library" | "inspiration" | "workflows" | "brand" | "sounds" | "settings";
// The left menu, grouped as the design prototype has it. Sounds is reached from Library and ⌘K, not the menu.
const HOME_SECTIONS: { id: HomeSection; label: string; icon: React.ComponentType<{ className?: string }>; group?: 1 | 2 }[] = [
  { id: "home", label: "Home", icon: HomeIcon, group: 1 },
  { id: "projects", label: "Projects", icon: BoardIcon, group: 1 },
  { id: "library", label: "Library", icon: FolderIcon, group: 1 },
  { id: "inspiration", label: "Inspiration", icon: SparkIcon, group: 1 },
  { id: "brand", label: "Brand", icon: BrandIcon, group: 2 },
  { id: "workflows", label: "Workflows", icon: FlowIcon, group: 2 },
  { id: "sounds", label: "Sounds", icon: FolderIcon },
  { id: "settings", label: "Settings", icon: GearIcon },
];

// The home screens live in the address: ?home=<section>, ?p=<project>, ?board=<review episode>. No address is Home.
const useAddress = () => {
  const [search, setSearch] = useState(location.search);
  useEffect(() => {
    const read = () => setSearch(location.search);
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  return new URLSearchParams(search);
};

const HomeScreen: React.FC = () => {
  const address = useAddress();
  const project = address.get("p");
  const board = address.get("board");
  // ?home=assets is the Library's old address.
  const asked = address.get("home") === "assets" ? "library" : address.get("home");
  const section: HomeSection = HOME_SECTIONS.find((s) => s.id === asked)?.id ?? "home";
  const main = useRef<HTMLElement>(null);
  const place = address.toString();
  const [jump, setJump] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && (e.preventDefault(), setJump((j) => !j));
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    main.current?.scrollTo(0, 0); // returns a promise in newer Chrome, so it can't be the effect's return value
  }, [place]);
  return (
    <div className="grid h-screen grid-cols-[216px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-app-canvas py-2.5 pr-2.5 text-[13px] text-ink">
      <div className="proto flex min-h-0 flex-col">
      <nav className="side flex-1">
        <button onClick={() => go("/")} className="side-brand" title="Home">
          <span className="mark" aria-hidden="true" />
          <span className="ph-name">Connie</span>
        </button>
        {([1, 2] as const).map((g) => (
          <React.Fragment key={g}>
            {g === 2 && <div className="side-sep" />}
            {HOME_SECTIONS.filter((x) => x.group === g).map((x) => (
              <NavItem key={x.id} {...x} on={section === x.id && !(project || board)} onClick={() => go(x.id === "home" ? "/" : `/?home=${x.id}`)} />
            ))}
          </React.Fragment>
        ))}
        <span className="side-fill" />
        <div className="mb-1 px-2">
          <ActivityPill />
        </div>
        <button className="nav nav-k" onClick={() => setJump(true)} title="Jump anywhere">
          <SearchIcon />
          <span>Jump to…</span>
          <span className="kbd">⌘K</span>
        </button>
        <NavItem {...HOME_SECTIONS.find((x) => x.id === "settings")!} on={section === "settings"} onClick={() => go("/?home=settings")} />
      </nav>
      </div>
      {jump && <Palette onClose={() => setJump(false)} />}
      <main ref={main} className="min-h-0 min-w-0 overflow-y-auto rounded-[18px] border border-app-hairline bg-white">
        <div className="mx-auto flex min-h-full max-w-[1240px] px-11 pb-20 pt-9">
          {board ? <ReviewSection key={board} board={board} /> : project ? <ProjectPage key={project} id={project} /> : section === "projects" ? <ProjectsHome key={address.get("new") ?? "list"} /> : null}
          {section === "inspiration" && <InspirationSection />}
          {section === "library" && <LibrarySection dir={address.get("dir")} shelf={address.get("shelf")} selects={address.has("selects")} />}
          {section === "home" && !(project || board) && <ConnieHome />}
          {section === "workflows" && <WorkflowsSection />}
          {section === "brand" && <BrandSection />}
          {section === "sounds" && <SoundsSection />}
          {section === "settings" && <SettingsSection />}
        </div>
      </main>
      <Toaster theme="light" />
    </div>
  );
};

const NavItem: React.FC<{ label: string; icon: React.ComponentType<{ className?: string }>; on: boolean; onClick: () => void }> = ({ label, icon: Icon, on, onClick }) => (
  <button onClick={onClick} aria-current={on ? "page" : undefined} className={`nav ${on ? "on" : ""}`}>
    <Icon />
    <span>{label}</span>
  </button>
);

// ?review=<episode>&clip=<key> is the editor's clip screen. The client's page is separate: /client/ (client/).
const route = new URLSearchParams(location.search);
export const App = () =>
  route.get("review") && route.get("clip") ? (
    <ClipReview ep={route.get("review")!} clipKey={route.get("clip")!} versionId={route.get("v")} />
  ) : route.get("trend") ? (
    <TrendBuild id={route.get("trend")!} />
  ) : getProjectPath() ? (
    <EditorScreen />
  ) : (
    <HomeScreen />
  );
