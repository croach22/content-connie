// What a screen shows when it has nothing yet: what will appear here, and the one thing to do next.
import React from "react";
import { Tap } from "./tap";

export const EmptyState: React.FC<{
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  text?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  compact?: boolean;
}> = ({ icon: Icon, title, text, action, compact }) => (
  <div className={`flex w-full flex-col items-center gap-2 rounded-app-card border border-dashed border-app-hairline-strong px-6 text-center ${compact ? "py-6" : "py-12"}`}>
    {Icon && <Icon className="size-5 text-ink-3" />}
    <div className="text-[12px] font-medium text-ink">{title}</div>
    {text && <div className="max-w-sm text-[11px] leading-4 text-ink-3">{text}</div>}
    {action && (
      <Tap href={action.href} onClick={action.onClick} className="le-btn-primary mt-1">
        {action.label}
      </Tap>
    )}
  </div>
);
