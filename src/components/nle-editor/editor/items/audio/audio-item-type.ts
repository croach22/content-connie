import { BaseItem } from "../shared";

export type AudioItem = BaseItem & {
  type: "audio";
  audioStartFromInSeconds: number;
  decibelAdjustment: number;
  playbackRate: number;
  audioFadeInDurationInSeconds: number;
  audioFadeOutDurationInSeconds: number;
  assetId: string;
  /** Local addition: gain points in dB, added to decibelAdjustment, frames relative to the item start; linear in dB between points. */
  volumeKeyframes?: { frame: number; db: number }[];
};
