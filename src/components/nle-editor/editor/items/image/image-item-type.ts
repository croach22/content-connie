import {
  BaseItem,
  CanHaveBorderRadius,
  CanHaveCrop,
  CanHaveRotation,
} from "../shared";
import type { ItemEffects } from "../effects/item-effects";

export type ImageItem = BaseItem &
  CanHaveBorderRadius &
  CanHaveCrop &
  CanHaveRotation & {
    type: "image";
    assetId: string;
    keepAspectRatio: boolean;
    fadeInDurationInSeconds: number;
    fadeOutDurationInSeconds: number;
    /** Tint and in/out transitions from a look pack; absent = plain picture. */
    effects?: ItemEffects;
  };
