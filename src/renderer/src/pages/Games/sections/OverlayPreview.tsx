// The overlay's own stylesheet, global like on its page: the one deliberate
// exception to CSS Modules, so the preview can't drift from what's on stream
import "@/common/games/overlay.css";
import { createGamesBoard, GamesBoard } from "@/common/games/board";
import { GamesOverlay } from "@/common/schemas";
import { GameOverlayRow } from "@/common/types";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import styles from "../games.module.css";

// Where a row shows in the preview, in px from its corner
export type RowBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

// Around each row's pictures, texts and arrow: in most formats a row is only
// cells of its column's grid. One at a time shows one.
function rowBoxes(column: HTMLElement, rows: GameOverlayRow[]): RowBox[] {
  const from = column.getBoundingClientRect();
  return [...column.querySelectorAll(".games-row")].flatMap((row, i) => {
    if (
      row.closest(".games-carousel") &&
      !row.classList.contains("games-current")
    ) {
      return [];
    }
    const parts = [...row.querySelectorAll(".games-slot, .games-text, svg")]
      .map((part) => part.getBoundingClientRect())
      .filter((part) => part.width > 0);
    if (parts.length === 0) parts.push(from);
    const left = Math.min(...parts.map((part) => part.left));
    const top = Math.min(...parts.map((part) => part.top));
    return [
      {
        id: rows[i].id,
        x: left - from.left,
        y: top - from.top,
        width: Math.max(...parts.map((part) => part.right)) - left,
        height: Math.max(...parts.map((part) => part.bottom)) - top,
      },
    ];
  });
}

type Props = {
  look: GamesOverlay;
  rows: GameOverlayRow[];
  // Whose rows these are, as at /games/<game>/<column>/; without it, every
  // column's
  column?: number;
  // Its list's name
  label?: string;
  // The last row Test lit; a new object each press
  run?: { id: string } | null;
  // The row one at a time turns to and stays on, null to take turns
  held?: string | null;
  // Says where a column's rows are each time they're drawn
  onDraw?: (rows: RowBox[]) => void;
};

/**
 * A game's overlay, or one column of it, drawn by the board its page uses. It
 * shrinks to fit its box, as the page fits its browser source.
 */
export function OverlayPreview({
  look,
  rows,
  column = 0,
  label,
  run = null,
  held = null,
  onDraw,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const games = useRef<HTMLDivElement>(null);
  const board = useRef<GamesBoard | null>(null);
  const lastRun = useRef(run);
  const drawn = useEffectEvent((el: HTMLElement) =>
    onDraw?.(rowBoxes(el, rows)),
  );

  useLayoutEffect(() => {
    const el = box.current!;
    const made = createGamesBoard(games.current!, {
      room: () => [el.clientWidth, el.clientHeight],
      onDraw: () => drawn(el),
    });
    board.current = made;
    return () => made.destroy();
  }, []);

  // After every render, which can change its box's size. The board draws the
  // rows again only when they changed.
  useLayoutEffect(() => {
    board.current!.show(look, rows, column);
    board.current!.hold(held);
    const list = games.current!.querySelector("ol");
    if (label) list?.setAttribute("aria-label", label);
    else list?.removeAttribute("aria-label");
  });

  useLayoutEffect(() => {
    if (run && run !== lastRun.current) board.current!.light(run.id);
    lastRun.current = run;
  }, [run]);

  return (
    <div ref={box} className={styles.preview}>
      <div ref={games} className="games" />
    </div>
  );
}
