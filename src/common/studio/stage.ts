/*
 * Overlay Studio's one renderer: the served page (/studio/<id>/) and the
 * editor both draw a StudioView with it, in the markup overlay.css describes.
 *
 * Type imports only: main inlines this file into its page through esbuild
 * without bundling it. Nothing newer than Chromium 103, OBS 30's browser.
 */
import type { StudioMotion, StudioShape } from "../schemas/studio";
import type {
  StudioElementView,
  StudioLayerView,
  StudioReact,
  StudioTurnAnswer,
  StudioView,
} from "../types/studio";

export type StageOptions = {
  // The editor's: every embed is an empty, stable element (slot) that React
  // portals its own preview into. Off, an embed is an iframe at its src.
  slots?: boolean;
  // The editor's: elements and groups that wait for an event stay on
  // screen, marked with studio-waits. A react plays their entrance, their
  // seconds and their exit, and they come back as they wait.
  editing?: boolean;
  // The editor's: shows a camera element's camera in its video until the
  // returned function stops it, in place of playing its stream. The window
  // that edits captures the cameras itself.
  camera?: (video: HTMLVideoElement, src: string) => () => void;
  // The stream's: tells main whether it plays a pop-up's message, once the
  // pop-up is next in line, before main makes it
  answer?: (answer: StudioTurnAnswer) => void;
};

// The canvas's scale and its offset inside the root, in the root's px
export type StageFit = { scale: number; left: number; top: number };

export type Stage = {
  // Draws the view, updating each element's node in place; null clears it
  update(view: StudioView | null): void;
  // Plays an element's or a group's reaction to its trigger, with an
  // element's new text or picture
  react(r: StudioReact): void;
  // The LIVE ended: drops what waits its turn on stream
  clear(): void;
  // The node an embed's preview goes in, with slots
  slot(elementId: string): HTMLElement | null;
  // Where the canvas sits in the root now
  fit(): StageFit;
  // An element's picture's own size, null until it's read or for none
  picture(elementId: string): { width: number; height: number } | null;
  // The editor's: its videos, sounds and messages play their sound, which
  // it mutes until then
  sound(on: boolean): void;
  // The editor's: holds an element's video or sound still at those seconds
  // while a cut's handle moves, and a moment after the last, plays its part
  // again (a sound's once)
  hold(elementId: string, seconds: number): void;
  // The editor's: plays an element's video's part again from its start, as
  // one without loop stops at its end, or a sound's part once
  replay(elementId: string): void;
  // Removes everything it drew and frees its players
  destroy(): void;
};

// What a picture keeps of itself: fractions cut from each side
type Crop = { left: number; top: number; right: number; bottom: number };

const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * What moves: an element's body or a group's wrapper. Each keeps its own
 * motion, so a group comes in and leaves as one while its elements keep
 * theirs.
 */
type Mover = {
  // The element's or the group's
  id: string;
  node: HTMLDivElement;
  // How the last view said it moves, undefined before the first
  motion: StudioMotion | undefined;
  // The element it moves, none for a group's wrapper
  entry: Entry | undefined;
  // Ends its seconds on screen, then its exit
  timer: ReturnType<typeof setTimeout> | undefined;
  // Checks that the video keeping it past its seconds still plays
  hold: ReturnType<typeof setTimeout> | undefined;
  // It came in on an event and hasn't finished leaving
  shown: boolean;
  // Its exit plays, which only a react or a new When cuts short
  leaving: boolean;
};

/**
 * On stream, what one event sets off together (StudioTurn). It starts once
 * everything it brings in is free, and is over once all of it has left.
 */
type Turn = {
  id: string;
  test: boolean;
  started: boolean;
  // When it did, in ms, and the delay of its first react, which comes in then
  at: number;
  first: number;
  // What it brings in, each until it has left
  items: Set<string>;
  // The ones among them whose react came
  came: Set<string>;
  // The reacts that came before it started
  waiting: StudioReact[];
  // The sounds whose message main makes once it's next in line
  asks: Set<string>;
  timers: Set<ReturnType<typeof setTimeout>>;
};

// A layer's node, the whole canvas, and a group's wrapper in it, whose box's
// corner its elements are placed from (0, 0 for an element on its own)
type Layer = { node: HTMLDivElement; group?: Mover; x: number; y: number };

type Entry = {
  element: StudioElementView;
  // The id of the layer it's in
  layer: string;
  el: HTMLDivElement;
  body: HTMLDivElement;
  // Its body's motion
  mover: Mover;
  // Wakes its video at the end of the part it plays (watch)
  cue: ReturnType<typeof setTimeout> | undefined;
  // Its video, without loop, played its part and stays where it stopped
  done: boolean;
  // The source and cut its video last started from, so a change starts it
  // over
  cut: string | undefined;
  // The editor's: the seconds its video is held still at (hold), and the
  // timer that lets it go
  still: number | undefined;
  letGo: ReturnType<typeof setTimeout> | undefined;
  // A camera's player, for the stream it plays
  camera: { src: string; stop: () => void } | undefined;
  // The editor's: a sound plays only once asked, by a react or its group's
  // entrance ("loop": as its element says) or by replay or hold ("once"),
  // until its part ends or it leaves. Views come on every autosave.
  asked: "loop" | "once" | undefined;
  // A sound element's message playing, or being decoded, and the newest
  // that came meanwhile, which plays after it
  speech: Speech | undefined;
  // The react it shows: on stream, views don't replace its words or
  // picture while it or its group shows, as they carry the newest event,
  // which may still wait its turn
  shows: StudioReact | undefined;
};

type Speech = { stop: (() => void) | undefined; next: string | undefined };

// How long a held video stays still after a cut's handle last moved
const HOLD_MS = 600;

// How long a camera's stream waits to open again, as served pages reconnect
const CAMERA_RETRY_MS = 2000;
// How far behind its stream's end a camera may play before it skips ahead,
// and where it aims: the skip decodes from the last keyframe, up to 2 s of
// frames, so it lands further behind, which playing faster makes up
const CAMERA_BEHIND = 1;
const CAMERA_LEAD = 0.1;
// Behind by more than CAMERA_LATE, it plays faster until it's within
// CAMERA_CAUGHT_UP: frames that come in a burst, as a new capture's first
// ones do, would leave it late for good. A steady 30 fps stays under
// CAMERA_LATE: speeding up there drops frames.
const CAMERA_LATE = 0.15;
const CAMERA_CAUGHT_UP = 0.07;
const CAMERA_FAST = 1.5;
// What a camera keeps behind where it plays: MediaSource's quota fills in
// minutes at 4 Mbps
const CAMERA_KEEP = 30;
const CAMERA_TRIMMED = 10;

const ARCHIVO = '"Archivo Variable", sans-serif';
const MOTION = /^studio-(enter|exit|play|loop)-/;

// How long every exit plays: each studio-exit-* in overlay.css lasts this
export const EXIT_MS = 450;

// On stream, this many Likes (react's like) wait for an element or a group
// with no queue_length (0), which takes any number of the other events:
// likes come by the hundred
export const LIKE_QUEUE = 10;
// How long past its delay a turn waits for a react: one can fail to come, as
// when the LIVE ends
export const LATE_MS = 1000;
// The turns over or dropped it remembers, whose last reacts may still come,
// up to 20 s later (the delays of a group and its element): a flood of likes
// drops dozens a second
const PAST_TURNS = 5000;
// How often it tells main that a pop-up with a message still waits, so main
// forgets one whose page went
const WAITS_SECONDS = 60;

// A video that plays once keeps its element on screen past its seconds
// only while its clock moves, checked this often
export const STALL_MS = 2000;
// On stream, every video is drawn this often, and about once a second while
// it plays (keepDrawn)
export const KEEP_DRAWN_MS = 2000;

// How long after a picture or a video failed to load a view, which comes
// every few hundred ms, or an event tries it again
export const LOAD_RETRY_MS = 10_000;
// Tokio's own library files' paths, on stream and in the editor: only theirs
// can take a query (startOver)
const LIBRARY = /^(\/alerts\/media\/|tokio-media:)/;

// Splits a name into what shows as one character, a flag or emoji included
const characters = new Intl.Segmenter();

const div = (className: string) => {
  const el = document.createElement("div");
  el.className = className;
  return el;
};

// One CSSOM property, so a name can't add any other style
const fontFamily = (font: string) =>
  font.trim() ? `${JSON.stringify(font.trim())}, ${ARCHIVO}` : ARCHIVO;

const clearMotion = (node: HTMLElement) => {
  for (const name of Array.from(node.classList)) {
    if (MOTION.test(name)) node.classList.remove(name);
  }
};

// Plays the animation from its start, even mid-animation
const restart = (node: HTMLElement, className: string) => {
  clearMotion(node);
  void node.offsetWidth;
  node.classList.add(className);
};

type Box = { x: number; y: number; width: number; height: number };

/** The smallest unturned box around a turned one. */
export const extent = ({
  x,
  y,
  width,
  height,
  rotation,
}: Box & { rotation: number }): Box => {
  if (!rotation) return { x, y, width, height };
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = width * cos + height * sin;
  const h = width * sin + height * cos;
  return {
    x: x + (width - w) / 2,
    y: y + (height - h) / 2,
    width: w,
    height: h,
  };
};

/**
 * The smallest box around unturned ones, null for none: several selected
 * items' extents, which move, stick and line up as one.
 */
export const unionBox = (boxes: Box[]): Box | null => {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
};

// A group's box: the smallest box around its elements' extents, as they
// show, which is the editor's groupFrame unturned. Empty, at the canvas's
// corner, without any. Sounds show nothing on stream, so they're left out:
// one placed far off would move the center its zoom or spin turns around.
const groupBox = (elements: StudioElementView[]): Box =>
  unionBox(elements.filter((e) => e.kind !== "sound").map(extent)) ?? {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };

/**
 * The seconds of a media element's video, or a sound's, that play: cutPart's rule
 * (src/common/util/alerts.ts), copied since this file imports only types. A
 * part that doesn't fit plays the whole video, and a length not read yet, or
 * unknown, is endless.
 */
const partOf = (element: StudioElementView, duration: number) => {
  const length = Number.isFinite(duration) ? duration : Infinity;
  const cut =
    element.kind === "media" || element.kind === "sound"
      ? element
      : { start: 0, end: null };
  const start = Math.min(Math.max(0, cut.start), length);
  const stop = Math.min(cut.end ?? length, length);
  return stop > start ? { start, stop } : { start: 0, stop: length };
};

// A video or sound that plays its part once, and stops there
const once = (element: StudioElementView) =>
  (element.kind === "media" || element.kind === "sound") && !element.loop;

// A media element's video, or a sound element's audio. A camera's plays its
// stream (playCamera), with no part, loop or sound.
const clipOf = (entry: Entry) =>
  entry.element.kind === "media" || entry.element.kind === "sound"
    ? entry.body.querySelector<HTMLMediaElement>("video, audio")
    : null;

// The element as its react shows it: a text's words, a viewer's picture and
// name, the gift or emote the event sent
const sent = (
  element: StudioElementView,
  r: StudioReact,
): StudioElementView => {
  if (element.kind === "text" && r.text !== undefined) {
    return { ...element, text: r.text };
  }
  if (element.kind === "viewer") {
    return {
      ...element,
      src: r.picture ?? element.src,
      name: r.name ?? element.name,
    };
  }
  if (
    (element.kind === "gift" || element.kind === "emote") &&
    r.picture !== undefined
  ) {
    return { ...element, src: r.picture || null };
  }
  return element;
};

// Tone's GrainPlayer's settings, which the window's alerts speak with
const GRAIN = 0.1;
const OVERLAP = 0.05;

/**
 * Plays a decoded message at its speed and pitch apart, as the window's
 * alerts do with Tone's GrainPlayer (copied, as this file imports only
 * types; <audio> can't shift pitch on its own): a grain every GRAIN of the
 * message, each GRAIN / speed apart, read at pitch as its rate, fading in
 * and out over OVERLAP into the next. Calls ended once the last ends, and
 * returns what stops it.
 */
export function playGrains(
  context: BaseAudioContext,
  buffer: AudioBuffer,
  { speed, pitch, volume }: { speed: number; pitch: number; volume: number },
  ended: () => void,
): () => void {
  const output = context.createGain();
  output.gain.value = volume / 100;
  output.connect(context.destination);
  const start = context.currentTime;
  const step = GRAIN / speed;
  const sources: AudioBufferSourceNode[] = [];
  for (let i = 0; i * GRAIN < buffer.duration; i++) {
    const at = start + i * step;
    const fade = context.createGain();
    // The first starts at full volume, as Tone's does
    fade.gain.setValueAtTime(i ? 0 : 1, at);
    fade.gain.linearRampToValueAtTime(1, at + OVERLAP);
    fade.gain.setValueAtTime(1, at + step);
    fade.gain.linearRampToValueAtTime(0, at + step + OVERLAP);
    fade.connect(output);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    source.connect(fade);
    source.start(at, i * GRAIN);
    source.stop(at + step + OVERLAP);
    sources.push(source);
  }
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    output.disconnect();
    for (const source of sources) {
      source.onended = null;
      source.stop();
    }
  };
  const last = sources[sources.length - 1];
  if (!last) {
    stop();
    ended();
  } else {
    last.onended = () => {
      stop();
      ended();
    };
  }
  return stop;
}

// The shapes a body's own paint can't draw, as SVG
export type Figure = Exclude<StudioShape, "rectangle" | "ellipse">;

type Point = [number, number];

const hundredths = (n: number) => Math.round(n * 100) / 100;

const polygonPath = (corners: Point[]) =>
  `M${corners.map(([x, y]) => `${hundredths(x)} ${hundredths(y)}`).join("L")}Z`;

// Corners around a middle, the first pointing up, each at its distance
const around = (count: number, distance: (i: number) => number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return [Math.cos(angle) * distance(i), Math.sin(angle) * distance(i)];
  });

// The corners stretched so their bounds fill the box
const fitted = (corners: Point[], width: number, height: number): Point[] => {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const across = Math.max(...xs) - left;
  const down = Math.max(...ys) - top;
  return corners.map(([x, y]) => [
    ((x - left) / across) * width,
    ((y - top) / down) * height,
  ]);
};

// A star's inner corners, a share of the outer ones' distance, as Figma's
const STAR_RATIO = 0.382;

/**
 * A shape's outline in px of its box, filling it: a polygon's or a star's
 * corners touching its sides, an arrow pointing right, a heart, a speech
 * bubble with its tail at the bottom left. The editor's thumbnails draw it
 * too.
 */
export function shapePath(
  shape: Figure,
  width: number,
  height: number,
  { sides, points, radius }: { sides: number; points: number; radius: number },
): string {
  const w = width;
  const h = height;
  const at = (x: number, y: number) => `${hundredths(x)} ${hundredths(y)}`;
  switch (shape) {
    case "polygon":
      return polygonPath(
        fitted(
          around(sides, () => 1),
          w,
          h,
        ),
      );
    case "star":
      return polygonPath(
        fitted(
          around(points * 2, (i) => (i % 2 ? STAR_RATIO : 1)),
          w,
          h,
        ),
      );
    case "arrow": {
      // Its head as long as the box is tall, at most half its width
      const head = w - Math.min(h, w / 2);
      return polygonPath([
        [0, h / 4],
        [head, h / 4],
        [head, 0],
        [w, h / 2],
        [head, h],
        [head, (h * 3) / 4],
        [0, (h * 3) / 4],
      ]);
    }
    case "heart": {
      const p = (x: number, y: number) => at(x * w, y * h);
      return (
        `M${p(0.5, 1)}` +
        `C${p(0.2, 0.78)} ${p(0, 0.58)} ${p(0, 0.31)}` +
        `C${p(0, 0.12)} ${p(0.13, 0)} ${p(0.28, 0)}` +
        `C${p(0.39, 0)} ${p(0.47, 0.07)} ${p(0.5, 0.17)}` +
        `C${p(0.53, 0.07)} ${p(0.61, 0)} ${p(0.72, 0)}` +
        `C${p(0.87, 0)} ${p(1, 0.12)} ${p(1, 0.31)}` +
        `C${p(1, 0.58)} ${p(0.8, 0.78)} ${p(0.5, 1)}Z`
      );
    }
    // The bubble
    default: {
      // Its body over the tail, which drops from its bottom edge
      const tail = Math.min(h, w) * 0.25;
      const body = h - tail;
      const r = Math.max(0, Math.min(radius, w / 2, body / 2));
      const from = Math.max(r, w * 0.15);
      const across = Math.max(0, Math.min(tail, w - r - from));
      const arc = (x: number, y: number) => `A${at(r, r)} 0 0 1 ${at(x, y)}`;
      return (
        `M${at(r, 0)}H${hundredths(w - r)}${arc(w, r)}` +
        `V${hundredths(body - r)}${arc(w - r, body)}` +
        `H${hundredths(from + across)}L${at(from, h)}L${at(from, body)}` +
        `H${hundredths(r)}${arc(0, body - r)}V${hundredths(r)}${arc(r, 0)}Z`
      );
    }
  }
}

// Rounded, so a turned offset reads cleanly
const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/**
 * An element's blur and shadow, one filter on its node: on its body the blur
 * entrance's filter and wipe's clip-path would replace or cut them, and on a
 * clipped shape or picture its own clip-path would cut the shadow off. A
 * filter works before the node's transform, so the offset is turned back by
 * the rotation and mirrored by the flips to fall the same way on screen.
 * Blur comes first, so the shadow is the blurred element's.
 */
const effects = (element: StudioElementView) => {
  const parts = element.blur ? [`blur(${element.blur}px)`] : [];
  const { shadow } = element;
  if (shadow) {
    const turn = (-element.rotation * Math.PI) / 180;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const x = (shadow.x * cos - shadow.y * sin) * (element.flip_x ? -1 : 1);
    const y = (shadow.x * sin + shadow.y * cos) * (element.flip_y ? -1 : 1);
    parts.push(
      `drop-shadow(${px(x)} ${px(y)} ${shadow.blur}px var(--studio-shadow))`,
    );
  }
  return parts.join(" ");
};

const SVG = "http://www.w3.org/2000/svg";

// A shape the body's paint can't draw: one path, in px of its box
const newFigure = () => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "studio-figure");
  svg.append(document.createElementNS(SVG, "path"));
  return svg;
};

type BarView = Extract<StudioElementView, { kind: "bar" }>;

/**
 * A goal bar: its body is the track, and its one child the fill, from the
 * left or the bottom. The fill's length eases in the stylesheet; a new fill
 * draws at once, with no style to ease from, so a reload doesn't replay it
 * from empty. Its gradient is sized to the whole track, so the second color
 * shows as it fills.
 */
const fillBar = (el: HTMLElement, body: HTMLElement, bar: BarView) => {
  const fill = only(body, HTMLDivElement, () => div("studio-bar-fill"));
  const length = `${hundredths(bar.fill * 100)}%`;
  fill.style.width = bar.vertical ? "100%" : length;
  fill.style.height = bar.vertical ? length : "100%";
  fill.style.backgroundSize = `${bar.width}px ${bar.height}px`;
  el.classList.toggle("studio-gradient", !!bar.gradient);
  setVariables(el, {
    "--studio-color": bar.color,
    "--studio-track": bar.track,
    "--studio-radius": `${hundredths((bar.rounding / 100) * Math.min(bar.width, bar.height))}px`,
    "--studio-color-2": bar.gradient?.color,
    "--studio-angle": bar.gradient && `${bar.gradient.angle}deg`,
  });
};

// Chromium keeps a detached player that still has a source alive
const unload = (video: HTMLMediaElement) => {
  video.pause();
  video.removeAttribute("src");
  video.load();
};

// When each picture or video that failed to load did
const failedAt = new WeakMap<Element, number>();
// What each was given to load, without what startOver adds to it
const given = new WeakMap<Element, string>();
// The size each cropped or rounded one had, while it loads the same file again
const sizes = new WeakMap<Element, { width: number; height: number }>();

const picture = (className: string) => {
  const img = document.createElement("img");
  img.className = className;
  img.alt = "";
  img.draggable = false;
  img.addEventListener("error", () => {
    failedAt.set(img, Date.now());
    img.classList.add("studio-failed");
  });
  img.addEventListener("load", () =>
    img.classList.remove("studio-failed", "studio-loading"),
  );
  return img;
};

// Gives a picture, a video or a sound its src, unless it has it: that one
// it tries again a while after it failed. False when it does nothing.
const load = (media: HTMLImageElement | HTMLMediaElement, src: string) => {
  const failed = failedAt.get(media) ?? Infinity;
  const retries = Date.now() - failed >= LOAD_RETRY_MS;
  if (given.get(media) === src && !retries) return false;
  failedAt.delete(media);
  sizes.delete(media);
  given.set(media, src);
  media.src = src;
  return true;
};

const setPicture = (img: HTMLImageElement, src: string | null) => {
  if (!src) {
    given.delete(img);
    img.removeAttribute("src");
    img.classList.add("studio-failed");
  } else if (load(img, src)) {
    // Chromium shows the last picture, the gift sent before, until then
    img.classList.add("studio-loading");
    img.classList.remove("studio-failed");
  }
};

const setVideo = (video: HTMLMediaElement, src: string | null) => {
  if (src) {
    load(video, src);
  } else if (video.hasAttribute("src")) {
    given.delete(video);
    unload(video);
  }
};

// The files whose animation ends, by their src
const endings = new Map<string, Promise<boolean>>();

/**
 * Whether a file's animation ends, as a GIF made to play once does. Its bytes
 * say it, a GIF's, a WebP's or a PNG's: the browser tells no page.
 */
const animationEnds = (src: string) => {
  const read = async () => {
    const data = new Uint8Array(await (await fetch(src)).arrayBuffer());
    const text = new TextDecoder("latin1").decode(data);
    // How many times it plays, 0 for ever, that many bytes after its mark
    const times = (mark: string, ...bytes: number[]) => {
      const at = text.indexOf(mark);
      return at === -1 ? undefined : bytes.some((byte) => data[at + byte]);
    };
    if (text.startsWith("GIF")) return times("NETSCAPE2.0", 13, 14) ?? true;
    return times("ANIM", 12, 13) ?? times("acTL", 8, 9, 10, 11) ?? false;
  };
  let ends = endings.get(src);
  if (!ends) {
    ends = read().catch(() => false);
    endings.set(src, ends);
  }
  return ends;
};

/**
 * Plays it, and again when Chromium cut that short to save power, as it does
 * once to a video with no sound that starts on a hidden page (keepDrawn): it
 * would stay on its first frame. Undefined where play returns nothing.
 */
const startPlaying = (media: HTMLMediaElement) =>
  (media.play() as Promise<void> | undefined)?.catch((error: unknown) => {
    const cut =
      error instanceof DOMException && /background media/.test(error.message);
    if (!cut) throw error;
    return media.play();
  });

/**
 * Plays a camera's stream in the video until the returned function stops
 * it: fragmented MP4 main muxes, over a WebSocket (OBS's sources share 6
 * HTTP connections per host, and a stream would hold one for good), appended
 * to a MediaSource as it comes, kept at its live edge (faster while behind,
 * skipping ahead when far behind) and trimmed behind it. WebCodecs needs a
 * secure context, which a browser source at tokio-app.local or a LAN address
 * isn't; MediaSource doesn't. It opens again 2 s after the stream ends or
 * fails, and gives up quietly on a refused stream, or a browser that can't
 * play it.
 */
function playCamera(video: HTMLVideoElement, src: string): () => void {
  let socket: WebSocket | undefined;
  let url: string | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const teardown = () => {
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    socket = undefined;
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    unload(video);
  };

  const open = () => {
    if (typeof MediaSource !== "function") return;
    const address = new URL(src, location.href);
    address.protocol = address.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(address.href);
    ws.binaryType = "arraybuffer";
    socket = ws;
    // Ended or failed, unless it was stopped
    const again = () => {
      if (socket !== ws) return;
      teardown();
      retry = setTimeout(open, CAMERA_RETRY_MS);
    };
    // What came before the source opened waits here too
    const queue: ArrayBuffer[] = [];
    let buffer: SourceBuffer | undefined;
    // One append at a time, each after its live edge and trim
    const next = () => {
      if (socket !== ws || !buffer || buffer.updating) return;
      try {
        const { buffered } = buffer;
        if (buffered.length) {
          const start = buffered.start(0);
          const end = buffered.end(buffered.length - 1);
          const behind = end - video.currentTime;
          // Not while a skip still decodes, which a slow PC could keep
          // starting over
          if (!video.seeking && behind > CAMERA_BEHIND) {
            // Its first frame too: its stream starts at main's timestamps
            video.currentTime = Math.max(start, end - CAMERA_LEAD);
          } else if (!video.seeking && behind > CAMERA_LATE) {
            video.playbackRate = CAMERA_FAST;
          } else if (behind < CAMERA_CAUGHT_UP) {
            video.playbackRate = 1;
          }
          // From where it keeps: its stream starts at main's timestamps
          if (video.currentTime - start > CAMERA_KEEP) {
            buffer.remove(0, video.currentTime - CAMERA_TRIMMED);
            return;
          }
        }
        const chunk = queue.shift();
        if (chunk) buffer.appendBuffer(chunk);
      } catch {
        // A decode error ended the source
        again();
      }
    };
    // A wrong key: a new view brings the new one
    ws.onclose = (event) => {
      if (event.code !== 1008) again();
    };
    ws.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      const { data } = event;
      if (socket !== ws) return;
      if (typeof data !== "string") {
        queue.push(data);
        next();
        return;
      }
      // The first message is the stream's type
      if (url) return;
      if (!MediaSource.isTypeSupported(data)) {
        ws.onclose = null;
        ws.close();
        return;
      }
      const source = new MediaSource();
      url = URL.createObjectURL(source);
      video.src = url;
      startPlaying(video)?.catch(() => {});
      source.addEventListener(
        "sourceopen",
        () => {
          if (socket !== ws) return;
          try {
            buffer = source.addSourceBuffer(data);
            buffer.mode = "sequence";
          } catch {
            again();
            return;
          }
          buffer.addEventListener("updateend", next);
          next();
        },
        { once: true },
      );
    };
  };

  open();

  return () => {
    clearTimeout(retry);
    teardown();
  };
}

// The stage mutes, loops and plays it (makeClip, fill, playback)
const newVideo = () => {
  const video = document.createElement("video");
  video.className = "studio-fill";
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  return video;
};

// A sound element's: without controls it shows nothing
const newAudio = () => document.createElement("audio");

const newPicture = () => picture("studio-fill");

// A text's words in a span sized to its lines, so a gradient spans them
const newText = () => {
  const text = div("studio-text");
  const words = document.createElement("span");
  words.className = "studio-words";
  text.append(words);
  return text;
};

// Sets each variable, or clears it where it's left out
const setVariables = (
  node: HTMLElement,
  variables: Record<string, string | null | undefined>,
) => {
  for (const [name, value] of Object.entries(variables)) {
    if (value) node.style.setProperty(name, value);
    else node.style.removeProperty(name);
  }
};

// A web page's frame, here and in the editor: scripts in its own origin, but
// no top navigation, popups, forms, downloads or dialogs
export const WEB_FRAME_SANDBOX = "allow-scripts allow-same-origin";
export const WEB_FRAME_ALLOW = "autoplay; encrypted-media";

// Transparent, with no border or scrollbars, filling its box. A web page's
// is sandboxed before it gets a src, so it never loads without
const newFrame = (web: boolean) => {
  const frame = document.createElement("iframe");
  frame.className = "studio-embed";
  frame.setAttribute("scrolling", "no");
  if (web) {
    frame.setAttribute("sandbox", WEB_FRAME_SANDBOX);
    frame.setAttribute("allow", WEB_FRAME_ALLOW);
  }
  return frame;
};

// The body's one child of that type, made in place of whatever was there
function only<T extends Element>(
  body: HTMLElement,
  type: { new (): T; prototype: T },
  make: () => T,
): T {
  const child = body.firstElementChild;
  if (child instanceof type) return child;
  if (child instanceof HTMLMediaElement) unload(child);
  child?.remove();
  return body.appendChild(make());
}

const setViewer = (avatar: HTMLElement, src: string, name: string) => {
  const img = avatar.querySelector("img")!;
  const initial = avatar.querySelector<HTMLElement>(".studio-initial")!;
  const [first] = characters.segment(name.trim());
  initial.textContent = first ? first.segment.toUpperCase() : "";
  // Nobody yet: one that moves on an event would be an empty circle
  avatar.classList.toggle("studio-nobody", !src && !first);
  if (!src) {
    given.delete(img);
    img.removeAttribute("src");
    avatar.classList.remove("studio-has-picture");
  } else if (load(img, src)) {
    // The new viewer's initial shows until their picture loads, not an
    // empty circle
    avatar.classList.remove("studio-has-picture");
  }
};

const newAvatar = () => {
  const avatar = div("studio-avatar");
  const img = picture("");
  img.addEventListener("load", () =>
    avatar.classList.add("studio-has-picture"),
  );
  img.addEventListener("error", () =>
    avatar.classList.remove("studio-has-picture"),
  );
  avatar.append(img, div("studio-initial"));
  return avatar;
};

type ListView = Extract<StudioElementView, { kind: "list" }>;

const span = (className: string) => {
  const el = document.createElement("span");
  el.className = className;
  return el;
};

// A row's picture or initial, name, message, and its value on the right
const newRow = () => {
  const row = div("studio-row");
  const words = div("studio-row-text");
  words.append(span("studio-name"), span("studio-message"));
  const value = div("studio-value");
  value.append(picture("studio-icon"), span("studio-number"));
  row.append(newAvatar(), words, value);
  return row;
};

// Whose row a node shows, so a row that moves keeps its node and picture
const rowViewers = new WeakMap<Element, string>();

const setText = (node: Element, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

/**
 * A list's rows, top to bottom. A viewer's row keeps its node as it moves,
 * so their picture doesn't load again when a new row comes in on top.
 */
const fillList = (body: HTMLElement, list: ListView) => {
  const rows = only(body, HTMLDivElement, () => div("studio-rows"));
  rows.classList.toggle("studio-chat", list.source === "chat");
  rows.classList.toggle("studio-no-pictures", !list.pictures);
  rows.style.fontFamily = fontFamily(list.font);
  rows.style.fontSize = `${list.size}px`;
  rows.style.gap = `${list.gap}px`;
  setVariables(rows, {
    "--studio-color": list.color,
    "--studio-value-color": list.value_color,
  });

  const old = Array.from(rows.children);
  const free = new Map<string, Element[]>();
  for (const node of old) {
    const viewer = rowViewers.get(node) ?? "";
    free.set(viewer, [...(free.get(viewer) ?? []), node]);
  }
  const nodes = list.rows.map((row) => {
    const viewer = JSON.stringify([row.name, row.picture]);
    const node = free.get(viewer)?.shift() ?? newRow();
    rowViewers.set(node, viewer);
    // Off, the pictures don't load at all
    setViewer(
      node.querySelector<HTMLElement>(".studio-avatar")!,
      list.pictures ? row.picture : "",
      row.name,
    );
    setText(node.querySelector(".studio-name")!, row.name);
    setText(node.querySelector(".studio-message")!, row.text);
    const icon = node.querySelector<HTMLImageElement>(".studio-icon")!;
    icon.hidden = !row.icon;
    if (row.icon) setPicture(icon, row.icon);
    setText(node.querySelector(".studio-number")!, row.value);
    return node;
  });
  for (const node of old) if (!nodes.includes(node)) node.remove();
  // In order, moving only what's out of place
  nodes.forEach((node, i) => {
    const at = rows.children.item(i);
    if (at !== node) rows.insertBefore(node, at);
  });
};

// A picture's own size, 0 by 0 until it's read
const ownSize = (media: HTMLImageElement | HTMLVideoElement) =>
  media instanceof HTMLVideoElement
    ? { width: media.videoWidth, height: media.videoHeight }
    : { width: media.naturalWidth, height: media.naturalHeight };

// Hidden until its own size is read, so it never shows uncut; false then
const sized = (media: HTMLImageElement | HTMLVideoElement) => {
  const own = ownSize(media);
  if (own.width && own.height) sizes.set(media, own);
  const size = sizes.get(media);
  if (!size) media.style.visibility = "hidden";
  return size ?? null;
};

// An embed has no size of its own: all of it is the box it would have
// uncropped
export const embedSize = (
  box: { width: number; height: number },
  crop: Crop | null,
) => {
  const { left, top, right, bottom } = crop ?? NO_CROP;
  return {
    width: box.width / (1 - left - right),
    height: box.height / (1 - top - bottom),
  };
};

// How much an embed's page is scaled to fill all of it, its page at least
// its viewport both ways: 1 without one, the page as big as all of it
export const embedZoom = (
  whole: { width: number; height: number },
  viewport: { width: number; height: number } | null,
) =>
  viewport
    ? Math.min(whole.width / viewport.width, whole.height / viewport.height)
    : 1;

/**
 * A cropped or rounded media, gift or emote picture, or embed: the part it
 * keeps fits its box as contain fits a whole one, all of it placed around
 * that part and clipped to it, its corners rounded by a share of what shows.
 * A plain one keeps the stylesheet's contain. An embed passes its own size
 * (embedSize), since there's none to read, and its zoom (embedZoom): it's
 * laid out in its page's px, which a transform scales to that size.
 */
const layoutPicture = (
  media: HTMLElement,
  box: { width: number; height: number },
  crop: Crop | null,
  rounding: number,
  size?: { width: number; height: number },
  zoom = 1,
) => {
  const cut = crop !== null || rounding > 0 || zoom !== 1;
  media.classList.toggle("studio-cut", cut);
  if (!cut) {
    media.removeAttribute("style");
    return;
  }
  const own =
    size ??
    (media instanceof HTMLImageElement || media instanceof HTMLVideoElement
      ? sized(media)
      : null);
  if (!own) return;
  const { left, top, right, bottom } = crop ?? NO_CROP;
  const kept = {
    width: (1 - left - right) * own.width,
    height: (1 - top - bottom) * own.height,
  };
  const scale = Math.min(box.width / kept.width, box.height / kept.height);
  const width = own.width * scale;
  const height = own.height * scale;
  // The part it keeps, centered in the box
  const x = (box.width - kept.width * scale) / 2;
  const y = (box.height - kept.height * scale) / 2;
  const round = (rounding / 100) * Math.min(kept.width, kept.height) * scale;
  // Its own px, before its transform
  const inPage = (px: number) => `${px / zoom}px`;
  media.style.visibility = "";
  media.style.left = `${x - left * width}px`;
  media.style.top = `${y - top * height}px`;
  media.style.width = inPage(width);
  media.style.height = inPage(height);
  media.style.transform = zoom === 1 ? "" : `scale(${zoom})`;
  media.style.clipPath = `inset(${inPage(top * height)} ${inPage(right * width)} ${inPage(bottom * height)} ${inPage(left * width)} round ${inPage(round)})`;
};

/**
 * A viewer's cropped picture: the part it keeps covers the circle as cover
 * fits a whole one, which the circle clips. An uncropped one keeps the
 * stylesheet's cover.
 */
const layoutAvatar = (
  img: HTMLImageElement,
  side: number,
  crop: Crop | null,
) => {
  img.classList.toggle("studio-cut", crop !== null);
  if (!crop) {
    img.removeAttribute("style");
    return;
  }
  const own = sized(img);
  if (!own) return;
  const kept = {
    width: (1 - crop.left - crop.right) * own.width,
    height: (1 - crop.top - crop.bottom) * own.height,
  };
  const scale = Math.max(side / kept.width, side / kept.height);
  const width = own.width * scale;
  const height = own.height * scale;
  img.style.visibility = "";
  img.style.left = `${(side - kept.width * scale) / 2 - crop.left * width}px`;
  img.style.top = `${(side - kept.height * scale) / 2 - crop.top * height}px`;
  img.style.width = `${width}px`;
  img.style.height = `${height}px`;
};

/**
 * Draws studio overlays into root, its canvas scaled to fit and centered. It
 * keeps one node per layer and per element id, and never moves, re-inserts
 * or re-creates one, nor resets an iframe's src, unless that element's kind
 * or source changed, or it went to another layer: Chromium reloads a moved
 * iframe, and the view comes again on every autosave and every few hundred
 * ms of live numbers.
 */
export function createStage(
  root: HTMLElement,
  {
    slots = false,
    editing = false,
    camera: showCamera = playCamera,
    answer,
  }: StageOptions = {},
): Stage {
  const canvas = div("studio-canvas");
  // Each layer's, by layer id
  const layers = new Map<string, Layer>();
  // Each element's, by element id
  const entries = new Map<string, Entry>();
  // On stream, the turns that show or wait, in the order their events came
  let turns: Turn[] = [];
  // The last ones over, null for one dropped before it started
  const past = new Map<string, Turn | null>();
  // Numbers the reacts that take a turn of their own
  let alone = 0;
  let size = { width: 0, height: 0 };

  root.classList.add("studio-stage");
  root.append(canvas);

  const fit = (): StageFit => {
    const { clientWidth: w, clientHeight: h } = root;
    const { width, height } = size;
    const scale = width && height ? Math.min(w / width, h / height) : 0;
    return {
      scale,
      left: (w - width * scale) / 2,
      top: (h - height * scale) / 2,
    };
  };

  const refit = () => {
    const { scale, left, top } = fit();
    canvas.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
  };

  const observer =
    typeof ResizeObserver === "function" ? new ResizeObserver(refit) : null;
  if (observer) observer.observe(root);
  else window.addEventListener("resize", refit);

  // Its own body, or the group it's in, waits or has left
  const hidden = (entry: Entry) =>
    entry.body.closest(".studio-hidden") !== null;

  // Draws its element again once its picture's own size is read, so a
  // cropped or rounded one is laid out: a gift a viewer sends, a new file
  const relayout = (event: Event) => {
    const media = event.currentTarget;
    if (!(media instanceof HTMLElement)) return;
    const id = media.closest<HTMLElement>("[data-element]")?.dataset.element;
    const entry = id === undefined ? undefined : entries.get(id);
    if (entry) fill(entry);
  };
  const makePicture = () => {
    const img = newPicture();
    img.addEventListener("load", relayout);
    return img;
  };
  // Muted, so it plays on its own, and laid out again once its size is read
  // or changes. Not a clip: playback and the editor's sound leave it be.
  const makeCamera = () => {
    const video = newVideo();
    video.muted = true;
    video.addEventListener("loadedmetadata", relayout);
    video.addEventListener("resize", relayout);
    video.addEventListener("timeupdate", () => keepDrawn(video));
    return video;
  };
  const makeAvatar = () => {
    const avatar = newAvatar();
    avatar.querySelector("img")!.addEventListener("load", relayout);
    return avatar;
  };

  // The editor's canvas is silent until its sound is turned on
  let silent = editing;
  // A browser tab refuses sound before a click (OBS doesn't): its videos
  // play muted until then
  let quiet = false;
  // What plays messages, made with the first
  let context: AudioContext | undefined;

  // A streaming app can stream a page the browser counts as hidden (TikTok
  // LIVE Studio behind a full-screen game). Chromium then turns off the
  // picture of a video with sound 10 s after the page hides or the video
  // seeks, for good on that player, while its sound and clock go on, and
  // pauses a muted one, unless the page drew the video in the last 5 s. So on
  // stream each video is drawn into a canvas no one sees: on its timeupdate
  // while it plays, which timers can't be throttled out of, and every
  // KEEP_DRAWN_MS while it waits.
  let keeper: CanvasRenderingContext2D | null | undefined;
  const drawnAt = new WeakMap<HTMLVideoElement, number>();
  const keepDrawn = (video: HTMLVideoElement) => {
    const now = Date.now();
    if (
      editing ||
      typeof CanvasRenderingContext2D === "undefined" ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      now - (drawnAt.get(video) ?? 0) < 1000
    ) {
      return;
    }
    drawnAt.set(video, now);
    keeper ??= document.createElement("canvas").getContext("2d");
    keeper?.drawImage(video, 0, 0, 1, 1);
  };
  const keeping = editing
    ? undefined
    : setInterval(() => {
        root.querySelectorAll("video").forEach(keepDrawn);
      }, KEEP_DRAWN_MS);

  // Whether its part plays again at its end: in the editor, a sound asked
  // once (replay, hold) plays it once
  const loops = (entry: Entry) =>
    !once(entry.element) && !(editing && entry.asked === "once");

  // Refused sound, it plays muted, and so do the videos after it
  const play = (video: HTMLMediaElement) => {
    startPlaying(video)?.catch((error: unknown) => {
      if (
        video.muted ||
        !(error instanceof DOMException) ||
        error.name !== "NotAllowedError"
      ) {
        return;
      }
      quiet = true;
      video.muted = true;
      play(video);
    });
  };

  // To its part's start, unless it's there: a seek takes a moment, and shows
  // the frame it leaves until it's done
  const toStart = (entry: Entry, video: HTMLMediaElement) => {
    const { start } = partOf(entry.element, video.duration);
    if (Math.abs(video.currentTime - start) > 0.05) video.currentTime = start;
  };

  // Videos play only while their element shows, from their part's start
  // when they start over, and one that played its part once stays there
  const playback = (entry: Entry, fromStart = false) => {
    const video = clipOf(entry);
    if (!video) return;
    // Before it seeks, while it still has a frame to draw (keepDrawn)
    if (video instanceof HTMLVideoElement) keepDrawn(video);
    if (hidden(entry)) {
      // A sound that plays once finishes after its group leaves (the
      // user's call); a loop stops with it
      if (entry.element.kind === "sound" && once(entry.element)) {
        if (!video.paused) return;
      }
      video.pause();
      // Its next turn would open on the frame it left at, until it seeks
      if (!editing) toStart(entry, video);
      return;
    }
    // The editor's sounds play only when asked: views come on every save
    if (editing && entry.element.kind === "sound" && !entry.asked) {
      video.pause();
      return;
    }
    // Held still while a cut's handle moves (hold)
    if (entry.still !== undefined) return;
    if (fromStart) {
      entry.done = false;
      toStart(entry, video);
    }
    // An ended one would start again at 0, not at its part: `ended` does it
    if (
      video.paused &&
      !video.ended &&
      !entry.done &&
      video.hasAttribute("src")
    ) {
      play(video);
    }
  };

  // A part that stops before the video's own end is timed by the video's
  // clock, as the alert overlay times its cut: the clock can lag behind a
  // timer, so it waits again for the rest. The video's own end is `ended`'s.
  const watch = (entry: Entry, video: HTMLMediaElement) => {
    clearTimeout(entry.cue);
    entry.cue = undefined;
    const rate = video.playbackRate;
    const { stop } = partOf(entry.element, video.duration);
    if (video.paused || !(rate > 0) || !(stop < video.duration)) return;
    const left = (stop - video.currentTime) / rate;
    if (left <= 0.02) atEnd(entry, video);
    else entry.cue = setTimeout(() => watch(entry, video), left * 1000);
  };

  // Its part played: it plays again from its start with loop, else it
  // stops there, and an element that showed on an event leaves
  const atEnd = (entry: Entry, video: HTMLMediaElement) => {
    if (loops(entry)) {
      video.currentTime = partOf(entry.element, video.duration).start;
      playback(entry);
      watch(entry, video);
      return;
    }
    entry.done = true;
    entry.asked = undefined;
    video.pause();
    if (entry.mover.shown) leave(entry.mover);
  };

  const makeClip = <T extends HTMLMediaElement>(
    entry: Entry,
    make: () => T,
  ) => {
    const video = make();
    video.muted = silent || quiet;
    // Made again (an image, then Undo), it starts its part over
    entry.done = false;
    entry.cut = undefined;
    video.addEventListener("loadedmetadata", () => {
      // A start past its length plays the whole video, as cutPart does
      const { start, stop } = partOf(entry.element, video.duration);
      const outside = video.currentTime < start || video.currentTime >= stop;
      if (entry.still === undefined && outside) {
        entry.done = false;
        video.currentTime = start;
      }
      // Laid out once its size is read, if it's cropped or rounded
      fill(entry);
      playback(entry);
    });
    video.addEventListener("error", () => failedAt.set(video, Date.now()));
    video.addEventListener("playing", () => watch(entry, video));
    if (video instanceof HTMLVideoElement) {
      video.addEventListener("timeupdate", () => keepDrawn(video));
    }
    // Chromium can send it after a react already sought back
    video.addEventListener("ended", () => {
      if (video.ended) atEnd(entry, video);
    });
    return video;
  };

  // A video's or a sound's source, volume, loop and part: a changed source,
  // part or loop starts it over
  const setClip = (
    entry: Entry,
    clip: HTMLMediaElement,
    element: Extract<StudioElementView, { kind: "media" | "sound" }>,
  ) => {
    setVideo(clip, element.src);
    clip.volume = element.volume / 100;
    // The browser's own loop goes back to 0: an uncut start's, as seamless
    // as before
    clip.loop = loops(entry) && element.start === 0;
    const cut = `${element.src} ${element.start} ${element.end} ${element.loop}`;
    if (entry.cut !== cut) {
      // Before it loads, Chromium keeps it as where it starts. Held, it
      // stays on the frame a cut's handle moved to.
      entry.cut = cut;
      entry.done = false;
      clip.currentTime = entry.still ?? partOf(element, clip.duration).start;
      watch(entry, clip);
    }
  };

  // Puts the element's content in its body, made on first use
  const fill = (entry: Entry) => {
    const { element, el, body } = entry;
    // From its group's box, if it's in one
    const origin = layers.get(entry.layer);
    el.style.left = `${element.x - (origin?.x ?? 0)}px`;
    el.style.top = `${element.y - (origin?.y ?? 0)}px`;
    el.style.width = `${element.width}px`;
    el.style.height = `${element.height}px`;
    el.style.zIndex = String(element.z);
    el.style.opacity = String(element.opacity);
    // Around its center, entrances and animations with it. The flip comes
    // first, along its own sides, and turns with it.
    const turn = element.rotation ? `rotate(${element.rotation}deg)` : "";
    const flip =
      element.flip_x || element.flip_y
        ? `scale(${element.flip_x ? -1 : 1}, ${element.flip_y ? -1 : 1})`
        : "";
    el.style.transform = turn && flip ? `${turn} ${flip}` : turn || flip;
    el.style.filter = effects(element);
    if (element.shadow) {
      el.style.setProperty("--studio-shadow", element.shadow.color);
    } else {
      el.style.removeProperty("--studio-shadow");
    }

    switch (element.kind) {
      case "text": {
        const text = only(body, HTMLDivElement, newText);
        const words = text.firstElementChild!;
        if (words.textContent !== element.text) {
          words.textContent = element.text;
        }
        // The underlay's copy: attr() renders it as plain text
        text.dataset.text = element.text;
        // On the text, so the words and the underlay inherit them alike
        text.style.fontFamily = fontFamily(element.font);
        text.style.fontSize = `${element.size}px`;
        text.style.letterSpacing = `${element.letter_spacing / 100}em`;
        text.style.lineHeight = String(element.line_height / 100);
        text.style.fontStyle = element.italic ? "italic" : "";
        text.style.textTransform = element.caps ? "uppercase" : "";
        text.style.textAlign = element.align;
        text.style.justifyItems = element.align;
        text.classList.toggle("studio-bold", element.bold);
        text.classList.toggle("studio-halo", element.halo);
        text.classList.toggle("studio-outline", !!element.outline);
        text.classList.toggle("studio-gradient", !!element.gradient);
        el.style.setProperty("--studio-color", element.color);
        setVariables(el, {
          "--studio-outline-color": element.outline?.color,
          "--studio-outline-width":
            element.outline && `${element.outline.width}px`,
          "--studio-color-2": element.gradient?.color,
          "--studio-angle": element.gradient && `${element.gradient.angle}deg`,
        });
        break;
      }
      case "media": {
        let media: HTMLImageElement | HTMLVideoElement;
        if (element.video) {
          media = only(body, HTMLVideoElement, () => makeClip(entry, newVideo));
          setClip(entry, media, element);
        } else {
          media = only(body, HTMLImageElement, makePicture);
          setPicture(media, element.src);
        }
        layoutPicture(media, element, element.crop, element.rounding);
        break;
      }
      case "sound": {
        // A message has no src: its audio comes in a react (say)
        const audio = only(body, HTMLAudioElement, () =>
          makeClip(entry, newAudio),
        );
        setClip(entry, audio, element);
        break;
      }
      case "camera": {
        const video = only(body, HTMLVideoElement, makeCamera);
        const { src } = element;
        if ((entry.camera?.src ?? null) !== src) {
          entry.camera?.stop();
          entry.camera = src
            ? { src, stop: showCamera(video, src) }
            : undefined;
          if (src) video.dataset.src = src;
          else delete video.dataset.src;
        }
        layoutPicture(video, element, element.crop, element.rounding);
        break;
      }
      case "gift":
      case "emote": {
        const img = only(body, HTMLImageElement, makePicture);
        setPicture(img, element.src);
        layoutPicture(img, element, element.crop, element.rounding);
        break;
      }
      case "shape": {
        // A rectangle or an ellipse is its painted body, its border inside
        // it; the others draw as SVG
        const { shape, color, gradient, border } = element;
        const painted = shape === "rectangle" || shape === "ellipse";
        el.classList.toggle("studio-gradient", painted && !!gradient);
        if (gradient) {
          el.style.setProperty("--studio-angle", `${gradient.angle}deg`);
          el.style.setProperty("--studio-color-2", gradient.color);
        }
        el.style.setProperty(
          "--studio-color",
          painted && color ? color : "transparent",
        );
        el.style.setProperty(
          "--studio-radius",
          shape === "ellipse" ? "50%" : `${element.radius}px`,
        );
        el.style.setProperty(
          "--studio-border",
          painted && border
            ? `${border.width}px solid ${border.color}`
            : "none",
        );
        if (shape === "rectangle" || shape === "ellipse") {
          body.firstElementChild?.remove();
          break;
        }
        const figure = only(body, SVGSVGElement, newFigure);
        const path = figure.firstElementChild!;
        const d = shapePath(shape, element.width, element.height, element);
        figure.setAttribute(
          "viewBox",
          `0 0 ${element.width} ${element.height}`,
        );
        path.setAttribute("d", d);
        // A gradient is the svg's own background, which its clip-path cuts
        // to the shape: no <linearGradient>, so no ids to keep unique
        figure.classList.toggle("studio-gradient", !!gradient);
        figure.style.setProperty("--studio-color", color ?? "transparent");
        path.setAttribute("fill", gradient ? "none" : (color ?? "none"));
        // At twice its width, cut to the shape: a border inside its edge
        path.setAttribute("stroke", border?.color ?? "none");
        path.setAttribute("stroke-width", String((border?.width ?? 0) * 2));
        figure.style.clipPath = `path("${d}")`;
        break;
      }
      case "viewer": {
        const avatar = only(body, HTMLDivElement, makeAvatar);
        const side = Math.min(element.width, element.height);
        avatar.style.width = `${side}px`;
        avatar.style.height = `${side}px`;
        avatar.style.fontSize = `${side * 0.45}px`;
        // Half its side at 50: a circle
        avatar.style.borderRadius = `${(element.rounding / 100) * side}px`;
        setViewer(avatar, element.src, element.name);
        layoutAvatar(avatar.querySelector("img")!, side, element.crop);
        break;
      }
      case "bar":
        fillBar(el, body, element);
        break;
      case "list":
        fillList(body, element);
        break;
      case "overlay": {
        // Placed and clipped in place: moving an iframe reloads it
        let node: HTMLElement | null = null;
        if (slots) {
          node = only(body, HTMLDivElement, () => div("studio-slot"));
        } else if (!element.src) {
          body.firstElementChild?.remove();
        } else {
          // Between a web page and Tokio's own, a new frame, so a web page
          // never loads unsandboxed and Tokio's own never sandboxed
          const web = element.source?.type === "url";
          const old = body.firstElementChild;
          if (
            old instanceof HTMLIFrameElement &&
            old.hasAttribute("sandbox") !== web
          ) {
            old.remove();
          }
          const frame = only(body, HTMLIFrameElement, () => newFrame(web));
          if (frame.getAttribute("src") !== element.src) {
            frame.src = element.src;
          }
          node = frame;
        }
        if (node) {
          const { crop, rounding, viewport } = element;
          const whole = embedSize(element, crop);
          layoutPicture(
            node,
            element,
            crop,
            rounding,
            whole,
            embedZoom(whole, viewport),
          );
        }
        break;
      }
    }
  };

  // The elements whose videos show with the mover: its own, or its group's
  const under = (mover: Mover) =>
    Array.from(entries.values()).filter((entry) =>
      mover.node.contains(entry.body),
    );

  // Stops what it plays or would play next, an exit included
  const halt = (mover: Mover) => {
    clearTimeout(mover.timer);
    clearTimeout(mover.hold);
    mover.timer = undefined;
    mover.hold = undefined;
    mover.shown = false;
    mover.leaving = false;
    clearMotion(mover.node);
  };

  // Its seconds ended: its exit plays, held at its end by its forwards fill
  // until the timer, then it's gone on stream and its videos pause. The
  // editor's comes back as it waits, outlined.
  const leave = (mover: Mover) => {
    if (mover.leaving || !mover.motion) return;
    clearTimeout(mover.timer);
    clearTimeout(mover.hold);
    mover.hold = undefined;
    mover.leaving = true;
    restart(mover.node, `studio-exit-${mover.motion.exit}`);
    mover.timer = setTimeout(() => {
      const gone = editing ? [mover.id] : dismiss(mover);
      halt(mover);
      for (const entry of under(mover)) {
        // A sound that plays once finishes, as on stream
        if (loops(entry)) entry.asked = undefined;
        playback(entry);
      }
      free(gone);
    }, EXIT_MS);
  };

  // On stream, hides what waits for its next event. What waits for its own in
  // a group goes with it: its time ended there, or the group's next event
  // would bring it back too. Returns their ids.
  const dismiss = (mover: Mover) => {
    mover.node.classList.add("studio-hidden");
    if (mover.entry) return [mover.id];
    const gone = [mover.id];
    for (const { mover: inner, element } of under(mover)) {
      if (inner.motion?.when !== "event") continue;
      inner.node.classList.add("studio-hidden");
      halt(inner);
      gone.push(element.id);
    }
    return gone;
  };

  // An element's video that plays once keeps it on screen past its seconds
  // until its part ends (atEnd leaves then), while its clock has moved since
  // the last check: one that stalls, fails or pauses would hold the element,
  // and every react waiting for it, for good
  const keep = (mover: Mover, at: number) => {
    const { entry } = mover;
    const video = entry && clipOf(entry);
    if (
      entry &&
      once(entry.element) &&
      video &&
      !video.paused &&
      !video.error &&
      video.currentTime !== at
    ) {
      const now = video.currentTime;
      mover.hold = setTimeout(() => keep(mover, now), STALL_MS);
      return;
    }
    leave(mover);
  };

  // Its GIF from its first frame: one that plays once is at its last by its
  // next event. Chromium keeps an animation where it is for the same src, set
  // again or on a new <img>, so each time asks for the file as another. The
  // last picture shows until then, so one that doesn't move never blinks.
  let rounds = 0;
  const startOver = ({ body, element }: Entry) => {
    const img = body.firstElementChild;
    if (element.kind !== "media" || !(img instanceof HTMLImageElement)) return;
    const src = given.get(img);
    // JPEGs never move, and one that still loads starts then
    if (!src || !LIBRARY.test(src) || /\.jpe?g$/i.test(src)) return;
    if (img.classList.contains("studio-loading")) return;
    img.src = `${src}${src.includes("?") ? "&" : "?"}n=${++rounds}`;
  };

  // On an event it moves on. Not one that loops: on a busy chat it would
  // never get past its first frames.
  const replayGif = async (entry: Entry) => {
    const img = entry.body.firstElementChild;
    const src = img && given.get(img);
    if (entry.element.kind !== "media" || !src || !LIBRARY.test(src)) return;
    // The editor's events are Tests, and its page can't read the file
    const again = editing || (await animationEnds(src));
    if (again && given.get(img) === src) startOver(entry);
  };

  // It comes in on its event, for its seconds (an embedded alert's react
  // sets them), its videos from their part's start; mid-exit, it comes in
  // again (on stream, only an embedded alert: the others take turns)
  const enter = (
    mover: Mover,
    motion: StudioMotion,
    seconds = motion.seconds,
  ) => {
    clearTimeout(mover.timer);
    clearTimeout(mover.hold);
    mover.hold = undefined;
    mover.shown = true;
    mover.leaving = false;
    mover.node.classList.remove("studio-hidden");
    restart(mover.node, `studio-enter-${motion.entrance}`);
    // Before the videos play, so a shown mover with no timer is only ever
    // one its video holds (playback)
    mover.timer = setTimeout(() => {
      mover.timer = undefined;
      keep(mover, NaN);
    }, seconds * 1000);
    for (const entry of under(mover)) {
      // In the editor, the sounds that show with it play: its own, which its
      // react asked, and a group's that don't wait for their own event
      if (entry.element.kind === "sound" && entry.element.when !== "event") {
        entry.asked ??= "loop";
      }
      startOver(entry);
      playback(entry, true);
    }
  };

  // What a react plays: an entrance or an animation. A loop has no trigger.
  const move = (mover: Mover, seconds?: number) => {
    const { motion } = mover;
    if (motion?.when === "event") {
      // An embedded alert's page takes its media away after those seconds, so
      // its exit plays on the last of them
      enter(mover, motion, seconds && seconds - EXIT_MS / 1000);
    } else if (motion?.when === "animate") {
      restart(mover.node, `studio-play-${motion.animation}`);
    }
  };

  /**
   * Takes the view's motion, before the videos under it play. A new When
   * starts it over: on screen, waiting (hidden on stream, outlined in the
   * editor), or looping. A view that keeps it leaves it alone, mid-exit
   * too, since views come on every autosave and numbers push: a new
   * entrance, exit or animation plays at the next react.
   */
  const settle = (mover: Mover, motion: StudioMotion) => {
    const before = mover.motion;
    mover.motion = motion;
    if (before?.when !== motion.when) {
      release(mover.id);
      halt(mover);
      mover.node.classList.toggle(
        "studio-hidden",
        !editing && motion.when === "event",
      );
    } else if (motion.when === "loop" && before?.idle !== motion.idle) {
      clearMotion(mover.node);
    }
    // Added only when it's missing, so it never starts over
    const loop = `studio-loop-${motion.idle}`;
    if (motion.when === "loop" && !mover.node.classList.contains(loop)) {
      mover.node.classList.add(loop);
    }
  };

  const newMover = (id: string, node: HTMLDivElement): Mover => {
    const mover: Mover = {
      id,
      node,
      motion: undefined,
      entry: undefined,
      timer: undefined,
      hold: undefined,
      shown: false,
      leaving: false,
    };
    node.addEventListener("animationend", (event) => {
      // Not an element's inside a group's wrapper, and not an exit's, which
      // holds until its timer
      if (event.target === node && !mover.leaving) clearMotion(node);
    });
    return mover;
  };

  const remove = (entry: Entry) => {
    release(entry.mover.id);
    clearTimeout(entry.mover.timer);
    clearTimeout(entry.mover.hold);
    clearTimeout(entry.cue);
    clearTimeout(entry.letGo);
    entry.body
      .querySelectorAll<HTMLMediaElement>("video, audio")
      .forEach(unload);
    entry.speech?.stop?.();
    entry.speech = undefined;
    // Its stream keeps the camera on
    entry.camera?.stop();
    entry.el.remove();
    entries.delete(entry.element.id);
  };

  const create = (
    element: StudioElementView,
    layer: string,
    parent: HTMLElement,
  ): Entry => {
    const el = div(`studio-element studio-${element.kind}`);
    // For tests and devtools to find it
    el.dataset.element = element.id;
    const body = div("studio-body");
    el.appendChild(body);
    parent.appendChild(el);
    const entry: Entry = {
      element,
      layer,
      el,
      body,
      mover: newMover(element.id, body),
      cue: undefined,
      done: false,
      cut: undefined,
      still: undefined,
      letGo: undefined,
      camera: undefined,
      asked: undefined,
      speech: undefined,
      shows: undefined,
    };
    entry.mover.entry = entry;
    entries.set(element.id, entry);
    return entry;
  };

  /**
   * The layer's node, made on first use and appended (z-index stacks them),
   * with a group's wrapper made with it. The wrapper takes its box and its
   * motion here, before its elements' videos play: a group that waits keeps
   * them paused.
   */
  const layerOf = (view: StudioLayerView): Layer => {
    let layer = layers.get(view.id);
    if (!layer) {
      const node = div("studio-layer");
      node.dataset.layer = view.id;
      canvas.appendChild(node);
      layer = { node, x: 0, y: 0 };
      if (view.group) {
        layer.group = newMover(view.id, div("studio-group"));
        node.appendChild(layer.group.node);
      }
      layers.set(view.id, layer);
    }
    layer.node.style.zIndex = String(view.z);
    layer.node.style.opacity = String(view.opacity);
    const { group } = layer;
    if (group && view.group) {
      const box = groupBox(view.elements);
      layer.x = box.x;
      layer.y = box.y;
      const { style, classList } = group.node;
      style.left = `${box.x}px`;
      style.top = `${box.y}px`;
      style.width = `${box.width}px`;
      style.height = `${box.height}px`;
      classList.toggle("studio-waits", editing && view.group.when === "event");
      settle(group, view.group);
    }
    return layer;
  };

  const update = (view: StudioView | null) => {
    const shown = view?.layers ?? [];
    const ids = new Set(shown.flatMap((l) => l.elements.map((e) => e.id)));
    for (const entry of Array.from(entries.values())) {
      if (!ids.has(entry.element.id)) remove(entry);
    }
    // After the elements, so the videos in a layer that goes are freed
    // And a layer whose id went from a group to an element or back, so it's
    // made again with a wrapper exactly when it's a group
    const grouped = new Map(shown.map((layer) => [layer.id, !!layer.group]));
    for (const [id, layer] of Array.from(layers)) {
      if (grouped.get(id) === !!layer.group) continue;
      if (layer.group) release(id);
      clearTimeout(layer.group?.timer);
      layer.node.remove();
      layers.delete(id);
      // Its elements that stay go into the new node below
      for (const entry of entries.values()) {
        if (entry.layer === id) entry.layer = "";
      }
    }

    const next = view ?? { width: 0, height: 0 };
    if (next.width !== size.width || next.height !== size.height) {
      size = { width: next.width, height: next.height };
      canvas.style.width = `${size.width}px`;
      canvas.style.height = `${size.height}px`;
      refit();
    }

    for (const layer of shown) {
      const { node, group } = layerOf(layer);
      const parent = group?.node ?? node;
      for (const element of layer.elements) {
        let entry = entries.get(element.id);
        if (entry && entry.element.kind !== element.kind) {
          remove(entry);
          entry = undefined;
        }
        if (entry && entry.layer !== layer.id) {
          // Into another layer: the only move, which reloads an embed
          parent.appendChild(entry.el);
          entry.layer = layer.id;
        }
        entry ??= create(element, layer.id, parent);
        // The view has the newest event's words and picture, which may
        // still wait their turn
        entry.element =
          !editing && entry.shows && (entry.mover.shown || group?.shown)
            ? sent(element, entry.shows)
            : element;
        fill(entry);
        entry.el.classList.toggle(
          "studio-waits",
          editing && element.when === "event",
        );
        settle(entry.mover, element);
        playback(entry);
      }
    }
    // One that went or changed its When may have held the next
    begin();
  };

  // Plays a react: its element's or group's entrance or animation, with an
  // element's new words or picture
  const act = (r: StudioReact) => {
    const entry = entries.get(r.element);
    if (!entry) {
      // A group's, with no values. An element on its own has a layer of its
      // id, with no wrapper.
      const group = layers.get(r.element)?.group;
      if (group) move(group);
      return;
    }
    const { element } = entry;
    entry.element = sent(element, r);
    entry.shows = r;
    const sound = element.kind === "sound";
    if (sound && r.speech === undefined) entry.asked = "loop";
    fill(entry);
    move(entry.mover, r.seconds);
    // An embedded alert's media, from a Test: its page shows it (alert.html),
    // in this overlay only, never on the alert's own. The editor previews it
    // in its slot itself.
    if (r.media && element.kind === "overlay" && !slots) {
      const frame = entry.body.firstElementChild;
      if (frame instanceof HTMLIFrameElement) {
        frame.contentWindow?.postMessage(
          { type: "tokio:alert:media", data: r.media },
          location.origin,
        );
      }
    }
    if (sound) {
      // Any When plays it from its start, or says its message
      if (r.speech === undefined) playback(entry, true);
      else say(entry, r.speech);
      return;
    }
    // A moving element's GIF that plays once plays again, and so does its video
    if (element.when !== "animate") return;
    void replayGif(entry);
    if (once(element)) playback(entry, true);
  };

  const moverOf = (id: string) =>
    entries.get(id)?.mover ?? layers.get(id)?.group;

  // The group that hides an element, one that waits for its own event
  const hiding = (id: string) => {
    const layer = entries.get(id)?.layer;
    const group = layer === undefined ? undefined : layers.get(layer)?.group;
    return group?.motion?.when === "event" && !group.shown ? group : undefined;
  };

  const after = (turn: Turn, seconds: number, run: () => void) => {
    const timer = setTimeout(() => {
      turn.timers.delete(timer);
      run();
    }, seconds * 1000);
    turn.timers.add(timer);
  };

  const remember = (id: string, turn: Turn | null) => {
    past.set(id, turn);
    for (const old of past.keys()) {
      if (past.size <= PAST_TURNS) break;
      past.delete(old);
    }
  };

  const finish = (turn: Turn, dropped = false) => {
    turn.timers.forEach(clearTimeout);
    turns = turns.filter((t) => t !== turn);
    remember(turn.id, dropped ? null : turn);
  };

  // They left it, or never came: a turn with none left is over
  const lose = (turn: Turn, ids: string[]) => {
    for (const id of ids) turn.items.delete(id);
    if (!turn.items.size) finish(turn);
  };

  // It went, or doesn't wait for events anymore: no turn holds it
  const release = (id: string) => {
    for (const turn of turns) {
      turn.waiting = turn.waiting.filter((r) => r.element !== id);
      lose(turn, [id]);
    }
  };

  // They left the screen: the turn that waited longest for them starts
  const free = (ids: string[]) => {
    for (const turn of turns) if (turn.started) lose(turn, ids);
    begin();
  };

  // Whether it plays the sound's message: main makes it once a page does
  const reply = (element: string, turn: string, plays = true) =>
    answer?.({
      element,
      turn,
      taken: plays && !silent && entries.has(element),
    });

  // Starts every turn whose items are free: none is on screen, nor waits for
  // a turn before it. One next in line has its message made meanwhile.
  const begin = () => {
    const taken = new Set<string>();
    // What the turns that wait bring in
    const queued = new Set<string>();
    for (const turn of turns) {
      const items = Array.from(turn.items);
      // The group that showed them has left, or never came: nobody sees them,
      // and events that keep coming would hold the group's next one for good
      if (
        items.every((id) => {
          const group = hiding(id);
          return group && !turn.items.has(group.id);
        })
      ) {
        finish(turn);
        turn.waiting.splice(0).forEach((r) => act(r));
        continue;
      }
      if (
        !turn.started &&
        !items.some(
          (id) => taken.has(id) || (moverOf(id)?.shown && !hiding(id)),
        )
      ) {
        start(turn);
      }
      if (turn.asks.size && !items.some((id) => queued.has(id))) {
        for (const element of turn.asks) reply(element, turn.id);
        turn.asks.clear();
      }
      for (const id of items) {
        taken.add(id);
        if (!turn.started) queued.add(id);
      }
    }
  };

  // The sounds of turns that started, still waiting their delay: they play
  // though a short pop-up has left
  const sounds = new Map<ReturnType<typeof setTimeout>, Turn>();
  const hush = (turn?: Turn) => {
    for (const [timer, of] of Array.from(sounds)) {
      if (turn && of !== turn) continue;
      clearTimeout(timer);
      sounds.delete(timer);
    }
  };

  // Plays a react of a turn that started, as long after the start as its
  // delay says: at once when main took longer, to make a message
  const later = (turn: Turn, r: StudioReact) => {
    const delay = (r.turn?.delay ?? 0) - turn.first;
    const seconds = delay - (Date.now() - turn.at) / 1000;
    if (seconds < 0.02) return take(turn, r);
    if (entries.get(r.element)?.element.kind !== "sound") {
      return after(turn, seconds, () => take(turn, r));
    }
    const timer = setTimeout(() => {
      sounds.delete(timer);
      act(r);
    }, seconds * 1000);
    sounds.set(timer, turn);
  };

  const start = (turn: Turn) => {
    turn.started = true;
    turn.at = Date.now();
    // One that came on its own event, unseen in its group, would show its old
    // words until this turn's
    for (const id of turn.items) {
      const mover = moverOf(id);
      if (!mover?.shown) continue;
      dismiss(mover);
      halt(mover);
    }
    turn.waiting.splice(0).forEach((r) => later(turn, r));
  };

  // One whose group left, or that changed, meanwhile doesn't come in
  const take = (turn: Turn, r: StudioReact) => {
    if (r.turn && r.element in r.turn.items && !turn.items.has(r.element)) {
      return;
    }
    act(r);
  };

  /**
   * What a react comes in with, on stream: undefined for one that plays at
   * once (what moves on screen, a sound with no pop-up, and an embedded
   * alert, which comes in with its alert's media), null for one that doesn't
   * play.
   */
  const turnOf = (r: StudioReact): Turn | null | undefined => {
    const entry = entries.get(r.element);
    const sound = entry?.element.kind === "sound";
    const waits = moverOf(r.element)?.motion?.when === "event";
    // An older Tokio's has none: it takes a turn of its own
    const { id, items, delay, test } = r.turn ?? {
      id: `${r.element}:${++alone}`,
      items:
        waits && !sound && r.seconds === undefined ? { [r.element]: 0 } : {},
      delay: 0,
      test: false,
    };
    const known = turns.find((turn) => turn.id === id);
    if (known) return known;
    // A sound still plays after a short pop-up: a long delay, or a message
    // that took a while to make
    const ended = past.get(id);
    if (ended !== undefined) return sound ? ended : null;

    // What this view draws. In a group that waits for another event nobody
    // sees it, so it takes no turn, which the group's next would wait for.
    const comes = Object.keys(items).filter((item) => {
      if (moverOf(item)?.motion?.when !== "event") return false;
      const group = hiding(item);
      return !group || group.id in items;
    });
    if (!comes.length) return undefined;
    // A message made for a page before this one, whose pop-up it never had
    if (r.speech !== undefined) return null;

    const shared = turns.filter((t) => comes.some((c) => t.items.has(c)));
    if (test) {
      // In place of the Test before it
      for (const turn of shared) if (turn.test) cancel(turn);
    } else {
      // The shortest queue holds for all of it, so none comes in alone
      const most = Math.min(
        ...comes
          .map((c) => moverOf(c)?.motion?.queue_length ?? 0)
          .filter((length) => length > 0),
        r.like && comes.every((c) => !moverOf(c)?.motion?.queue_length)
          ? LIKE_QUEUE
          : Infinity,
      );
      if (shared.filter((turn) => !turn.started).length >= most) {
        remember(id, null);
        return null;
      }
    }
    const turn: Turn = {
      id,
      test: !!test,
      started: false,
      at: 0,
      first: delay,
      items: new Set(comes),
      came: new Set(),
      waiting: [],
      asks: new Set(),
      timers: new Set(),
    };
    turns.push(turn);
    const last = Math.max(...comes.map((c) => items[c]));
    after(turn, last - delay + LATE_MS / 1000, () => {
      lose(
        turn,
        comes.filter((c) => !turn.came.has(c)),
      );
      begin();
    });
    begin();
    return turn;
  };

  // A turn that ends before its time: what shows goes at once
  const cancel = (turn: Turn) => {
    finish(turn);
    hush(turn);
    if (!turn.started) return;
    for (const id of turn.items) {
      const mover = moverOf(id);
      if (!mover?.shown) continue;
      const gone = dismiss(mover);
      halt(mover);
      under(mover).forEach((entry) => playback(entry));
      // A real event's that showed in its group went with it
      for (const other of turns) if (other.started) lose(other, gone);
    }
  };

  // Has main wait to make a sound's message until its pop-up is next in line
  const ask = (turn: Turn, element: string) => {
    turn.asks.add(element);
    begin();
    const wait = () => {
      if (!turn.asks.has(element)) return;
      answer?.({ element, turn: turn.id, taken: "waits" });
      after(turn, WAITS_SECONDS, wait);
    };
    wait();
  };

  /**
   * Plays a react. On stream, what one event sets off together takes a turn:
   * it comes in once what it brings in has left the one before (the user's
   * call: each event gets its own), and its delays and sounds go with it. A
   * queue_length caps the turns waiting, newer ones dropped, whole. The
   * editor's plays at once.
   */
  const react = (r: StudioReact) => {
    const turn = editing ? undefined : turnOf(r);
    if (r.message) {
      const { element } = r;
      if (turn && !turn.started && turns.includes(turn)) ask(turn, element);
      else reply(element, r.turn?.id ?? "", turn !== null);
      return;
    }
    if (turn === null) return;
    turn?.came.add(r.element);
    if (!turn) act(r);
    else if (!turn.started && turns.includes(turn)) turn.waiting.push(r);
    else later(turn, r);
  };

  // The LIVE ended: what shows finishes, and nothing waits for the next one
  const clear = () => {
    hush();
    for (const turn of turns) {
      if (!turn.started) finish(turn, true);
      else {
        const { items } = turn;
        lose(
          turn,
          Array.from(items).filter((id) => !moverOf(id)?.shown),
        );
      }
    }
  };

  /**
   * Plays a sound element's message (its audio's bytes in base64) through
   * the grain player, at its speed, pitch and volume. One plays at a time:
   * one that comes meanwhile waits, the newest in place of the last. The
   * editor's silent canvas drops it, and so does a tab before a click,
   * whose audio would wait and play late on the click. A group that waits
   * or has left keeps it silent, as it does a library sound.
   */
  const say = (entry: Entry, data: string) => {
    if (entry.element.kind !== "sound" || silent) return;
    // Its group's wrapper, not its own body, whose seconds are over while the
    // message before it still plays
    if (entry.el.closest(".studio-hidden")) return;
    if (entry.speech) {
      entry.speech.next = data;
      return;
    }
    if (typeof AudioContext !== "function") return;
    if (!context) {
      context = new AudioContext();
      // Chromium stops it when its audio process dies
      context.onstatechange = () => {
        if (context?.state === "suspended") void context.resume();
      };
    }
    const audio = context;
    if (audio.state === "suspended") return;
    const speech: Speech = { stop: undefined, next: undefined };
    entry.speech = speech;
    const done = () => {
      if (entry.speech !== speech) return;
      entry.speech = undefined;
      if (speech.next !== undefined) say(entry, speech.next);
    };
    // Fresh bytes: decoding takes them
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    audio.decodeAudioData(bytes.buffer).then((buffer) => {
      const { element } = entry;
      if (entry.speech !== speech || element.kind !== "sound") return;
      speech.stop = playGrains(
        audio,
        buffer,
        {
          ...(element.speech ?? { speed: 1, pitch: 1 }),
          volume: element.volume,
        },
        done,
      );
    }, done);
  };

  // Let in by a click, a browser tab plays the sound it refused
  const hear = () => {
    void context?.resume();
    if (!quiet) return;
    quiet = false;
    for (const entry of Array.from(entries.values())) {
      const video = clipOf(entry);
      if (!video) continue;
      video.muted = silent;
      playback(entry);
    }
  };
  if (!editing) window.addEventListener("click", hear);

  // Plays its part again from its start: a sound's once
  const replay = (entry: Entry) => {
    if (entry.element.kind === "sound") {
      entry.asked = "once";
      // Without the browser's own loop
      fill(entry);
    }
    playback(entry, true);
  };

  return {
    update,
    react,
    clear,
    slot: (elementId) =>
      entries
        .get(elementId)
        ?.body.querySelector<HTMLElement>(":scope > .studio-slot") ?? null,
    fit,
    picture: (elementId) => {
      const entry = entries.get(elementId);
      // Not an img or video inside its slot (a games preview's pictures)
      if (entry?.element.kind === "overlay") {
        return embedSize(entry.element, entry.element.crop);
      }
      const media = entry?.body.querySelector<
        HTMLImageElement | HTMLVideoElement
      >("img, video");
      const own = media ? ownSize(media) : null;
      return own?.width && own.height ? own : null;
    },
    sound: (on) => {
      silent = !on;
      for (const entry of Array.from(entries.values())) {
        const video = clipOf(entry);
        if (video) video.muted = silent || quiet;
        if (silent) {
          entry.speech?.stop?.();
          entry.speech = undefined;
        }
      }
    },
    hold: (elementId, seconds) => {
      const entry = entries.get(elementId);
      const video = entry && clipOf(entry);
      if (!entry || !video) return;
      clearTimeout(entry.cue);
      clearTimeout(entry.letGo);
      entry.still = seconds;
      video.pause();
      video.currentTime = seconds;
      entry.letGo = setTimeout(() => {
        entry.still = undefined;
        replay(entry);
      }, HOLD_MS);
    },
    replay: (elementId) => {
      const entry = entries.get(elementId);
      if (entry) replay(entry);
    },
    destroy: () => {
      clearInterval(keeping);
      void context?.close();
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", refit);
      window.removeEventListener("click", hear);
      update(null);
      canvas.remove();
      root.classList.remove("studio-stage");
    },
  };
}
