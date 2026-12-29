// Saved caption and text styles for the Captions and Text tabs, stored by the local server
// (GET/PUT /api/brand-guide, one JSON object). Upserts keep exactly one default
// per list.
import type {
  BrandCaptionStyle,
  BrandGuide,
  BrandStyleMeta,
  BrandTextStyle,
  UpsertBrandCaptionStyleInput,
  UpsertBrandTextStyleInput,
} from "@/types/brand-guide";

const ENDPOINT = "/api/brand-guide";

// Unknown keys in the stored object are carried through so a PUT never drops them.
const read = async (): Promise<BrandGuide> => {
  const res = await fetch(ENDPOINT);
  if (!res.ok) throw new Error(`Couldn't load saved styles (${res.status}).`);
  const raw = (await res.json()) as Partial<BrandGuide>;
  return { ...raw, captionStyles: raw.captionStyles ?? [], textStyles: raw.textStyles ?? [] };
};

const write = async (guide: BrandGuide) => {
  const res = await fetch(ENDPOINT, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(guide) });
  if (!res.ok) throw new Error(`Couldn't save styles (${res.status}).`);
};

// Read-modify-write runs one at a time so two quick saves can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
const mutate = <T>(fn: (guide: BrandGuide) => { guide: BrandGuide; result: T }): Promise<T> => {
  const run = queue.then(async () => {
    const { guide, result } = fn(await read());
    await write(guide);
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
};

// The changed style wins the default; an empty-default list promotes its first style.
const withSingleDefault = <T extends BrandStyleMeta>(list: T[], changedId: string, changedIsDefault: boolean): T[] => {
  let next = changedIsDefault ? list.map((s) => (s.id === changedId ? s : { ...s, isDefault: false })) : list;
  if (next.length > 0 && !next.some((s) => s.isDefault)) next = next.map((s, i) => (i === 0 ? { ...s, isDefault: true } : s));
  return next;
};

const upsertIn = <T extends BrandStyleMeta>(
  list: T[],
  input: { id?: string; name: string; whenToUse?: string; isDefault?: boolean },
  build: (meta: BrandStyleMeta, existing: T | null) => T,
): { list: T[]; entry: T } => {
  const now = new Date().toISOString();
  const idx = input.id != null ? list.findIndex((s) => s.id === input.id) : -1;
  const existing = idx === -1 ? null : list[idx];
  const entry = build(
    {
      id: existing?.id ?? crypto.randomUUID(),
      name: input.name,
      whenToUse: input.whenToUse ?? existing?.whenToUse ?? "",
      isDefault: input.isDefault ?? existing?.isDefault ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    },
    existing,
  );
  const next = idx === -1 ? [...list, entry] : list.map((s, i) => (i === idx ? entry : s));
  const normalized = withSingleDefault(next, entry.id, entry.isDefault);
  return { list: normalized, entry: normalized.find((s) => s.id === entry.id) ?? entry };
};

const removeFrom = <T extends BrandStyleMeta>(list: T[], id: string): T[] => {
  const filtered = list.filter((s) => s.id !== id);
  return withSingleDefault(filtered, filtered[0]?.id ?? "", false);
};

const brandGuideService = {
  getBrandGuide: (): Promise<BrandGuide> => read(),

  upsertCaptionStyle: (input: UpsertBrandCaptionStyleInput): Promise<BrandCaptionStyle> =>
    mutate((guide) => {
      const { list, entry } = upsertIn<BrandCaptionStyle>(guide.captionStyles, input, (meta) => ({ ...meta, style: input.style }));
      return { guide: { ...guide, captionStyles: list }, result: entry };
    }),

  deleteCaptionStyle: (styleId: string): Promise<void> =>
    mutate((guide) => ({ guide: { ...guide, captionStyles: removeFrom(guide.captionStyles, styleId) }, result: undefined })),

  upsertTextStyle: (input: UpsertBrandTextStyleInput): Promise<BrandTextStyle> =>
    mutate((guide) => {
      const { list, entry } = upsertIn<BrandTextStyle>(guide.textStyles, input, (meta, existing) => ({
        ...meta,
        role: input.role ?? existing?.role,
        style: input.style,
      }));
      return { guide: { ...guide, textStyles: list }, result: entry };
    }),

  deleteTextStyle: (styleId: string): Promise<void> =>
    mutate((guide) => ({ guide: { ...guide, textStyles: removeFrom(guide.textStyles, styleId) }, result: undefined })),
};

export default brandGuideService;
