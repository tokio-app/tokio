import type {
  PollCardView,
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
const HURRY_MS = 10_000;
// How long each gift shows before the next takes its turn
export const TURN_MS = 2000;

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

// Gifts that show one at a time, in step with every other turn on the board
interface Turn {
  el: HTMLElement;
  imgs: HTMLImageElement[];
}

interface Row {
  el: HTMLLIElement;
  chip: HTMLElement;
  // What to type for it, unless its gifts take its place
  chipText: HTMLElement;
  chipTurn: Turn;
  label: HTMLElement;
  // Its gifts after the label, while TikTok is on "gifts" and others type
  turn: Turn;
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
  helpLine: HTMLElement;
  help: HTMLElement;
  // The chosen gifts, after the help line's words
  helpTurn: Turn;
  total: HTMLElement;
  // performance.now() when the time runs out, null without a time
  ends: number | null;
  // Removes it once it faded out
  leaving: ReturnType<typeof setTimeout> | null;
}

function createTurn(parent: HTMLElement): Turn {
  const el = node("span", "turn", parent);
  el.hidden = true;
  return { el, imgs: [] };
}

// The one picture of the turn's on
function showTurn(turn: Turn, at: number) {
  turn.imgs.forEach((img, i) => {
    img.classList.toggle("polls-on", i === at % turn.imgs.length);
  });
}

// One picture per gift, stacked and kept by place, so a picture already
// drawn doesn't load again
function drawTurn(turn: Turn, pictures: string[], at: number) {
  const { imgs } = turn;
  while (imgs.length > pictures.length) imgs.pop()!.remove();
  while (imgs.length < pictures.length) {
    const img = node("img", "gift", turn.el);
    img.alt = "";
    imgs.push(img);
  }
  pictures.forEach((picture, i) => {
    if (imgs[i].getAttribute("src") !== picture) imgs[i].src = picture;
  });
  turn.el.hidden = pictures.length === 0;
  showTurn(turn, at);
}

function createRow(list: HTMLOListElement): Row {
  const el = node("li", "row", list);
  const chip = node("span", "chip", el);
  const chipText = node("span", "chip-text", chip);
  const chipTurn = createTurn(chip);
  // The label and its gift flow as one text, the picture after the last word
  const name = node("span", "name", el);
  const label = node("span", "label", name);
  const turn = createTurn(name);
  const percent = node("span", "percent", el);
  const bar = node("span", "bar", el);
  const fill = node("span", "fill", bar);
  return { el, chip, chipText, chipTurn, label, turn, percent, fill };
}

function drawRows(card: Card, view: PollCardView, turnAt: number) {
  while (card.rows.length > view.rows.length) card.rows.pop()!.el.remove();
  while (card.rows.length < view.rows.length) {
    card.rows.push(createRow(card.list));
  }
  view.rows.forEach((rowView, at) => {
    const row = card.rows[at];
    // An option without gifts keeps its number
    const inChip = view.giftChips && rowView.gifts.length > 0;
    setText(row.chipText, rowView.chip);
    row.chipText.hidden = inChip;
    drawTurn(row.chipTurn, inChip ? rowView.gifts : [], turnAt);
    setText(row.label, rowView.label);
    drawTurn(row.turn, inChip ? [] : rowView.gifts, turnAt);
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
  // The words and the gift flow as one text, as a row's name does
  const helpLine = node("span", "help", foot);
  const help = node("span", "help-text", helpLine);
  const helpTurn = createTurn(helpLine);
  const total = node("span", "total", foot);
  return {
    kind,
    el,
    head,
    title,
    time,
    list,
    rows: [],
    helpLine,
    help,
    helpTurn,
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
  // Which of each turn's gifts shows, all in step
  let turnAt = 0;
  let turner: ReturnType<typeof setInterval> | null = null;
  const turns = () =>
    [...cards.values()].flatMap((card) => [
      card.helpTurn,
      ...card.rows.flatMap((row) => [row.chipTurn, row.turn]),
    ]);
  const turn = () => {
    turnAt++;
    for (const t of turns()) showTurn(t, turnAt);
  };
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
    drawRows(card, view, turnAt);
    setText(card.help, view.help);
    drawTurn(card.helpTurn, view.gifts, turnAt);
    card.helpLine.hidden = !view.help && view.gifts.length === 0;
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
    const turning = turns().some((t) => t.imgs.length > 1);
    if (turning && !turner) turner = setInterval(turn, TURN_MS);
    if (!turning && turner) {
      clearInterval(turner);
      turner = null;
    }
  };

  const destroy = () => {
    if (ticker) clearInterval(ticker);
    ticker = null;
    if (turner) clearInterval(turner);
    turner = null;
    for (const card of cards.values()) {
      if (card.leaving) clearTimeout(card.leaving);
      card.el.remove();
    }
    cards.clear();
  };

  return { show, destroy };
}
