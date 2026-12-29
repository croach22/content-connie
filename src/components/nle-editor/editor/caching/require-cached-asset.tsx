import { EditorStarterAsset } from "../assets/assets";

// Pass-through wrapper: previously gated rendering until local blob URL was
// available, which caused black screens. Now children render immediately and
// playback falls back to remoteUrl via usePreferredLocalUrl while the cache
// loads in the background. Remotion's pauseWhenBuffering handles any buffering.
export const RequireCachedAsset = ({
  children,
}: {
  asset: EditorStarterAsset;
  children: React.ReactNode;
}) => {
  return children;
};
