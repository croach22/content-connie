// Linkage is a preference of the person editing, not of the project, so it lives in
// localStorage beside the snapping and linked-selection preferences.
const key = "local-editor.linkage-enabled";

export const DEFAULT_LINKAGE_ENABLED = true;

export const loadLinkageEnabled = () => {
  if (typeof localStorage === "undefined") {
    return DEFAULT_LINKAGE_ENABLED;
  }

  const value = localStorage.getItem(key);
  return value === null ? DEFAULT_LINKAGE_ENABLED : value === "true";
};

export const saveLinkageEnabled = (enabled: boolean) => {
  localStorage.setItem(key, enabled.toString());
};
