// No analytics in Connie: track() is kept for the editor's call sites and does nothing.
export const usePostHogTracking = () => ({
  track: (_event: string, _props?: Record<string, unknown>) => {},
});
