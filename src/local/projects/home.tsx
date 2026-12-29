// Projects, as the design prototype draws it: every project newest first, as a grid or a list.
// Review episodes and trend builds keep their own records and show here too.
import { FolderOpen } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "../ui/empty-state";
import { GridIcon, ListIcon } from "../proto-icons";
import { go, plural, projectsApi, type Card } from "./api";
import { NewProject } from "./new-project";

const opens = (c: Card) => (/^\/\?(p|board)=/.test(c.href) ? () => go(c.href) : undefined);

const subOf = (c: Card) => [c.client, c.kind === "project" ? (c.clips ? plural(c.clips, "video") : "No videos yet") : null].filter(Boolean).join(" · ");
const waitOf = (c: Card) => (c.progress?.waiting === "you" ? "you" : c.progress?.waiting === "connie" ? "Connie" : null);
const open = (c: Card) => (e: React.MouseEvent) => opens(c) && !(e.metaKey || e.ctrlKey) && (e.preventDefault(), opens(c)!());

// The prototype's one card: picture, name, account · videos, then its step and who it waits on.
const PCard: React.FC<{ c: Card; kind: "grid" }> = ({ c, kind }) => (
  <a className={`pcard is-${kind}`} href={c.href} onClick={open(c)}>
    <div className={`pp ${c.thumb ? "" : "blank"}`} style={c.thumb ? { backgroundImage: `url("${c.thumb}")` } : undefined} />
    <div className="pn">{c.name}</div>
    <div className="pa">{c.missing ? "Drive not connected" : subOf(c)}</div>
    {kind === "grid" ? (
      <span className="pst">
        <b>{columnOf(c)}</b>
        {waitOf(c) && <span className="pwt">Waiting on {waitOf(c)}</span>}
      </span>
    ) : (
      waitOf(c) && (
        <span className="pst">
          <span className="pwt">Waiting on {waitOf(c)}</span>
        </span>
      )
    )}
  </a>
);

const ProjectCards: React.FC<{ cards: Card[] }> = ({ cards }) => (
  <div className="pgrid">
    {cards.map((c) => (
      <PCard key={c.id} c={c} kind="grid" />
    ))}
  </div>
);

const useCards = () => {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => projectsApi.cards().then((c) => (setCards(c), setFailed(false))).catch(() => setFailed(true)), []);
  // Connie hands cuts over while this screen is open.
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 10000);
    return () => clearInterval(t);
  }, [load]);
  return { cards, failed, load };
};

// The same facts as the card, one row per project.
const ProjectRows: React.FC<{ cards: Card[] }> = ({ cards }) => (
  <table className="tbl">
    <thead>
      <tr>
        <th />
        <th>Project</th>
        <th>Account</th>
        <th>Videos</th>
        <th>Status</th>
        <th>Waiting on</th>
      </tr>
    </thead>
    <tbody>
      {cards.map((c) => (
        <tr key={c.id} className="v" onClick={() => (opens(c) ? opens(c)!() : (location.href = c.href))}>
          <td>
            <span className="th" style={c.thumb ? { backgroundImage: `url("${c.thumb}")` } : undefined} />
          </td>
          <td>{c.name}</td>
          <td>{c.client ?? ""}</td>
          <td>{c.kind === "project" ? c.clips || "—" : "—"}</td>
          <td>{c.missing ? "Drive not connected" : columnOf(c)}</td>
          <td>{waitOf(c) === "you" ? "You" : (waitOf(c) ?? "")}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

// The steps Connie works through; a project sits at its furthest video's step.
export const COLUMNS = ["Not started", "A-roll", "Reframe", "Captions", "Graphics & sounds", "Done"];
export const columnOf = (c: Card) => (!c.progress ? "Not started" : c.progress.approved && c.progress.step === "Graphics & sounds" ? "Done" : COLUMNS.includes(c.progress.step) ? c.progress.step : "Not started");
type View = "grid" | "list";
const VIEWS: { id: View; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "grid", label: "Grid", icon: GridIcon },
  { id: "list", label: "List", icon: ListIcon },
];

export const ProjectsHome: React.FC = () => {
  const { cards, failed, load } = useCards();
  const [making, setMaking] = useState(() => new URLSearchParams(location.search).has("new")); // ?new=<n>: from ⌘K
  const view: View = VIEWS.find((v) => v.id === new URLSearchParams(location.search).get("view"))?.id ?? "grid";
  const clients = useMemo(() => [...new Set((cards ?? []).map((c) => c.client).filter(Boolean) as string[])].sort(), [cards]);
  const shown = cards ?? [];

  return (
    <section className="proto w-full min-w-0">
      <div className="page-head">
        <h1>Projects</h1>
        {cards && <span className="sub">{plural(cards.length, "project")}</span>}
        <span className="fill" />
        <div className="seg-h" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} className={view === v.id ? "on" : ""} onClick={() => go(`/?home=projects${v.id === "grid" ? "" : `&view=${v.id}`}`)}>
              <v.icon />
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {failed && !cards && <EmptyState title="Couldn't load your projects" text="The editor's server didn't answer. Check that it is still running, then try again." action={{ label: "Try again", onClick: () => void load() }} />}
      {!cards && !failed && (
        <div className="pgrid">
          {[0, 1, 2, 3].map((i) => <div key={i} className="le-skeleton aspect-[4/3] rounded-[12px]" />)}
        </div>
      )}
      {cards?.length === 0 && <EmptyState icon={FolderOpen} title="No projects yet" text="Start one from your footage folder, then ask Connie to cut it. A cut Connie hands over adds its project here too." action={{ label: "New project", onClick: () => setMaking(true) }} />}
      {view === "list" ? shown.length > 0 && <ProjectRows cards={shown} /> : <ProjectCards cards={shown} />}
      {making && <NewProject clients={clients} onClose={() => (setMaking(false), history.replaceState(null, "", location.search.replace(/[?&]new=\d+/, "") || "/?home=projects"))} />}
    </section>
  );
};
