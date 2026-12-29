// Browser side of the project file: which file is open (?project=<abs path>), load, save, and
// the change stream the server pushes when the file is edited on disk (by Claude or anything else).
import type { UndoableState } from "@/components/nle-editor/editor/state/types";
import { listen } from "./live";
import { dehydrateState, hydrateState, PROJECT_VERSION, type ProjectFile } from "./project-format";

export const getProjectPath = () => new URLSearchParams(location.search).get("project");

let projectName = "Untitled";
export const getProjectName = () => projectName;

// Text of the file as last read or written by this tab, so our own saves are not reloaded as outside edits.
let lastKnownText: string | null = null;

export const loadProject = async (): Promise<UndoableState | null> => {
  const path = getProjectPath();
  if (!path) return null;
  const res = await fetch(`/api/project?path=${encodeURIComponent(path)}`);
  if (!res.ok) throw new Error(await res.text());
  const text = await res.text();
  lastKnownText = text;
  const file = JSON.parse(text) as ProjectFile;
  projectName = file.name;
  return hydrateState(file.state, location.origin);
};

export const saveProject = async (state: UndoableState): Promise<{ modified_time: string }> => {
  const path = getProjectPath();
  if (!path) throw new Error("No project open");
  const file: ProjectFile = { version: PROJECT_VERSION, name: projectName, state: dehydrateState(state) };
  const res = await fetch(`/api/project?path=${encodeURIComponent(path)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(file),
  });
  if (!res.ok) throw new Error(await res.text());
  const { text, mtime } = await res.json();
  lastKnownText = text;
  return { modified_time: new Date(mtime).toISOString() };
};

// Calls onChange with the hydrated state whenever the file changes on disk and differs from our last save.
export const watchProject = (onChange: (state: UndoableState) => void) => {
  const path = getProjectPath();
  if (!path) return () => {};
  return listen(`/api/project/events?path=${encodeURIComponent(path)}`, (data) => {
    const { text } = JSON.parse(data) as { text: string };
    if (text === lastKnownText) return;
    try {
      const file = JSON.parse(text) as ProjectFile;
      lastKnownText = text;
      projectName = file.name;
      onChange(hydrateState(file.state, location.origin));
    } catch {
      // Half-written or invalid JSON: wait for the next change.
    }
  });
};
