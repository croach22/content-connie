// Shared decode-only AudioContexts, keyed by sample rate. Browsers cap the
// number of live AudioContexts (~6 in Chrome); creating one per decode leaks
// them and eventually kills the player's playback context ("The AudioContext
// encountered an error from the audio device or the WebAudio renderer").
const contexts = new Map<number, AudioContext>();

export const getDecodeAudioContext = (sampleRate: number): AudioContext => {
  let ctx = contexts.get(sampleRate);
  if (!ctx || ctx.state === "closed") {
    ctx = new AudioContext({ sampleRate });
    contexts.set(sampleRate, ctx);
  }
  return ctx;
};
