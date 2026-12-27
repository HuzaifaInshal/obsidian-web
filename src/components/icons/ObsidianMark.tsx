import { useId } from "react";

/** Original angular gem mark used as the app/vault logo. */
export function ObsidianMark({ className }: { className?: string }) {
  const rawId = useId();
  const gradientId = `ow-gem-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const glossId = `ow-gloss-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="6" y1="3" x2="27" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="0.48" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#5b21b6" />
        </linearGradient>
        <linearGradient id={glossId} x1="16" y1="2.5" x2="16" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M16 2.2 27.6 9.4 24 23.3 16 29.8 8 23.3 4.4 9.4 16 2.2Z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M16 2.2 27.6 9.4 16 12.8 4.4 9.4 16 2.2Z"
        fill={`url(#${glossId})`}
      />
      <path
        d="M16 12.8 27.6 9.4 24 23.3 16 29.8V12.8Z"
        fill="#2e1065"
        fillOpacity="0.32"
      />
      <path
        d="M4.4 9.4 16 12.8v17L8 23.3 4.4 9.4Z"
        fill="#ffffff"
        fillOpacity="0.08"
      />
      <path
        d="M16 2.2 16 12.8M27.6 9.4 16 12.8 4.4 9.4"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.28"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
