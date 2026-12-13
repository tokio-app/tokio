import type {
  PollCardView,
  PollRowView,
  PollsBoard,
  PollsBoardOptions,
  PollsBoardView,
  PollsCardView,
} from "../types/polls";

// The cards' order in the stack, top to bottom
const ORDER: PollsCardView["kind"][] = ["poll"];
// A card's fade out, overlay.css's polls-out
export const LEAVE_MS = 250;
// The time left takes the accent from here on
export const HURRY_MS = 10_000;

const node = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  name: string,
  parent?: HTMLElement,
) => {
  const el = document.createElement(tag);
  el.className = `polls-${name}`;
  parent?.append(el);
  return el;
};

const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

// 1:05, rounded up so 0:00 shows only at the end
const clockText = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

interface Row {
  el: HTMLLIElement;
  // The chip with what to type, or the gift's picture
  mark: HTMLElement;
  label: HTMLElement;
  percent: HTMLElement;
  fill: HTMLElement;
}

interface Card {
  kind: PollsCardView["kind"];
  el: HTMLElement;
  head: HTMLElement;
  title: HTMLElement;
  time: HTMLElement;
  list: HTMLOListElement;
  rows: Row[];
  help: HTMLElement;
  total: HTMLElement;
  // performance.now() when the time runs out, null without a time
  ends: number | null;
  // Removes it once it faded out
  leaving: ReturnType<typeof setTimeout> | null;
}

function createRow(list: HTMLOListElement): Row {
  const el = node("li", "row", list);
  const mark = node("span", "chip", el);
  const label = node("span", "label", el);
  const percent = node("span", "percent", el);
  const bar = node("span", "bar", el);
  const fill = node("span", "fill", bar);
  return { el, mark, label, percent, fill };
}

// The chip says what to type; with gift votes the gift's picture takes its
// place, an empty chip when the gift list misses it
function setMark(row: Row, view: PollRowView) {
  const picture = !!view.gift;
  if (picture !== row.mark instanceof HTMLImageElement) {
    const next = picture ? node("img", "gift") : node("span", "chip");
    if (next instanceof HTMLImageElement) next.alt = "";
    row.mark.replaceWith(next);
    row.mark = next;
  }
  if (row.mark instanceof HTMLImageElement) {
    if (row.mark.getAttribute("src") !== view.gift) row.mark.src = view.gift!;
  } else {
    setText(row.mark, view.chip ?? "");
  }
}

function drawRows(card: Card, view: PollCardView) {
  while (card.rows.length > view.rows.length) card.rows.pop()!.el.remove();
  while (card.rows.length < view.rows.length) {
    card.rows.push(createRow(card.list));
  }
  view.rows.forEach((rowView, at) => {
    const row = card.rows[at];
    setMark(row, rowView);
    setText(row.label, rowView.label);
    setText(row.percent, `${rowView.percent}%`);
    // A new row has no style to ease from, so it's drawn at once
    row.fill.style.transform = `scaleX(${rowView.percent / 100})`;
    row.el.classList.toggle("polls-lead", rowView.lead);
  });
}

function createCard(kind: PollsCardView["kind"]): Card {
  const el = node("section", `card polls-${kind}`);
  const head = node("div", "head", el);
  const title = node("div", "title", head);
  const time = node("div", "time", head);
  const list = node("ol", "rows", el);
  const foot = node("div", "foot", el);
  const help = node("span", "help", foot);
  const total = node("span", "total", foot);
  return {
    kind,
    el,
    head,
    title,
    time,
    list,
    rows: [],
    help,
    total,
    ends: null,
    leaving: null,
  };
}

/**
 * Draws the overlay's cards into root, the same on the overlay page
 * (polls.html), in the app's previews and in Overlay Studio's editor. The
 * host loads overlay.css and sets --polls-base, the size everything scales
 * from at 100%. Only type imports: polls.html inlines it as a classic
 * script, on the global TokioBoard (`?script`).
 */
export function createPollsBoard(
  root: HTMLElement,
  options: PollsBoardOptions = {},
): PollsBoard {
  const { still = false } = options;
  const cards = new Map<PollsCardView["kind"], Card>();
  let ticker: ReturnType<typeof setInterval> | null = null;
  root.classList.add("polls-board");

  const drawTime = (card: Card, remaining: number) => {
    setText(card.time, clockText(remaining));
    card.time.classList.toggle("polls-hurry", remaining <= HURRY_MS);
  };

  // Four times a second while a card counts down: only a new text touches
  // the page
  const tick = () => {
    const now = performance.now();
    for (const card of cards.values()) {
      if (card.ends !== null) drawTime(card, card.ends - now);
    }
  };

  const drawPoll = (card: Card, view: PollCardView) => {
    card.el.dataset.id = view.id;
    setText(card.title, view.title);
    card.title.hidden = !view.title;
    card.time.hidden = view.remaining === null;
    card.head.hidden = !view.title && view.remaining === null;
    card.ends =
      view.remaining === null || still
        ? null
        : performance.now() + view.remaining;
    if (view.remaining !== null) drawTime(card, view.remaining);
    drawRows(card, view);
    setText(card.help, view.help);
    setText(card.total, view.total);
    card.el.classList.toggle("polls-ended", view.ended);
    // Once it ended with a winner, or a tie, the other rows dim
    card.el.classList.toggle(
      "polls-decided",
      view.ended && view.rows.some((row) => row.lead),
    );
  };

  const leave = (card: Card) => {
    if (card.leaving) return;
    card.ends = null;
    card.el.classList.add("polls-leaving");
    card.leaving = setTimeout(() => {
      card.el.remove();
      cards.delete(card.kind);
    }, LEAVE_MS);
  };

  const show = (view: PollsBoardView | null) => {
    if (view) {
      const { look } = view;
      root.classList.toggle("polls-bottom", look.anchor === "bottom");
      root.style.setProperty("--polls-size", String(look.size));
      root.style.setProperty("--polls-card", look.card);
      root.style.setProperty("--polls-text", look.text);
      root.style.setProperty("--polls-muted", look.muted);
      root.style.setProperty("--polls-accent", look.accent);
      root.style.setProperty("--polls-track", look.track);
      root.style.setProperty("--polls-fill", look.fill);
      // One property, so a font's name can't inject anything
      const font = look.font.trim();
      root.style.fontFamily = font
        ? `${JSON.stringify(font)}, "Archivo Variable", sans-serif`
        : "";
    }
    const shown = view?.cards ?? [];
    for (const card of cards.values()) {
      if (!shown.some((c) => c.kind === card.kind)) leave(card);
    }
    for (const cardView of shown) {
      let card = cards.get(cardView.kind);
      if (!card) {
        card = createCard(cardView.kind);
        cards.set(card.kind, card);
        const next = ORDER.slice(ORDER.indexOf(card.kind) + 1)
          .map((kind) => cards.get(kind)?.el)
          .find(Boolean);
        root.insertBefore(card.el, next ?? null);
      } else if (card.leaving) {
        // Back before it faded out
        clearTimeout(card.leaving);
        card.leaving = null;
        card.el.classList.remove("polls-leaving");
      }
      drawPoll(card, cardView);
    }
    const counting = [...cards.values()].some((card) => card.ends !== null);
    if (counting && !ticker) ticker = setInterval(tick, 250);
    if (!counting && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };

  const destroy = () => {
    if (ticker) clearInterval(ticker);
    ticker = null;
    for (const card of cards.values()) {
      if (card.leaving) clearTimeout(card.leaving);
      card.el.remove();
    }
    cards.clear();
  };

  return { show, destroy };
}
