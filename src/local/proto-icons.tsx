// The design prototype's own line icons (its home.html symbols), for the left menu and the ⌘K list.
import React from "react";

type P = { className?: string };
const I: React.FC<P & { children: React.ReactNode }> = ({
  className,
  children,
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    {children}
  </svg>
);
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.6 } as const;

export const HomeIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="M4.5 10.5 12 4.5l7.5 6V19a1 1 0 0 1-1 1H14v-5.5h-4V20H5.5a1 1 0 0 1-1-1z"
      {...S}
      strokeLinejoin="round"
    />
  </I>
);
export const BoardIcon: React.FC<P> = (p) => (
  <I {...p}>
    <rect x="4" y="5" width="4.5" height="14" rx="1.5" {...S} />
    <rect x="10" y="5" width="4.5" height="9" rx="1.5" {...S} />
    <rect x="16" y="5" width="4" height="11" rx="1.5" {...S} />
  </I>
);
export const FolderIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="M4 7.5A1.5 1.5 0 0 1 5.5 6H10l2 2h6.5A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"
      {...S}
      strokeLinejoin="round"
    />
  </I>
);
export const SparkIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="M12 4.5c.6 3.8 1.7 4.9 5.5 5.5-3.8.6-4.9 1.7-5.5 5.5-.6-3.8-1.7-4.9-5.5-5.5 3.8-.6 4.9-1.7 5.5-5.5zM18 15.5c.3 1.6.8 2.1 2.5 2.5-1.7.4-2.2.9-2.5 2.5-.3-1.6-.8-2.1-2.5-2.5 1.7-.4 2.2-.9 2.5-2.5z"
      {...S}
      strokeWidth={1.5}
      strokeLinejoin="round"
    />
  </I>
);
export const BrandIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="M12 4a8 8 0 1 0 0 16c1.1 0 1.6-.7 1.6-1.5 0-1.2-1-1.4-1-2.5 0-.9.7-1.5 1.7-1.5H16a4 4 0 0 0 4-4c0-3.6-3.6-6.5-8-6.5z"
      {...S}
    />
    <circle cx="8" cy="11" r="1.1" fill="currentColor" />
    <circle cx="11" cy="7.8" r="1.1" fill="currentColor" />
    <circle cx="15" cy="8.2" r="1.1" fill="currentColor" />
  </I>
);
export const FlowIcon: React.FC<P> = (p) => (
  <I {...p}>
    <circle cx="6" cy="12" r="2.2" {...S} />
    <circle cx="18" cy="6.5" r="2.2" {...S} />
    <circle cx="18" cy="17.5" r="2.2" {...S} />
    <path d="M8.2 11 15.8 7.4M8.2 13l7.6 3.6" {...S} />
  </I>
);
export const SearchIcon: React.FC<P> = (p) => (
  <I {...p}>
    <circle cx="11" cy="11" r="6" {...S} strokeWidth={1.7} />
    <path d="m16 16 4 4" {...S} strokeWidth={1.7} strokeLinecap="round" />
  </I>
);
export const GearIcon: React.FC<P> = (p) => (
  <I {...p}>
    <circle cx="12" cy="12" r="2.8" {...S} />
    <path
      d="M12 3.8v2.4M12 17.8v2.4M3.8 12h2.4M17.8 12h2.4M6.2 6.2l1.7 1.7M16.1 16.1l1.7 1.7M6.2 17.8l1.7-1.7M16.1 7.9l1.7-1.7"
      {...S}
      strokeLinecap="round"
    />
  </I>
);
export const ChevIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="m9 6 6 6-6 6"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </I>
);
export const PlusIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path
      d="M12 5v14M5 12h14"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
    />
  </I>
);
export const GridIcon: React.FC<P> = (p) => (
  <I {...p}>
    {[[4, 4], [13, 4], [4, 13], [13, 13]].map(([x, y]) => (
      <rect key={`${x}${y}`} x={x} y={y} width="7" height="7" rx="1.6" fill="none" stroke="currentColor" strokeWidth={1.7} />
    ))}
  </I>
);
export const ListIcon: React.FC<P> = (p) => (
  <I {...p}>
    <path d="M9 7h11M9 12h11M9 17h11" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
    <circle cx="5" cy="7" r="1.1" fill="currentColor" />
    <circle cx="5" cy="12" r="1.1" fill="currentColor" />
    <circle cx="5" cy="17" r="1.1" fill="currentColor" />
  </I>
);
