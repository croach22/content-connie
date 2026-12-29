import { saveLinkedSelectionEnabled } from "../linked-selection-persistance";
import { EditorState } from "../types";

/** Flips linked selection and remembers it for the next session. */
export const toggleLinkedSelection = (state: EditorState): EditorState => {
  const isLinkedSelectionEnabled = !state.isLinkedSelectionEnabled;
  saveLinkedSelectionEnabled(isLinkedSelectionEnabled);
  return { ...state, isLinkedSelectionEnabled };
};
