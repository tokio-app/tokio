import { GameAction, GamesOverlay } from "@/common/schemas";
import { gameIdOf } from "@/common/util";

/** The column an action shows in: one past the overlay's shows in the last. */
export const columnOf = (action: GameAction, columns: number) =>
  Math.min(action.overlay.column, columns);

/**
 * Puts an action in a column of its game's overlay, in front of another
 * (`before`, by id) or last with null. Its place in the column is its place
 * in the one list of every game's actions, so it moves there. In an empty
 * column, only its column changes.
 */
export function placeAction(
  actions: GameAction[],
  id: string,
  column: number,
  before: string | null,
  columns: number,
) {
  const at = actions.findIndex((action) => action.id === id);
  if (at === -1 || before === id) return;
  const [action] = actions.splice(at, 1);
  action.overlay.column = column;
  const last = actions.findLastIndex(
    (other) =>
      gameIdOf(other.edition) === gameIdOf(action.edition) &&
      columnOf(other, columns) === column,
  );
  const to =
    before === null ? last + 1 : actions.findIndex((a) => a.id === before);
  actions.splice(before === null && last === -1 ? at : to, 0, action);
}

// Where the overlay's texts go: next to the pictures, under them, or only
// where there's no picture
export type TextPlace = "beside" | "below" | "none";

export const textPlace = (look: GamesOverlay): TextPlace =>
  look.pictures_only ? "none" : look.text_below ? "below" : "beside";

export function setTextPlace(look: GamesOverlay, place: TextPlace) {
  look.pictures_only = place === "none";
  look.text_below = place === "below";
}
