// Video details from a transcription service: there is none here; transcripts come from local Whisper.
export const getVideoDetails = async (..._args: unknown[]): Promise<never> => {
  throw new Error("Auto-captions need a cloud transcription service, which Connie does not use.");
};
