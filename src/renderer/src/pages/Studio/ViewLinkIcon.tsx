import { StudioSize } from "@/common/schemas";
import { useId } from "react";
import { FiLink } from "react-icons/fi";

// The canvas, in a 24-unit grid as icons are drawn: tall for portrait, wide
// for landscape, to the top left of the link
const CANVAS: Record<
  StudioSize,
  { x: number; y: number; width: number; height: number }
> = {
  portrait: { x: 3, y: 1, width: 12, height: 19 },
  landscape: { x: 1, y: 3, width: 19, height: 12 },
};

// The link in the bottom right corner: its 24 units at this size, with the
// stroke that keeps it as thick as the canvas's, and the canvas's outline cut
// 1.5 units wider on each side
const LINK_AT = 9;
const LINK_SIZE = 15;
const STROKE = (2 * 24) / LINK_SIZE;
const CUT = ((2 + 2 * 1.5) * 24) / LINK_SIZE;

/**
 * The icon of a copy button in Overlay Studio: the canvas of the view whose
 * URL it copies, with a link in its corner, since it copies a URL.
 */
export function ViewLinkIcon({ size }: { size: StudioSize }) {
  const id = useId();
  const link = { x: LINK_AT, y: LINK_AT, size: LINK_SIZE };
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {/* The canvas gives way around the link */}
      <mask id={id} stroke="none">
        <rect width={24} height={24} fill="#fff" />
        <FiLink {...link} color="#000" strokeWidth={CUT} />
      </mask>
      <rect mask={`url(#${id})`} {...CANVAS[size]} rx={2} />
      <FiLink {...link} strokeWidth={STROKE} />
    </svg>
  );
}
