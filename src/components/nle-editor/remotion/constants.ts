export const COMP_NAME = "Main";

export type VideoCodec = "h264" | "vp8";

export const getEditorExportFileName = (
  codec: VideoCodec,
  projectName?: string,
) => {
  const sanitizedName = projectName
    ? projectName
        .replace(/[^a-z0-9]/gi, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase() || "editor-export"
    : "editor-export";
  const extension = codec === "h264" ? "mp4" : "webm";
  return `${sanitizedName}.${extension}`;
};
