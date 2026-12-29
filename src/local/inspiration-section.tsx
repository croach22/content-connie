// Inspiration: the design prototype's page (proto.css), the trend templates Connie rebuilds with your footage.
import React from "react";
import { TrendTemplates } from "./trends/trends-section";

export const InspirationSection: React.FC = () => (
  <div className="proto w-full min-w-0">
    <div className="page-head">
      <h1>Inspiration</h1>
      <span className="sub">Trending formats Connie rebuilds with your footage. Credit the creator when you post.</span>
    </div>
    <TrendTemplates />
  </div>
);
