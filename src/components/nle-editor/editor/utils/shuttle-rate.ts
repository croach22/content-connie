// Playback rate set by the J/K/L shuttle keys, read by the Player. Lives outside
// editor state because it changes with playback and must never be saved or undone.
let rate = 1;
const listeners = new Set<() => void>();

export const SHUTTLE_RATES = [1, 2, 4] as const;

export const getShuttleRate = () => rate;

export const setShuttleRate = (next: number) => {
  if (next === rate) {
    return;
  }
  rate = next;
  listeners.forEach((listener) => listener());
};

export const subscribeToShuttleRate = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The rate after one more press of L (direction 1) or J (direction -1): same way speeds up, other way starts at 1x. */
export const nextShuttleRate = ({
  current,
  isPlaying,
  direction,
}: {
  current: number;
  isPlaying: boolean;
  direction: 1 | -1;
}): number => {
  if (!isPlaying || Math.sign(current) !== direction) {
    return direction;
  }
  const index = SHUTTLE_RATES.indexOf(
    Math.abs(current) as (typeof SHUTTLE_RATES)[number],
  );
  const faster = SHUTTLE_RATES[Math.min(index + 1, SHUTTLE_RATES.length - 1)];
  return direction * faster;
};
