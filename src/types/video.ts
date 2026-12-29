// Video types: only what captioning's transcription map reads.
import { Asset } from "./asset";

export interface VideoAsset {
  id: number;
  asset_id: number;
  photos?: Asset;
}
