// Voiceover recording uploads are switched off (FEATURE_VOICEOVER): there is nowhere to upload to.
export default class Uploader {
  constructor(_opts: unknown) {}
  onFinished(_cb: () => void) {}
  onError(_cb: (e: Error) => void) {}
  async start(..._args: unknown[]) {
    throw new Error("Uploads are not available in Connie.");
  }
}
