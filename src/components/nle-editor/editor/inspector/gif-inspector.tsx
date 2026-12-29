import React from "react";
import { FEATURE_PLAYBACKRATE_CONTROL, FEATURE_SOURCE_CONTROL } from "../flags";
import { GifItem } from "../items/gif/gif-item-type";
import { PlaybackRateControls } from "./controls/playback-rate-controls";
import { SourceControls } from "./controls/source-info/source-info";
import { VisualItemSections } from "./visual-item-sections";

const GifInspectorUnmemoized: React.FC<{
  item: GifItem;
  selectedItemIds?: string[];
}> = ({ item, selectedItemIds }) => {
  const itemIds = selectedItemIds?.length ? selectedItemIds : [item.id];

  return (
    <div>
      {FEATURE_SOURCE_CONTROL && <SourceControls item={item} />}
      <VisualItemSections
        item={item}
        itemIds={itemIds}
        graphic
        appearanceExtra={
          FEATURE_PLAYBACKRATE_CONTROL ? (
            <PlaybackRateControls
              playbackRate={item.playbackRate}
              itemId={item.id}
              assetId={item.assetId}
            />
          ) : null
        }
      />
    </div>
  );
};

export const GifInspector = React.memo(GifInspectorUnmemoized);
