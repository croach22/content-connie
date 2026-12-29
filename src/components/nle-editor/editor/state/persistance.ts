// Connie: the project is a JSON file on disk (see src/local/project-api.ts).
// The editor's load and save go through the local server; the file on disk is the only copy.
import { AssetState } from "../assets/assets";
import { hasAssetsWithErrors } from "../utils/asset-status-utils";
import { UndoableState } from "./types";
import { loadProject, saveProject } from "@/local/project-api";

export const loadState = (): Promise<UndoableState | null> => loadProject();

// No browser cache: the file on disk is the only copy.
export const seedScopedState = (_videoId: string | number, _state: UndoableState): void => {};

export const saveState = async (
  state: UndoableState,
  assetStatus: Record<string, AssetState>,
): Promise<{ modified_time: string } | null> => {
  if (hasAssetsWithErrors(assetStatus)) {
    throw new Error("Cannot save: some assets have errors.");
  }
  return saveProject(state);
};
