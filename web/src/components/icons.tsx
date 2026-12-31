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

/** Brand mark: a square meander with a gold centre, on its own 120px grid. Colours come from `.brand-mark`. */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" class="brand-mark" aria-hidden="true">
      <path
        d="M20 100V20H100V100H40V40H80V80H60"
        fill="none"
        stroke="currentColor"
        stroke-width="10"
        stroke-linecap="square"
      />
      <rect x="55" y="55" width="10" height="10" />
    </svg>
  );
}

/** Two arrows in a loop: a memo that repeats. */
export function RepeatIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </StrokeIcon>
  );
}

/** Chevron pointing right: a row that opens another screen. */
export function ChevronRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m9 18 6-6-6-6" />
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

/** Archive box: a row swiped left goes back to the catalog. */
export function ArchiveIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 4h18v4H3z" />
      <path d="M5 8v12h14V8" />
      <path d="M10 12h4" />
    </StrokeIcon>
  );
}

/** Open box: the catalog, in the item sheet's segments. */
export function BoxIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 8l9-4 9 4v9l-9 4-9-4z" />
      <path d="M3 8l9 4 9-4M12 12v9" />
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

/** Minus icon. */
export function MinusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.4}>
      <path d="M5 12h14" />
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

/** Calendar icon. */
export function CalendarIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16" />
      <path d="M9 3v4" />
      <path d="M15 3v4" />
    </StrokeIcon>
  );
}

/** Shopping cart icon. */
export function CartIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="9" cy="20" r="1.4" />
      <circle cx="18" cy="20" r="1.4" />
      <path d="M2 3h3l2.6 12.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6" />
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

/** Folded map, for "Mostra mappa". */
export function MapIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z" />
      <path d="M9 3v15M15 6v15" />
    </StrokeIcon>
  );
}

/** Crossed-out pin, for "Rimuovi posizione". */
export function PinOffIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 21s-7-6.2-7-12a7 7 0 0 1 11.8-5.1M19 9c0 1.6-.6 3.3-1.5 4.9" />
      <path d="M3 3l18 18" />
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

/** Downward chevron; the collapsible boxes rotate it when open. */
export function ChevronDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.2}>
      <path d="m6 9 6 6 6-6" />
    </StrokeIcon>
  );
}

/** Crossed-out cloud: offline or sync error. */
export function CloudOffIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M2 2l20 20" />
      <path d="M5.8 8.6A6 6 0 0 0 7 20h10.5" />
      <path d="M21.5 16.5A4.5 4.5 0 0 0 17.5 10h-1.3A7 7 0 0 0 9.5 5.2" />
    </StrokeIcon>
  );
}

/** Three dots: the less common actions of a sheet. */
export function MoreIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.4}>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </StrokeIcon>
  );
}
