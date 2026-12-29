// Plays one file over the page. Starts muted; the controls turn sound on.
import React from "react";
import { mediaUrl } from "../projects/api";
import { Dialog } from "./dialog";

export const isPicture = (f: string) => /\.(jpe?g|png|webp|gif|heic|tiff?)$/i.test(f);
export const isSound = (f: string) => /\.(m4a|wav|mp3|aac|aiff?|flac)$/i.test(f);
export const Lightbox: React.FC<{ file: string; title?: string; onClose: () => void; footer?: React.ReactNode }> = ({ file, title, onClose, footer }) => (
  <Dialog title={title ?? file.split("/").pop()!} onClose={onClose} width="max-w-4xl" footer={footer}>
    {isPicture(file) ? <img src={mediaUrl(file)} alt="" className="mx-auto max-h-[65vh] object-contain" /> : isSound(file) ? <audio src={mediaUrl(file)} controls className="w-full" /> : <video src={mediaUrl(file)} controls autoPlay muted playsInline className="mx-auto max-h-[65vh]" />}
  </Dialog>
);
