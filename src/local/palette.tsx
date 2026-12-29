// ⌘K, as the design prototype has it: jump to a page or a project, or start something. Opens from the left
// menu's "Jump to…" or ⌘K anywhere on the home screens; arrows and Enter pick, Esc closes.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { go, projectsApi, projectUrl } from "./projects/api";
import { ChevIcon, FolderIcon, PlusIcon, SearchIcon } from "./proto-icons";

type Item = {
  name: string;
  icon: React.FC<{ className?: string }>;
  run: () => void;
};
const PAGES: [string, string][] = [
  ["Home", "/"],
  ["Projects", "/?home=projects"],
  ["Library", "/?home=library"],
  ["Inspiration", "/?home=inspiration"],
  ["Brand", "/?home=brand"],
  ["Workflows", "/?home=workflows"],
  ["Sounds", "/?home=sounds"],
  ["Settings", "/?home=settings"],
];

export const Palette: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    void projectsApi
      .cards()
      .then((c) =>
        setProjects(
          c
            .filter((x) => x.kind === "project")
            .map((x) => ({ id: x.id, name: x.name })),
        ),
      )
      .catch(() => {});
  }, []);
  const groups = useMemo(() => {
    const has = (x: Item) =>
      x.name.toLowerCase().includes(q.trim().toLowerCase());
    return (
      [
        [
          "Navigate",
          [
            ...PAGES.map(([name, url]) => ({
              name,
              icon: ChevIcon,
              run: () => go(url),
            })),
            ...projects.map((p) => ({
              name: p.name,
              icon: FolderIcon,
              run: () => go(projectUrl(p.id)),
            })),
          ],
        ],
        [
          "Actions",
          [
            {
              name: "Start a project from footage",
              icon: PlusIcon,
              run: () => go(`/?home=projects&new=${Date.now()}`),
            },
            {
              name: "Search footage",
              icon: SearchIcon,
              run: () => go("/?home=library&find=1"),
            },
          ],
        ],
      ] as [string, Item[]][]
    )
      .map(([g, items]) => [g, items.filter(has)] as [string, Item[]])
      .filter(([, items]) => items.length);
  }, [q, projects]);
  const flat = groups.flatMap(([, items]) => items);
  const pick = (x: Item | undefined) => x && (onClose(), x.run());
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown")
      (e.preventDefault(), setAt((i) => Math.min(flat.length - 1, i + 1)));
    else if (e.key === "ArrowUp")
      (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
    else if (e.key === "Enter") pick(flat[at]);
  };
  let n = -1;
  return createPortal(
    <div className="proto">
      <div
        className="palette-h"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        <div className="pal-card">
          <div className="pal-search">
            <SearchIcon />
            <input
              ref={input}
              value={q}
              onChange={(e) => (setQ(e.target.value), setAt(0))}
              onKeyDown={key}
              placeholder="Jump to a page or project…"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="kbd">Esc</span>
          </div>
          <div className="pal-list">
            {groups.map(([g, items]) => (
              <React.Fragment key={g}>
                <div className="pal-g">{g}</div>
                {items.map((x) => {
                  const i = ++n;
                  return (
                    <div
                      key={g + x.name + i}
                      className={`pal-i ${i === at ? "on" : ""}`}
                      onMouseEnter={() => setAt(i)}
                      onClick={() => pick(x)}
                    >
                      <x.icon />
                      <span>{x.name}</span>
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
            {!flat.length && <div className="pal-g">Nothing matches “{q}”</div>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
