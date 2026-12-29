import { createContext } from "react";
import type { AnimationType } from "./items/captions/templates/shared/caption-animations";
import type { FontStyle } from "./items/text/text-item-type";

export type TextPresetPreviewLine = {
  text: string;
  fontSize: number;
  fontFamily: string;
  fontStyle: FontStyle;
  color: string;
  align: "left" | "center" | "right";
  letterSpacing: number;
  lineHeight: number;
  strokeWidth: number;
  strokeColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  offsetY: number;
  textTransform?: "uppercase";
  widthFitting?: boolean;
  borderRadius?: number;
  padding?: number;
  rotation?: number;
};

export type TextPresetPreviewConfig = {
  lines: TextPresetPreviewLine[];
  animationType: AnimationType;
} | null;

export type TextPresetPreviewContextValue = {
  config: TextPresetPreviewConfig;
  setConfig: (config: TextPresetPreviewConfig) => void;
};

export const TextPresetPreviewContext =
  createContext<TextPresetPreviewContextValue>({
    config: null,
    setConfig: () => {},
  });
