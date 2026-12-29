// Connie's mark: a plain ring in a black tile, a placeholder until the brand exists.
import React from "react";

export const Mark: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <span className="grid shrink-0 place-items-center rounded-[7px] bg-app-primary" style={{ width: size, height: size }}>
    <span className="rounded-full border-2 border-white" style={{ width: size * 0.45, height: size * 0.45 }} />
  </span>
);
