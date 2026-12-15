import type {
  GiveawayCardView,
  PollCardView,
  PollsBoard,
  PollsBoardOptions,
  PollsBoardView,
  PollsCardView,
  WheelCardView,
  WheelSegmentView,
} from "../types/polls";

// The cards' order in the stack, top to bottom
const ORDER: PollsCardView["kind"][] = ["poll", "giveaway", "wheel"];
// A card's fade out, overlay.css's polls-out
export const LEAVE_MS = 250;
// The time left takes the accent from here on
const HURRY_MS = 10_000;
// How long each gift shows before the next takes its turn
export const TURN_MS = 2000;
// Full turns a spin makes before it lands, and a giveaway's wheel per 5 s
// of its draw
const SPIN_TURNS = 6;
const DRAW_TURNS = 4;
// The draw time a roll's steps and the giveaway wheel's turns are set for:
// a longer draw takes more, at the same pace
const DRAW_PACE_MS = 5000;
// Where in its draw a giveaway's wheel lands, so the winner shows a beat
// before the draw ends
const DRAW_LANDS = 0.85;
// How often a rolling name changes at most
const ROLL_MS = 50;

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
  votes: HTMLElement;
  percent: HTMLElement;
  fill: HTMLElement;
}

// A picture in a circle, the name's initial behind it when it has none or
// it fails to load
interface Face {
  el: HTMLElement;
  img: HTMLImageElement;
  initial: HTMLElement;
}

// A wheel: its disc turns, the pointer at the top stays
interface Wheel {
  el: HTMLElement;
  disc: HTMLElement;
  // The one segment's name, upright: a whole disc rests at any angle
  whole: HTMLElement;
  // The segments drawn, so an update that changes nothing redraws nothing
  drawn: string;
  // Degrees the disc is turned to, clockwise
  angle: number;
  // The spin or draw it turned for, so it turns once per id
  for: string | null;
  // Until it lands
  landing: ReturnType<typeof setTimeout> | null;
}

// One of a giveaway's newest entrants
interface Join {
  el: HTMLElement;
  face: Face;
  name: HTMLElement;
}

// An entrant in an elimination
interface Tile {
  el: HTMLLIElement;
  face: Face;
  name: HTMLElement;
}

// A giveaway's winner's place
interface Slot {
  el: HTMLLIElement;
  place: HTMLElement;
  face: Face;
  name: HTMLElement;
}

interface Giveaway {
  enter: HTMLElement;
  chip: HTMLElement;
  enterText: HTMLElement;
  joinList: HTMLElement;
  // By entry, so one already shown keeps its node
  joins: Map<number, Join>;
  // An elimination's entrants, made anew for each draw
  tileList: HTMLOListElement;
  tiles: Tile[];
  // The card's total, which an elimination counts down
  total: HTMLElement;
  wheel: Wheel;
  // Whether the wheel landed on its winner
  landed: boolean;
  list: HTMLOListElement;
  slots: Slot[];
  view: GiveawayCardView | null;
  // The draw playing, its places and when it began (performance.now())
  drawId: string | null;
  start: number;
  // How far it was when the page got it: a place settled by then doesn't
  // sweep
  caught: number;
  // The places settled, by this draw or before it
  settled: Set<number>;
}

interface WheelCard {
  wheel: Wheel;
  result: HTMLElement;
  face: Face;
  resultText: HTMLElement;
  by: HTMLElement;
  view: WheelCardView | null;
  // Whether the spin landed
  landed: boolean;
}

interface Card {
  kind: PollsCardView["kind"];
  el: HTMLElement;
  head: HTMLElement;
  title: HTMLElement;
  time: HTMLElement;
  list: HTMLOListElement;
  // By option, so a row keeps its node when the leader moves up
  rows: Map<number, Row>;
  foot: HTMLElement;
  helpLine: HTMLElement;
  help: HTMLElement;
  // The chosen gifts, after the help line's words
  helpTurn: Turn;
  total: HTMLElement;
  // performance.now() when the time runs out, null without a time
  ends: number | null;
  // Removes it once it faded out
  leaving: ReturnType<typeof setTimeout> | null;
  giveaway?: Giveaway;
  wheel?: WheelCard;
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

function createRow(): Row {
  const el = node("li", "row");
  const chip = node("span", "chip", el);
  const chipText = node("span", "chip-text", chip);
  const chipTurn = createTurn(chip);
  // The label and its gift flow as one text, the picture after the last word
  const name = node("span", "name", el);
  const label = node("span", "label", name);
  const turn = createTurn(name);
  const numbers = node("span", "numbers", el);
  const votes = node("span", "votes", numbers);
  const percent = node("span", "percent", numbers);
  const bar = node("span", "bar", el);
  const fill = node("span", "fill", bar);
  return { el, chip, chipText, chipTurn, label, turn, votes, percent, fill };
}

function drawRows(card: Card, view: PollCardView, turnAt: number) {
  const keys = new Set(view.rows.map((row) => row.key));
  for (const [key, row] of card.rows) {
    if (keys.has(key)) continue;
    row.el.remove();
    card.rows.delete(key);
  }
  // Where each row was, so a row that moves slides from there
  const was = new Map(
    [...card.rows].map(([key, row]) => [key, row.el.offsetTop]),
  );
  view.rows.forEach((rowView, at) => {
    let row = card.rows.get(rowView.key);
    if (!row) {
      row = createRow();
      card.rows.set(rowView.key, row);
    }
    const there = card.list.children[at];
    if (there !== row.el) card.list.insertBefore(row.el, there ?? null);
    // An option without gifts keeps its number
    const inChip = view.giftChips && rowView.gifts.length > 0;
    setText(row.chipText, rowView.chip);
    row.chipText.hidden = inChip;
    drawTurn(row.chipTurn, inChip ? rowView.gifts : [], turnAt);
    setText(row.label, rowView.label);
    drawTurn(row.turn, inChip ? [] : rowView.gifts, turnAt);
    setText(row.votes, rowView.votes);
    row.votes.hidden = !rowView.votes;
    // Quieter beside its share
    row.votes.classList.toggle("polls-quiet", !!rowView.share);
    setText(row.percent, rowView.share);
    row.percent.hidden = !rowView.share;
    // A new row has no style to ease from, so it's drawn at once
    row.fill.style.transform = `scaleX(${rowView.percent / 100})`;
    row.el.classList.toggle("polls-lead", rowView.lead);
    row.el.classList.toggle("polls-colored", rowView.color !== null);
    if (rowView.color)
      row.el.style.setProperty("--polls-option", rowView.color);
    else row.el.style.removeProperty("--polls-option");
  });
  for (const [key, top] of was) {
    const el = card.rows.get(key)!.el;
    const by = top - el.offsetTop;
    if (by) slideFrom(el, `translateY(${by}px)`);
  }
}

// A node that moved starts where it was and eases into its place (FLIP),
// as 103 has neither moveBefore nor view transitions
function slideFrom(el: HTMLElement, transform: string) {
  el.style.transition = "none";
  el.style.transform = transform;
  // Laid out there before the transition takes it home
  void el.offsetTop;
  el.style.transition = "";
  el.style.transform = "";
}

function createFace(parent: HTMLElement): Face {
  const el = node("span", "face", parent);
  const initial = node("span", "initial", el);
  const img = node("img", "picture", el);
  img.alt = "";
  img.hidden = true;
  img.onerror = () => {
    img.hidden = true;
    initial.hidden = false;
  };
  return { el, img, initial };
}

// The first letter as people see it, an emoji whole. Made once: a rolling
// draw draws faces 20 times a second.
const letters = new Intl.Segmenter();

function drawFace(face: Face, name: string, picture: string) {
  const segments = letters.segment(name.trim());
  const first = segments[Symbol.iterator]().next();
  setText(
    face.initial,
    first.done ? "" : first.value.segment.toLocaleUpperCase(),
  );
  if ((face.img.getAttribute("src") ?? "") === picture) return;
  if (picture) face.img.src = picture;
  else face.img.removeAttribute("src");
  face.img.hidden = !picture;
  face.initial.hidden = !!picture;
}

function createWheel(): Wheel {
  const el = node("div", "wheel-box");
  const disc = node("div", "disc", el);
  const whole = node("span", "whole", el);
  whole.hidden = true;
  node("span", "hub", el);
  node("span", "pointer", el);
  return { el, disc, whole, drawn: "", angle: 0, for: null, landing: null };
}

// The disc from its segments, each as big as its share from the top,
// clockwise, its label along its middle
function drawDisc(wheel: Wheel, segments: WheelSegmentView[]) {
  const drawn = JSON.stringify(segments);
  if (wheel.drawn === drawn) return;
  wheel.drawn = drawn;
  const { disc, whole } = wheel;
  disc.replaceChildren();
  // One left (remove took the rest, or one entrant): its name doesn't turn
  const one = segments.length === 1;
  whole.hidden = !one;
  whole.textContent = one ? segments[0].text : "";
  whole.style.color = one ? segments[0].ink : "";
  let from = 0;
  const stops = segments.map((segment) => {
    const to = from + segment.share * 360;
    if (one) {
      from = to;
      return `${segment.color} 0deg 360deg`;
    }
    const label = node("span", "slice", disc);
    label.textContent = segment.text;
    label.style.color = segment.ink;
    const mid = (from + to) / 2;
    // The left half's labels turn the other way, so none reads upside down
    const flip = mid > 180;
    label.classList.toggle("polls-flip", flip);
    label.style.transform = `rotate(${mid + (flip ? 90 : -90)}deg)`;
    const stop = `${segment.color} ${from}deg ${to}deg`;
    from = to;
    return stop;
  });
  disc.style.backgroundImage = `conic-gradient(${stops.join(", ")})`;
  // Narrower wedges, smaller words
  const n = segments.length;
  disc.style.fontSize = n > 16 ? "0.5em" : n > 8 ? "0.6em" : "0.7em";
}

// 0 to 1 from an id, the same on every page
function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return (h >>> 0) / 2 ** 32;
}

/**
 * The angle that puts segment `at` under the pointer, at a spot inside it
 * the id picks, `turns` full turns past `from`.
 */
export function landingAngle(
  from: number,
  segments: Pick<WheelSegmentView, "share">[],
  at: number,
  id: string,
  turns: number,
) {
  const start = segments
    .slice(0, at)
    .reduce((sum, segment) => sum + segment.share * 360, 0);
  const size = (segments[at]?.share ?? 0) * 360;
  const spot = start + size * (0.2 + 0.6 * hash(id));
  // The disc turned by A shows its angle -A under the pointer
  return from + turns * 360 + ((((-spot - from) % 360) + 360) % 360);
}

/**
 * Turns the wheel once per id to land on segment `at` over `ms`, `elapsed`
 * of it gone, then calls land. Without motion it's there at once.
 */
function turnWheel(
  wheel: Wheel,
  spin: { id: string; at: number; elapsed: number; ms: number },
  segments: WheelSegmentView[],
  turns: number,
  motion: boolean,
  land: () => void,
) {
  if (wheel.for === spin.id) return;
  wheel.for = spin.id;
  if (wheel.landing) clearTimeout(wheel.landing);
  wheel.landing = null;
  const { disc } = wheel;
  // From where it rests, laid out there before the transition starts
  disc.classList.remove("polls-turning");
  wheel.angle %= 360;
  disc.style.transform = `rotate(${wheel.angle}deg)`;
  const to = landingAngle(wheel.angle, segments, spin.at, spin.id, turns);
  const left = motion ? spin.ms - spin.elapsed : 0;
  if (left > 0) {
    void disc.offsetWidth;
    disc.style.transitionDuration = `${spin.ms}ms`;
    // A page that opens mid-spin starts partway through
    disc.style.transitionDelay = `${-spin.elapsed}ms`;
    disc.classList.add("polls-turning");
  }
  disc.style.transform = `rotate(${to}deg)`;
  wheel.angle = to;
  if (left > 0) {
    wheel.landing = setTimeout(() => {
      wheel.landing = null;
      land();
    }, left);
  } else land();
}

function createSlot(parent: HTMLElement): Slot {
  const el = node("li", "slot", parent);
  const place = node("span", "place", el);
  const face = createFace(el);
  const name = node("span", "slot-name", el);
  return { el, place, face, name };
}

// The newest entrants, newest first. Only a new one is added, so it alone
// fades in; the others slide along.
function drawJoins(g: Giveaway, joins: GiveawayCardView["joins"]) {
  const keys = new Set(joins.map((join) => join.key));
  for (const [key, join] of g.joins) {
    if (keys.has(key)) continue;
    join.el.remove();
    g.joins.delete(key);
  }
  const was = new Map(
    [...g.joins].map(([key, join]) => [key, join.el.offsetLeft]),
  );
  joins.forEach((view, at) => {
    let join = g.joins.get(view.key);
    if (!join) {
      const el = node("span", "join");
      const face = createFace(el);
      join = { el, face, name: node("span", "join-name", el) };
      g.joins.set(view.key, join);
    }
    const there = g.joinList.children[at];
    if (there !== join.el) g.joinList.insertBefore(join.el, there ?? null);
    setText(join.name, view.name);
    drawFace(join.face, view.name, view.picture);
  });
  for (const [key, left] of was) {
    const el = g.joins.get(key)!.el;
    const by = left - el.offsetLeft;
    if (by) slideFrom(el, `translateX(${by}px)`);
  }
}

// An elimination's entrants, once per draw
function createTiles(g: Giveaway, view: GiveawayCardView) {
  g.tiles = view.shown.map(({ name, picture }) => {
    const el = node("li", "tile");
    const face = createFace(el);
    const tile = { el, face, name: node("span", "tile-name", el) };
    setText(tile.name, name);
    drawFace(face, name, picture);
    return tile;
  });
  g.tileList.replaceChildren(...g.tiles.map((tile) => tile.el));
}

// When an elimination's last knockout falls, 0 without one
const lastKnockout = (view: GiveawayCardView) =>
  Math.max(0, ...view.out.map((knockout) => knockout.at));

// The elimination `t` into its draw: who's out, struck through and left in
// place as a ghost, and once the last went, the ones left lit
function drawTiles(g: Giveaway, view: GiveawayCardView, t: number) {
  const out = new Map(view.out.map(({ at, index }) => [index, at]));
  const done = t >= lastKnockout(view);
  g.tiles.forEach((tile, i) => {
    const at = out.get(i);
    const gone = at !== undefined && at <= t;
    tile.el.classList.toggle("polls-gone", gone);
    // Out before the page got it: a ghost already
    if (gone && at < g.caught) tile.el.classList.add("polls-still");
    const lit = at === undefined && done;
    if (lit && !tile.el.classList.contains("polls-lit")) {
      tile.el.classList.toggle("polls-sweep", lastKnockout(view) > g.caught);
    }
    tile.el.classList.toggle("polls-lit", lit);
  });
}

// What an elimination's count says `t` into its draw, "" without one
function leftAt(view: GiveawayCardView, t: number) {
  let text = "";
  for (const left of view.left) if (left.at <= t) text = left.text;
  return text;
}

// When each place of a draw settles: one after another, the last a beat
// before the draw ends
const settleAt = (k: number, places: number, drawMs: number) =>
  drawMs * (0.45 + (0.47 * (k + 1)) / places);

// The name a rolling place shows `t` into its roll: through the names,
// slowing down, to the one before its winner
function rollingName(
  names: string[],
  winner: string,
  t: number,
  k: number,
  drawMs: number,
) {
  const steps = Math.round(((18 + 4 * k) * drawMs) / DRAW_PACE_MS);
  const p = Math.min(t, 1);
  const at = Math.floor(steps * (1 - (1 - p) ** 3));
  const end = Math.max(names.indexOf(winner), 0);
  const n = names.length;
  return names[(((end - steps + at) % n) + n) % n];
}

function createCard(kind: PollsCardView["kind"]): Card {
  const el = node("section", `card polls-${kind}`);
  const head = node("div", "head", el);
  const title = node("div", "title", head);
  const time = node("div", "time", head);
  // Only polls have rows
  const list = node("ol", "rows", kind === "poll" ? el : undefined);
  const foot = node("div", "foot", el);
  // The words and the gift flow as one text, as a row's name does
  const helpLine = node("span", "help", foot);
  const help = node("span", "help-text", helpLine);
  const helpTurn = createTurn(helpLine);
  const total = node("span", "total", foot);
  const card: Card = {
    kind,
    el,
    head,
    title,
    time,
    list,
    rows: new Map(),
    foot,
    helpLine,
    help,
    helpTurn,
    total,
    ends: null,
    leaving: null,
  };
  if (kind === "giveaway") {
    const enter = node("div", "enter");
    const chip = node("span", "keyword", enter);
    const enterText = node("span", "enter-text", enter);
    const joinList = node("div", "joins");
    const tileList = node("ol", "tiles");
    const wheel = createWheel();
    const slots = node("ol", "slots");
    for (const part of [enter, joinList, tileList, wheel.el, slots]) {
      el.insertBefore(part, foot);
    }
    card.giveaway = {
      enter,
      chip,
      enterText,
      joinList,
      joins: new Map(),
      tileList,
      tiles: [],
      total,
      wheel,
      landed: false,
      list: slots,
      slots: [],
      view: null,
      drawId: null,
      start: 0,
      caught: 0,
      settled: new Set(),
    };
  }
  if (kind === "wheel") {
    const wheel = createWheel();
    const result = node("div", "result");
    const face = createFace(result);
    const words = node("span", "result-words", result);
    const resultText = node("span", "result-text", words);
    const by = node("span", "by", words);
    el.insertBefore(wheel.el, foot);
    el.insertBefore(result, foot);
    card.wheel = {
      wheel,
      result,
      face,
      resultText,
      by,
      view: null,
      landed: false,
    };
  }
  return card;
}

// Its timers, when it goes. One that comes back turns its wheel again.
function stopCard(card: Card) {
  for (const wheel of [card.giveaway?.wheel, card.wheel?.wheel]) {
    if (!wheel) continue;
    if (wheel.landing) clearTimeout(wheel.landing);
    wheel.landing = null;
    wheel.for = null;
  }
  if (card.giveaway) card.giveaway.view = null;
}

// The giveaway's wheel: its entrants as equal wedges, the winner it landed
// on in the accent
function drawEntrants(g: Giveaway, view: GiveawayCardView, target: number) {
  const n = view.shown.length;
  drawDisc(
    g.wheel,
    view.shown.map(({ name: text }, i) => {
      const lit = g.landed && i === target;
      // An odd count's last wedge would meet the first in its shade
      const shade =
        i % 2
          ? "--polls-fill"
          : i === n - 1 && i > 0
            ? "--polls-card"
            : "--polls-track";
      return {
        text,
        share: 1 / n,
        color: `var(${lit ? "--polls-accent" : shade})`,
        ink: `var(${lit ? "--polls-card" : "--polls-text"})`,
      };
    }),
  );
}

// The giveaway's draw as it is now: the wheel, and each place rolling or
// settled on its winner
function drawPlaces(g: Giveaway) {
  const view = g.view;
  if (!view) return;
  const shown = view.phase === "drawing" || view.phase === "drawn";
  const wheel = view.draw === "wheel";
  const roll = view.draw === "roll";
  const live = view.phase === "drawing";
  const t = performance.now() - g.start;
  g.wheel.el.hidden = !(shown && wheel);
  if (shown && wheel) drawEntrants(g, view, view.picks[0] ?? -1);
  const eliminating = live && view.draw === "eliminations";
  g.tileList.hidden = !eliminating;
  if (eliminating) drawTiles(g, view, t);
  setText(g.total, eliminating ? leftAt(view, t) : view.total);
  g.total.hidden = !g.total.textContent;
  // A wheel's and an elimination's winners show once it's drawn
  g.list.hidden = !shown || (!roll && live);
  const count = Math.max(view.winners.length, ...view.drawn.map((p) => p + 1));
  while (g.slots.length > count) g.slots.pop()!.el.remove();
  while (g.slots.length < count) g.slots.push(createSlot(g.list));
  g.list.classList.toggle("polls-one", count === 1);
  g.slots.forEach((slot, place) => {
    setText(slot.place, String(place + 1));
    slot.place.hidden = count === 1;
    const winner = view.winners[place];
    const k = view.drawn.indexOf(place);
    const settle = k < 0 ? -1 : settleAt(k, view.drawn.length, view.drawMs);
    if (live && roll && k >= 0 && (t < settle || !winner)) {
      const names = view.shown.map((entrant) => entrant.name);
      const name =
        names.length > 0
          ? rollingName(names, winner?.name ?? "", t / settle, k, view.drawMs)
          : "";
      setText(slot.name, name);
      drawFace(slot.face, "", "");
      slot.el.classList.remove("polls-lit", "polls-sweep");
      g.settled.delete(place);
      return;
    }
    setText(slot.name, winner?.name ?? "");
    drawFace(slot.face, winner?.name ?? "", winner?.picture ?? "");
    slot.el.classList.toggle("polls-lit", !!winner);
    if (winner && !g.settled.has(place)) {
      g.settled.add(place);
      // The one accent sweep, for a place that settles while it's watched
      if (roll && settle > g.caught) slot.el.classList.add("polls-sweep");
    }
  });
}

// Whether the viewer lets things move: without motion, a draw or spin shows
// its result at once
const moving = () =>
  typeof matchMedia !== "function" ||
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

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
      ...[...card.rows.values()].flatMap((row) => [row.chipTurn, row.turn]),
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

  // The head's title and time left, as a poll's
  const drawHead = (card: Card, title: string, remaining: number | null) => {
    setText(card.title, title);
    card.title.hidden = !title;
    card.time.hidden = remaining === null;
    card.head.hidden = !title && remaining === null;
    card.ends =
      remaining === null || still ? null : performance.now() + remaining;
    if (remaining !== null) drawTime(card, remaining);
  };

  // The foot's help line with its gifts' turn, and the total, as a poll's
  const drawFoot = (
    card: Card,
    help: string,
    gifts: string[],
    total: string,
  ) => {
    setText(card.help, help);
    drawTurn(card.helpTurn, gifts, turnAt);
    card.helpLine.hidden = !help && gifts.length === 0;
    setText(card.total, total);
    card.total.hidden = !total;
  };

  const drawPoll = (card: Card, view: PollCardView) => {
    card.el.dataset.id = view.id;
    drawHead(card, view.title, view.remaining);
    drawRows(card, view, turnAt);
    drawFoot(card, view.help, view.gifts, view.total);
    card.el.classList.toggle("polls-ended", view.ended);
    // Once it ended with a winner, or a tie, the other rows dim
    card.el.classList.toggle(
      "polls-decided",
      view.ended && view.rows.some((row) => row.lead),
    );
  };

  // Rolling names change, and entrants go out, on their own clock while a
  // draw plays
  let roller: ReturnType<typeof setInterval> | null = null;
  const rolling = () => {
    const g = cards.get("giveaway")?.giveaway;
    const view = g?.view;
    if (!view || view.phase !== "drawing") return false;
    if (view.draw === "eliminations") {
      return performance.now() - g.start < lastKnockout(view);
    }
    return (
      view.draw === "roll" && view.drawn.some((place) => !g.settled.has(place))
    );
  };
  const keepRolling = () => {
    const on = rolling();
    if (on && !roller) {
      roller = setInterval(() => {
        const g = cards.get("giveaway")?.giveaway;
        if (g) drawPlaces(g);
        keepRolling();
      }, ROLL_MS);
    }
    if (!on && roller) {
      clearInterval(roller);
      roller = null;
    }
  };

  const drawGiveaway = (card: Card, view: GiveawayCardView) => {
    const g = card.giveaway!;
    g.view = view;
    card.el.dataset.id = view.id;
    drawHead(card, view.title, view.remaining);
    // While open, the help sits beside what to type
    const open = view.phase === "open";
    g.enter.hidden = !open;
    setText(g.chip, view.chip);
    g.chip.hidden = !view.chip;
    setText(g.enterText, open ? view.help : "");
    g.enterText.hidden = !open || !view.help;
    g.joinList.hidden = view.joins.length === 0;
    drawJoins(g, view.joins);
    setText(card.help, open ? "" : view.help);
    card.helpLine.hidden = open || !view.help;
    if (!view.drawId) {
      g.drawId = null;
      g.settled.clear();
    } else if (view.drawId !== g.drawId) {
      // Once per draw: a page that opens mid-draw catches up, one that
      // opens after it shows the winners still
      g.drawId = view.drawId;
      const motion = view.phase === "drawing" && moving();
      g.start = motion ? performance.now() - view.elapsed : -Infinity;
      g.caught = view.phase === "drawing" ? view.elapsed : Infinity;
      for (const place of view.drawn) g.settled.delete(place);
      if (view.draw === "eliminations") createTiles(g, view);
      if (view.draw === "wheel") {
        g.landed = false;
        turnWheel(
          g.wheel,
          {
            id: view.drawId,
            at: Math.max(view.picks[0] ?? 0, 0),
            elapsed: view.elapsed,
            ms: view.drawMs * DRAW_LANDS,
          },
          view.shown.map(() => ({
            text: "",
            color: "",
            ink: "",
            share: 1 / view.shown.length,
          })),
          // About as fast however long the draw
          Math.min(
            Math.max(Math.round((DRAW_TURNS * view.drawMs) / DRAW_PACE_MS), 3),
            12,
          ),
          motion,
          () => {
            g.landed = true;
            drawPlaces(g);
          },
        );
      }
    }
    drawPlaces(g);
    card.el.classList.toggle("polls-ended", view.phase === "drawn");
  };

  const drawWheel = (card: Card, view: WheelCardView) => {
    const w = card.wheel!;
    w.view = view;
    card.el.dataset.id = view.id;
    drawHead(card, view.title, null);
    drawDisc(w.wheel, view.segments);
    const { spin } = view;
    if (!spin) w.landed = false;
    else if (spin.id !== w.wheel.for) {
      w.landed = false;
      turnWheel(
        w.wheel,
        { id: spin.id, at: spin.at, elapsed: spin.elapsed, ms: spin.spinMs },
        view.segments,
        SPIN_TURNS,
        moving(),
        () => {
          w.landed = true;
          drawResult(w);
        },
      );
    }
    drawResult(w);
    drawFoot(card, view.help, view.gifts, view.waiting);
  };

  // What the spin landed on and who spun it, once it stopped here, or main
  // says it did
  const drawResult = (w: WheelCard) => {
    const view = w.view;
    if (!view) return;
    const { spin } = view;
    const text =
      spin && (w.landed || view.result)
        ? view.result || (view.segments[spin.at]?.text ?? "")
        : "";
    w.result.hidden = !text;
    setText(w.resultText, text);
    setText(w.by, view.by);
    w.by.hidden = !view.by;
    drawFace(w.face, view.by, view.picture);
    w.face.el.hidden = !view.by && !view.picture;
  };

  const leave = (card: Card) => {
    if (card.leaving) return;
    stopCard(card);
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
      root.style.setProperty("--polls-border", look.border);
      root.style.setProperty("--polls-border-width", `${look.borderWidth}em`);
      root.style.setProperty("--polls-radius", String(look.radius));
      root.style.setProperty("--polls-bar", String(look.bar));
      root.classList.toggle("polls-compact", look.spacing === "compact");
      root.classList.toggle("polls-roomy", look.spacing === "roomy");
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
      if (cardView.kind === "poll") drawPoll(card, cardView);
      else if (cardView.kind === "giveaway") drawGiveaway(card, cardView);
      else drawWheel(card, cardView);
    }
    keepRolling();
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
    if (roller) clearInterval(roller);
    roller = null;
    for (const card of cards.values()) {
      if (card.leaving) clearTimeout(card.leaving);
      stopCard(card);
      card.el.remove();
    }
    cards.clear();
  };

  return { show, destroy };
}
