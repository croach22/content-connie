// A live-update channel from the server. Chrome keeps a page you left frozen for the Back button with its
// channels still open, and allows six connections in all, so a few version changes would stall every request.
// Hence: closed on leaving, and a page that comes back reloads, as its timeline may have changed on disk.
// onLink hears when the server drops and comes back; the browser reconnects by itself.
export const listen = (url: string, onMessage: (data: string) => void, onLink?: (up: boolean) => void): (() => void) => {
  const es = new EventSource(url);
  es.onmessage = (e) => onMessage(e.data);
  es.onerror = () => onLink?.(false);
  es.onopen = () => onLink?.(true);
  const left = () => es.close();
  const back = (e: PageTransitionEvent) => e.persisted && location.reload();
  window.addEventListener("pagehide", left);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("pagehide", left);
    window.removeEventListener("pageshow", back);
    es.close();
  };
};
