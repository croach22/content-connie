import React from "react";
import { FEATURE_SOURCE_CONTROL } from "../flags";
import { ImageItem } from "../items/image/image-item-type";
import { SourceControls } from "./controls/source-info/source-info";
import { VisualItemSections } from "./visual-item-sections";

const ImgInspectorUnmemoized: React.FC<{
  item: ImageItem;
  selectedItemIds?: string[];
}> = ({ item, selectedItemIds }) => {
  const itemIds = selectedItemIds?.length ? selectedItemIds : [item.id];

  return (
    <div>
      {FEATURE_SOURCE_CONTROL && <SourceControls item={item} />}
      <VisualItemSections item={item} itemIds={itemIds} graphic />
    </div>
  );
};

export const ImgInspector = React.memo(ImgInspectorUnmemoized);
