// Walks folders on disk to choose one, or one file of a kind when `file` is given.
import { ChevronRight, CornerLeftUp, FileVideo, Folder } from "lucide-react";
import React, { useEffect } from "react";
import { FolderPath, ListSkeleton, Places, useListing, type Listing } from "./media-panel";
import { go } from "./projects/api";

// `start` is where it opens (else where it was last left); `onListing` hands over the open folder's contents.
export const FolderPicker: React.FC<{ start?: string | null; onFolder?: (dir: string) => void; onListing?: (l: Listing) => void; file?: RegExp; chosen?: string | null; onFile?: (path: string) => void }> = ({ start, onFolder, onListing, file, chosen, onFile }) => {
  const { listing, error, open } = useListing(start);
  const dir = listing?.dir;
  useEffect(() => {
    if (dir) onFolder?.(dir);
  }, [dir]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (listing) onListing?.(listing);
  }, [listing]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirs = listing?.entries.filter((e) => e.type === "dir") ?? [];
  const files = file ? (listing?.entries.filter((e) => e.type === "media" && file.test(e.name)) ?? []) : [];
  return (
    <div className="space-y-2">
      <Places onOpen={(p) => void open(p)} />
      <div className="overflow-hidden rounded-app border border-app-hairline bg-app-bg">
        <div className="border-b border-app-hairline px-2.5 py-1.5">
          <FolderPath dir={dir} />
        </div>
        <div className="h-44 overflow-y-auto py-1">
          {error && <div className="px-3 py-2 text-[12px] text-amber-600">{error}</div>}
          {!listing && !error && <ListSkeleton />}
          {listing?.parent && (
            <button type="button" className="le-row h-7 text-ink-2" onClick={() => void open(listing.parent)}>
              <CornerLeftUp className="size-3.5 shrink-0" />
              Parent folder
            </button>
          )}
          {dirs.map((e) => (
            <button type="button" key={e.path} className="le-row group h-7" onClick={() => void open(e.path)}>
              <Folder className="size-3.5 shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
            </button>
          ))}
          {files.map((e) => (
            <button type="button" key={e.path} aria-pressed={chosen === e.path} className={`le-row h-7 ${chosen === e.path ? "bg-app-accent/15 text-ink" : ""}`} onClick={() => onFile?.(e.path)}>
              <FileVideo className="size-3.5 shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
            </button>
          ))}
        </div>
      </div>
      {/* The app opens only the folders in Settings, so a drive that isn't there can't be browsed here. */}
      <p className="text-[12px] text-ink-3">
        Footage on another drive?{" "}
        <button type="button" className="font-medium text-app-accent hover:underline" onClick={() => go("/?home=settings")}>
          Add it in Settings → Folders
        </button>
      </p>
    </div>
  );
};
