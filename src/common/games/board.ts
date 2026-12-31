import type { GamesOverlay } from "../schemas";
import type { GameOverlayRow } from "../types";

// How long a row stays lit after its last run
const LIT_MS = 1500;
// How long one at a time shows each row
const TURN_MS = 3000;
// How long each of an event's gifts shows in their one slot
const ROTATE_MS = 2000;

const ARROW = `<svg class="games-arrow" viewBox="0 0 11 9" aria-hidden="true"><path d="M6 0H7V1H8V2H9V3H10V4H11V5H10V6H9V7H8V8H7V9H6V6H0V3H6Z"></path></svg>`;

type Timer = ReturnType<typeof setTimeout>;

type Options = {
  // The px its rows may take, wide and high: more shrinks them all
  room: () => [width: number, height: number];
  // Its rows are drawn or measured anew, or one at a time turned
  onDraw?: () => void;
};

export type GamesBoard = ReturnType<typeof createGamesBoard>;

// A Minecraft picture drawn at twice its size or more, like a 16×16 icon,
// keeps its pixels sharp. Smaller scales stay smooth: Chromium's pixelated is
// nearest-neighbor shrinking too, which makes renders jagged.
const sharpen = (img: HTMLImageElement) =>
  img.classList.toggle(
    "games-pixelated",
    img.naturalWidth > 0 && img.naturalWidth * 2 <= img.clientWidth,
  );

// A count wider than its picture, like 100000000, shrinks to a bit more than
// it: it would run over the arrow, or be cut at the source's edge
const narrow = (count: HTMLElement) => {
  count.style.removeProperty("--games-narrow");
  const room = count.parentElement!.offsetWidth * 1.15;
  if (count.offsetWidth > room) {
    count.style.setProperty("--games-narrow", String(room / count.offsetWidth));
  }
};

// Text only, so a name can't add markup
const text = (value: string, className: string) => {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = value;
  return span;
};

/**
 * Draws a game's overlay in `root`, a `.games` element: its page (games.html)
 * and the app's previews share it, so they can't drift. Only type imports:
 * games.html inlines it as a classic script (see inlineScript in
 * electron.vite.config.ts).
 */
export function createGamesBoard(root: HTMLElement, { room, onDraw }: Options) {
  // The row one at a time turns to and stays on, null to take turns
  let held: string | null = null;

  // One column's rows, in a list of their own: one at a time turns in each on
  // its own, as at its own path
  const createColumn = () => {
    const list = document.createElement("ol");
    list.className = "games-rows";
    root.append(list);
    let rows: GameOverlayRow[] = [];
    let carousel = false;
    // The row one at a time shows, and its next turn
    let turn = 0;
    let turning: Timer | undefined;
    // The lit rows' ids, each with the timeout that puts it out
    const lit = new Map<string, Timer>();
    // The turns so far, so every slot shows its pictures in step
    let tick = 0;
    // The turn's picture shows; a slot's only one always does
    const show = (box: Element) =>
      box
        .querySelectorAll("img")
        .forEach((img, index, all) =>
          img.classList.toggle("games-away", index !== tick % all.length),
        );
    // From the first picture, then the next every ROTATE_MS
    let rotating: Timer | undefined;
    const rotate = () => {
      clearInterval(rotating);
      tick = 0;
      list.querySelectorAll(".games-slot").forEach(show);
      rotating = setInterval(() => {
        tick++;
        list.querySelectorAll(".games-slot").forEach(show);
      }, ROTATE_MS);
    };
    rotate();

    // The pictures of one side, taking turns in one slot, with how many in
    // the corner like an inventory's stack. One that doesn't load goes, and
    // with none left the side shows its text again.
    const slot = (
      sources: string[],
      result: boolean,
      count: string | number,
    ) => {
      const box = document.createElement("span");
      box.className = result ? "games-slot games-slot-result" : "games-slot";
      for (const src of sources) {
        const img = document.createElement("img");
        img.alt = "";
        img.addEventListener("error", () => {
          const side = box.parentElement;
          const li = side?.parentElement;
          img.remove();
          if (!box.querySelector("img")) box.remove();
          else show(box);
          side?.classList.toggle(
            "has-picture",
            !!side.querySelector(".games-slot"),
          );
          li?.classList.toggle(
            "has-result-picture",
            !!li.querySelector(".games-slot-result"),
          );
          fit();
        });
        if (result) img.addEventListener("load", () => sharpen(img));
        img.src = src;
        box.append(img);
      }
      show(box);
      if (count) box.append(text(String(count), "games-count"));
      return box;
    };

    // The event's pictures, or its text without any (a chat's message with
    // them too), by the arrow, then the action's picture and name
    const rowElement = (row: GameOverlayRow) => {
      const event = document.createElement("span");
      event.className = "games-side games-event";
      if (row.event) event.append(text(row.event, "games-text"));
      if (row.pictures.length > 0) {
        event.append(slot(row.pictures, false, row.eventCount));
      }
      event.classList.toggle(
        "has-picture",
        row.pictures.length > 0 && !row.withText,
      );
      const result = document.createElement("span");
      result.className = "games-side games-result";
      if (row.image) result.append(slot([row.image], true, row.count));
      if (row.name) result.append(text(row.name, "games-text games-name"));
      result.classList.toggle("has-picture", !!row.image);
      const li = document.createElement("li");
      li.className = "games-row";
      // The sticker format puts the event's picture on its corner
      li.classList.toggle("has-result-picture", !!row.image);
      li.classList.toggle("games-timed", row.timed);
      li.append(event, result);
      event.insertAdjacentHTML("afterend", ARROW);
      return li;
    };

    // Lit rows, and the one one at a time shows
    const mark = () => {
      [...list.children].forEach((li, index) => {
        li.classList.toggle("games-lit", lit.has(rows[index].id));
        li.classList.toggle("games-current", index === turn);
      });
      onDraw?.();
    };

    // A row's turn lasts until each of its gifts has shown, from the first,
    // and at least TURN_MS
    const wait = () => {
      const gifts =
        list.children[turn]?.querySelectorAll(".games-event img").length ?? 0;
      clearTimeout(turning);
      turning = setTimeout(next, Math.max(TURN_MS, gifts * ROTATE_MS));
    };
    // A lit row keeps its turn until it goes out
    const next = () => {
      const at = rows.findIndex((row) => row.id === held);
      const to = at === -1 ? (turn + 1) % rows.length : at;
      if (carousel && rows.length > 1 && to !== turn && !isLit()) {
        turn = to;
        mark();
        rotate();
      }
      wait();
    };
    const turnAgain = () => {
      if (carousel) rotate();
      wait();
    };
    turnAgain();

    // Whether the row one at a time shows is lit
    const isLit = () => lit.has(rows[turn]?.id);

    // Runs in a burst keep the row lit, 1.5 s after the last. One at a time
    // turns to it, unless the row it shows is still lit: two actions on one
    // gift would flip between their rows every run.
    const light = (id: string) => {
      const keeps = isLit();
      clearTimeout(lit.get(id));
      lit.set(
        id,
        setTimeout(() => {
          lit.delete(id);
          mark();
        }, LIT_MS),
      );
      const index = rows.findIndex((row) => row.id === id);
      if (carousel && index !== -1 && index !== turn && !keeps) {
        turn = index;
        turnAgain();
      }
      mark();
    };

    // The row held changed: a turn to it, or a whole one from here
    const hold = () => {
      const at = rows.findIndex((row) => row.id === held);
      if (at !== -1 && at !== turn) {
        turn = at;
        mark();
        turnAgain();
      } else wait();
    };

    const update = (changed: GameOverlayRow[], oneAtATime: boolean) => {
      // One at a time just turned on or off
      const switched = carousel !== oneAtATime;
      carousel = oneAtATime;
      // Only when they changed, so the page redraws only then
      if (JSON.stringify(changed) !== JSON.stringify(rows)) {
        // One at a time stays on the row it shows, if it's still there
        const shown = changed.some((row) => row.id === held)
          ? held
          : rows[turn]?.id;
        rows = changed;
        turn = Math.max(
          0,
          rows.findIndex((row) => row.id === shown),
        );
        list.replaceChildren(...rows.map(rowElement));
        mark();
        turnAgain();
      } else if (switched) {
        turnAgain();
      }
    };

    const remove = () => {
      clearInterval(rotating);
      clearTimeout(turning);
      lit.forEach((timeout) => clearTimeout(timeout));
      list.remove();
    };

    return { update, light, hold, remove };
  };

  // The columns shown, in order
  const columns: ReturnType<typeof createColumn>[] = [];

  // Wide fonts or many rows shrink everything until it all fits
  const fit = () => {
    root.style.setProperty("--fit", "1");
    const width = root.offsetWidth;
    const height = root.offsetHeight;
    if (width && height) {
      const [wide, high] = room();
      root.style.setProperty(
        "--fit",
        String(Math.min(1, wide / width, high / height)),
      );
    }
    root
      .querySelectorAll<HTMLImageElement>(".games-slot-result img")
      .forEach(sharpen);
    root.querySelectorAll<HTMLElement>(".games-count").forEach(narrow);
    onDraw?.();
  };
  addEventListener("resize", fit);
  // The fonts' widths are known once they've loaded, which starts only with
  // the first text
  document.fonts?.addEventListener("loadingdone", fit);

  return {
    /** Draws the game's rows, or only a column's; 0 for every column. */
    show(look: GamesOverlay, rows: GameOverlayRow[], column: number) {
      // Its own, or each that has rows
      const shown = column
        ? [column]
        : [...new Set(rows.map((row) => row.column))].sort((a, b) => a - b);
      root.style.setProperty("--games-text", look.text_color);
      root.style.setProperty("--games-accent", look.accent_color);
      root.style.setProperty("--games-arrow", look.arrow_color);
      // One CSS property, so a font's name can't inject anything
      const font = look.font.trim();
      root.style.fontFamily = font
        ? `${JSON.stringify(font)}, "Archivo Variable", sans-serif`
        : "";
      const carousel = look.layout === "carousel";
      const classes = {
        "games-carousel": carousel,
        "games-horizontal": look.layout === "horizontal",
        "games-pictures-only": look.pictures_only,
        "games-sticker": look.format === "sticker",
        "games-text-below": look.text_below,
        "games-event-medium": look.event_size === "medium",
        "games-event-large": look.event_size === "large",
        "games-count-medium": look.count_size === "medium",
        "games-count-large": look.count_size === "large",
        "games-columns": shown.length > 1,
      };
      for (const [name, on] of Object.entries(classes)) {
        root.classList.toggle(name, on);
      }
      while (columns.length > shown.length) columns.pop()!.remove();
      while (columns.length < shown.length) columns.push(createColumn());
      columns.forEach((one, index) =>
        one.update(
          rows.filter((row) => row.column === shown[index]),
          carousel,
        ),
      );
      fit();
    },
    /** Lights the row of an action that ran. */
    light(id: string) {
      columns.forEach((one) => one.light(id));
    },
    /** One at a time turns to the row and stays on it, null to go on. */
    hold(id: string | null) {
      if (id === held) return;
      held = id;
      columns.forEach((one) => one.hold());
    },
    destroy() {
      removeEventListener("resize", fit);
      document.fonts?.removeEventListener("loadingdone", fit);
      while (columns.length > 0) columns.pop()!.remove();
    },
  };
}
