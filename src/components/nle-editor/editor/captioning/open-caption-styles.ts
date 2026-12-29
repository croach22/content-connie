// A request from the inspector to show the Captions panel's style editor
// ("Current"). The editor shell opens the Captions tool; the panel, which may
// mount after the request, takes the pending flag and switches tab.
let pending = false;
const listeners = new Set<() => void>();

export const requestCaptionStyles = () => {
  pending = true;
  listeners.forEach((listener) => listener());
};

export const subscribeCaptionStyles = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** True once per request; the caller that acts on it clears it. */
export const takePendingCaptionStyles = () => {
  const was = pending;
  pending = false;
  return was;
};
