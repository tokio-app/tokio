// The overlay's own stylesheet, global like on its page: the one deliberate
// exception to CSS Modules, so the preview can't drift from what's on stream
import "@/common/games/overlay.css";
import { GamesOverlay } from "@/common/schemas";
import { GameOverlayRow } from "@/common/types";
import { cx } from "@/helper/cx";
import { fontFamily } from "@/helper/format";
import {
  CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import styles from "../games.module.css";

// The overlay's variables, which overlay.css reads
declare module "react" {
  interface CSSProperties {
    "--games-text"?: string;
    "--games-accent"?: string;
    "--games-arrow"?: string;
  }
}

// How long a row stays lit after its last run, as the overlay's LIT_MS
const LIT_MS = 1500;
// How long each of an event's gifts shows, as the overlay's ROTATE_MS
const ROTATE_MS = 2000;
// How long one at a time shows each row, as the overlay's TURN_MS
const TURN_MS = 3000;

// A Minecraft picture drawn at twice its size or more keeps its pixels sharp,
// as the overlay's sharpen does
const sharpen = (img: HTMLImageElement) =>
  img.classList.toggle(
    "games-pixelated",
    img.naturalWidth > 0 && img.naturalWidth * 2 <= img.clientWidth,
  );

// A count wider than its picture shrinks to it, as the overlay's narrow does
const narrow = (count: HTMLElement) => {
  count.style.removeProperty("--games-narrow");
  const room = count.parentElement!.offsetWidth * 1.15;
  if (count.offsetWidth > room)
    count.style.setProperty("--games-narrow", String(room / count.offsetWidth));
};

/**
 * The turn of pictures that share one place, a gift's and the next's, as
 * the overlay counts them. Each picture shows while `turn % count` is its
 * index. A new `restart` starts them over from the first, as one at a time
 * does with each row's turn.
 */
function usePictureTurn(restart?: string) {
  const [turn, setTurn] = useState(0);
  const [started, setStarted] = useState(restart);
  if (restart !== started) {
    setStarted(restart);
    setTurn(0);
  }
  useEffect(() => {
    const timer = setInterval(() => setTurn((n) => n + 1), ROTATE_MS);
    return () => clearInterval(timer);
  }, [restart]);
  return turn;
}

/** The overlay's pixel arrow */
function PixelArrow({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 11 9" aria-hidden="true">
      <path d="M6 0H7V1H8V2H9V3H10V4H11V5H10V6H9V7H8V8H7V9H6V6H0V3H6Z" />
    </svg>
  );
}

// Where a row shows in its column, in px from the column's corner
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
  // The last row Test lit; a new object each press
  run?: { id: string } | null;
};

/**
 * A game's overlay for Overlay Studio's canvas, which scales it, as at
 * /games/<game>/: each column that has rows side by side (each row under the
 * last, when horizontal), with nothing around them.
 */
export function OverlayPreview({ look, rows, run }: Props) {
  const columns = [...new Set(rows.map((row) => row.column))].sort(
    (a, b) => a - b,
  );
  return (
    <div
      className={cx(
        styles.preview,
        "games-columns",
        // Not games-horizontal: its rules for the rows would take it for the
        // overlay itself
        look.layout === "horizontal" && styles.preview_rows,
      )}
    >
      {columns.map((column) => (
        <PreviewColumn
          key={column}
          look={look}
          rows={rows.filter((row) => row.column === column)}
          run={run}
        />
      ))}
    </div>
  );
}

type ColumnProps = Props & {
  label?: string;
  // The row one at a time turns to and stays on, null to take turns
  held?: string | null;
  // Says where its rows are each time it draws them
  onDraw?: (rows: RowBox[]) => void;
};

/**
 * One column of a game's overlay (a row, when horizontal) as it shows on
 * stream, in the markup of its page (src/main/services/server/games.html):
 * keep the two in step. It shrinks to fit its box, as the page fits its
 * browser source.
 */
export function PreviewColumn({
  label,
  look,
  rows,
  run = null,
  held = null,
  onDraw,
}: ColumnProps) {
  const carousel = look.layout === "carousel";
  const [lit, setLit] = useState<string[]>([]);
  // The row one at a time shows, by id, so it stays on it when the rows
  // change, as the overlay's update does: the first when it's gone
  const [shownId, setShownId] = useState(rows[0]?.id ?? "");
  const current = Math.max(
    0,
    rows.findIndex((row) => row.id === shownId),
  );
  const currentId = rows[current]?.id ?? "";
  if (currentId !== shownId) setShownId(currentId);
  // Pictures that didn't load, hidden as on the overlay
  const [broken, setBroken] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [prevRun, setPrevRun] = useState(run);
  const [prevHeld, setPrevHeld] = useState<string | null>(null);
  const holding = held !== null && rows.some((row) => row.id === held);
  if (held !== prevHeld) {
    setPrevHeld(held);
    if (held !== null && holding) setShownId(held);
  }

  // One at a time turns to the row Test lit, unless the row it shows is
  // still lit, as on the overlay
  if (run !== prevRun) {
    setPrevRun(run);
    if (run) {
      setLit((ids) => (ids.includes(run.id) ? ids : [...ids, run.id]));
      if (rows.some((row) => row.id === run.id) && !lit.includes(currentId)) {
        setShownId(run.id);
      }
    }
  }

  // Presses in a row keep it lit, 1.5 s after the last
  useEffect(() => {
    if (!run) return;
    const all = timers.current;
    clearTimeout(all.get(run.id));
    all.set(
      run.id,
      setTimeout(() => {
        all.delete(run.id);
        setLit((ids) => ids.filter((id) => id !== run.id));
      }, LIT_MS),
    );
  }, [run]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((timer) => clearTimeout(timer));
  }, []);

  // The lit rows as the turn's timeout finds them
  const litNow = useRef(lit);
  useEffect(() => {
    litNow.current = lit;
  }, [lit]);
  // Bumped to wait another turn
  const [wait, setWait] = useState(0);

  // Which of an event's gifts shows: one at a time starts the row's from the
  // first as its turn begins
  const pictureTurn = usePictureTurn(carousel ? currentId : undefined);
  // The row's turn lasts until each of its gifts has shown, as on the
  // overlay
  const gifts =
    rows[current]?.pictures.filter((src) => !broken.includes(src)).length ?? 0;
  const turnMs = Math.max(TURN_MS, gifts * ROTATE_MS);
  const nextId = rows[(current + 1) % rows.length]?.id ?? "";
  // A lit row holds its turn until it goes out, as on the overlay. Keyed by
  // the rows' ids, as the rows are a new array on every render.
  useEffect(() => {
    if (!carousel || rows.length < 2 || holding) return undefined;
    const next = setTimeout(() => {
      if (litNow.current.includes(currentId)) setWait((w) => w + 1);
      else setShownId(nextId);
    }, turnMs);
    return () => clearTimeout(next);
  }, [
    carousel,
    rows.length,
    holding,
    current,
    currentId,
    nextId,
    wait,
    turnMs,
  ]);

  // Shrinks to fit its box, as the overlay fits its source. Written to the
  // style, so measuring doesn't render again.
  const box = useRef<HTMLDivElement>(null);
  const games = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const room = box.current;
      const content = games.current;
      if (!room || !content) return;
      if (room.clientWidth > 0) {
        content.style.setProperty("--fit", "1");
        const scale = Math.min(
          1,
          room.clientWidth / content.offsetWidth,
          room.clientHeight / content.offsetHeight,
        );
        content.style.setProperty("--fit", String(scale));
        content
          .querySelectorAll<HTMLImageElement>(".games-slot-result img")
          .forEach(sharpen);
        content.querySelectorAll<HTMLElement>(".games-count").forEach(narrow);
      }
      onDraw?.(rowBoxes(room, rows));
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  });

  const style = {
    "--games-text": look.text_color,
    "--games-accent": look.accent_color,
    "--games-arrow": look.arrow_color,
    fontFamily: fontFamily(look.font),
  } satisfies CSSProperties;

  return (
    <div ref={box} className={styles.preview_column}>
      <div
        ref={games}
        className={cx(
          "games",
          carousel && "games-carousel",
          look.layout === "horizontal" && "games-horizontal",
          look.pictures_only && "games-pictures-only",
          look.format === "sticker" && "games-sticker",
          look.text_below && "games-text-below",
          look.event_size !== "small" && `games-event-${look.event_size}`,
          look.count_size !== "small" && `games-count-${look.count_size}`,
        )}
        style={style}
      >
        <ol className="games-rows" aria-label={label}>
          {rows.map((row, index) => {
            const pictures = row.pictures.filter(
              (src) => !broken.includes(src),
            );
            const image =
              row.image && !broken.includes(row.image) ? row.image : null;
            const onError = (src: string) => () =>
              setBroken((all) => (all.includes(src) ? all : [...all, src]));
            return (
              <li
                key={row.id}
                className={cx(
                  "games-row",
                  lit.includes(row.id) && "games-lit",
                  index === current && "games-current",
                  image && "has-result-picture",
                  row.timed && "games-timed",
                )}
              >
                <span
                  className={cx(
                    "games-side games-event",
                    pictures.length > 0 && !row.withText && "has-picture",
                  )}
                >
                  {row.event && <span className="games-text">{row.event}</span>}
                  {pictures.length > 0 && (
                    <span className="games-slot">
                      {pictures.map((src, i) => (
                        <img
                          key={src}
                          className={cx(
                            i !== pictureTurn % pictures.length && "games-away",
                          )}
                          src={src}
                          alt=""
                          onError={onError(src)}
                        />
                      ))}
                      {row.eventCount > 0 && (
                        <span className="games-count">{row.eventCount}</span>
                      )}
                    </span>
                  )}
                </span>
                <PixelArrow className="games-arrow" />
                <span
                  className={cx(
                    "games-side games-result",
                    image && "has-picture",
                  )}
                >
                  {image && (
                    <span className="games-slot games-slot-result">
                      <img
                        src={image}
                        alt=""
                        onLoad={(e) => sharpen(e.currentTarget)}
                        onError={onError(image)}
                      />
                      {row.count !== "" && (
                        <span className="games-count">{row.count}</span>
                      )}
                    </span>
                  )}
                  {row.name && (
                    <span className="games-text games-name">{row.name}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
