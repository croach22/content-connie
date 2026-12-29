import { saveLinkageEnabled } from "../linkage-persistance";
import { EditorState } from "../types";

/** Flips Linkage and remembers the choice for the next session. */
export const toggleLinkage = (state: EditorState): EditorState => {
  const isLinkageEnabled = !state.isLinkageEnabled;
  saveLinkageEnabled(isLinkageEnabled);
  return { ...state, isLinkageEnabled };
};
