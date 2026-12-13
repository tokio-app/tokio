import type {
  PollsBoard,
  PollsBoardOptions,
  PollsBoardView,
} from "../types/polls";

/**
 * Draws the overlay's cards into root, the same on the overlay page
 * (polls.html), in the app's previews and in Overlay Studio's editor. The
 * host loads overlay.css and sets --polls-base, the size everything scales
 * from. Only type imports: polls.html inlines it as a classic script, on
 * the global TokioBoard (`?script`).
 */
export function createPollsBoard(
  root: HTMLElement,
  options: PollsBoardOptions = {},
): PollsBoard {
  // shortcut: draws nothing until the board's design lands, polls PR 1
  void root;
  void options;
  return {
    show: (_view: PollsBoardView | null) => {},
    destroy: () => {},
  };
}
