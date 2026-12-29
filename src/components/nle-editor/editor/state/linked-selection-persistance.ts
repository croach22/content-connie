// Linked selection is a preference of the person editing, not of the project, so it lives in
// localStorage beside the snapping preference.
const key = "local-editor.linked-selection-enabled";

export const DEFAULT_LINKED_SELECTION_ENABLED = true;

export const loadLinkedSelectionEnabled = () => {
  if (typeof localStorage === "undefined") {
    return DEFAULT_LINKED_SELECTION_ENABLED;
  }

  const value = localStorage.getItem(key);
  return value === null ? DEFAULT_LINKED_SELECTION_ENABLED : value === "true";
};

export const saveLinkedSelectionEnabled = (enabled: boolean) => {
  localStorage.setItem(key, enabled.toString());
};
