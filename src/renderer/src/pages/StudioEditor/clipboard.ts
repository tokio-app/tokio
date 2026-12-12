import { StudioItem, StudioSize } from "@/common/schemas";
import { swapItem } from "@/common/util";
import { copyItem, withoutFile } from "./helper";

// What Ctrl+C or Ctrl+X took, back to front, kept until Tokio quits so it
// pastes into another overlay too, the canvas its boxes are on, and how many
// steps down and right the next paste goes: each one lands a step further,
// the first after a cut where it was
let clipboard: {
  items: StudioItem[];
  size: StudioSize;
  steps: number;
} | null = null;
// A paste's step, in px of the canvas
const PASTE_STEP = 20;

/**
 * Keeps the groups and elements, back to front, for the next pastes, with
 * the canvas their boxes are on.
 */
export function copy(items: StudioItem[], cut: boolean, size: StudioSize) {
  clipboard = { items, size, steps: cut ? 0 : 1 };
}

/**
 * Copies of what was taken, back to front, with new ids, a step further
 * than the last ones, for the canvas `size`: an item with both views pastes
 * with its boxes made for it. Null with nothing taken, or when they don't
 * fit.
 */
export function paste(
  fits: (items: StudioItem[]) => boolean,
  size: StudioSize,
): StudioItem[] | null {
  if (!clipboard || !fits(clipboard.items)) return null;
  const { items, steps, size: from } = clipboard;
  clipboard.steps += 1;
  return items.map((item) =>
    copyItem(
      item.other && from !== size ? swapItem(item, from) : item,
      PASTE_STEP * steps,
    ),
  );
}

/**
 * Takes a deleted library file off what was taken, so a paste can't bring
 * it back. Layout calls it, so it does with the editor closed too.
 */
export function forgetFile(field: "sound" | "media", file: string) {
  if (clipboard) clipboard.items = withoutFile(clipboard.items, field, file);
}
