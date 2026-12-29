// One clickable surface for cards and rows: a link when it has an href, a button otherwise.
import React from "react";

export const Tap: React.FC<{ href?: string; onClick?: () => void; className?: string; title?: string; children: React.ReactNode }> = ({ href, onClick, className, title, children }) =>
  href ? (
    <a href={href} onClick={onClick} className={className} title={title}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={className} title={title}>
      {children}
    </button>
  );
