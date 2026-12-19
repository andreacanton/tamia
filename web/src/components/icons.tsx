/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";

export interface IconProps {
  /** Width and height in pixels (defaults to 18). */
  size?: number;
  /** Optional CSS class name(s). */
  class?: string;
}

function StrokeIcon({
  size = 18,
  class: className,
  strokeWidth = 2,
  children,
}: IconProps & { strokeWidth?: number; children: ComponentChildren }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={strokeWidth}
      stroke-linecap="round"
      stroke-linejoin="round"
      class={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Brand mark: the amphora with three leaves. Colors come from the `.brand-mark-*` classes in style.css. */
export function BrandMark({ size = 30, class: className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" class={className} aria-hidden="true">
      <g class="brand-mark-leaf">
        <path d="M24 3c3.2 3 3.2 7.5 0 10.5c-3.2-3-3.2-7.5 0-10.5z" />
        <path d="M13 9c4.5 0 8 3.2 9 7.5c-4.5 0-8-3.2-9-7.5z" />
        <path d="M35 9c-4.5 0-8 3.2-9 7.5c4.5 0 8-3.2 9-7.5z" />
      </g>
      <path class="brand-mark-line" d="M24 13v6" fill="none" stroke-width="2" />
      <path
        class="brand-mark-line"
        d="M15.5 26c-5-1-6.5 6-1.5 8.5M32.5 26c5-1 6.5 6 1.5 8.5"
        fill="none"
        stroke-width="3.2"
        stroke-linecap="round"
      />
      <path
        class="brand-mark-body"
        d="M17 19h14c0 2-2 3-2 4.5c5 3 7.5 8 6.5 13c-1 5-5.5 8.5-11.5 8.5s-10.5-3.5-11.5-8.5c-1-5 1.5-10 6.5-13c0-1.5-2-2.5-2-4.5z"
        stroke-width="2"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** Recently checked history clock icon. */
export function HistoryIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </StrokeIcon>
  );
}

/** Place / map pin icon. */
export function PinIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </StrokeIcon>
  );
}

/** Back navigation chevron icon. */
export function ChevronLeftIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.2}>
      <path d="m15 18-6-6 6-6" />
    </StrokeIcon>
  );
}

/** Plus / add icon. */
export function PlusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.4}>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </StrokeIcon>
  );
}

/** Checkmark icon. */
export function CheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.5}>
      <polyline points="20 6 9 17 4 12" />
    </StrokeIcon>
  );
}

/** Search magnifier icon. */
export function SearchIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </StrokeIcon>
  );
}

/** Close / clear cross icon. */
export function CloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.4}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </StrokeIcon>
  );
}

/** Current GPS location crosshair icon. */
export function CrosshairIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3" />
      <path d="M12 19v3" />
      <path d="M2 12h3" />
      <path d="M19 12h3" />
    </StrokeIcon>
  );
}

/** Folded map icon. */
export function MapIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
      <line x1="9" x2="9" y1="3" y2="18" />
      <line x1="15" x2="15" y1="6" y2="21" />
    </StrokeIcon>
  );
}

/** Home mode icon. */
export function HomeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.2}>
      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </StrokeIcon>
  );
}

/** Watchlist eye icon. */
export function EyeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </StrokeIcon>
  );
}

/** Reminder bookmark icon. */
export function BookmarkIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.1}>
      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
    </StrokeIcon>
  );
}

/** Six-dot drag handle grip icon. */
export function GripIcon({ size = 16, class: className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      class={className}
      aria-hidden="true"
    >
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

/** Delete / trash icon. */
export function TrashIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </StrokeIcon>
  );
}

/** Favorite star icon. */
export function StarIcon({ size = 18, class: className, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      class={className}
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}
