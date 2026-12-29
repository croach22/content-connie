// See lib/uploader.ts: no S3 locally.
export const buildContentUploadKey = (..._args: unknown[]): string => {
  throw new Error("S3 is not available in Connie.");
};
