/*
 * Runs first in an overlay's preview that opens with ?muted
 * (withPreviewStyles): in Overlay Studio's editor, and on a card. The overlay
 * makes no sound until the window says so (Iframe's `sound`): it plays on in
 * silence, and reads its own settings as it left them. Chromium mutes only
 * whole pages, and the window's plays the alerts and the TTS.
 *
 * shortcut: still heard are a page the overlay frames (its own could ask it;
 * another site's, like YouTube's player, needs a page of its own, as
 * WebPagePreview has), and a player in a shadow root that plays by its
 * attribute alone. Do them once an overlay needs it.
 *
 * Main inlines it as a classic script (inlineScript in
 * electron.vite.config.ts), so it imports nothing.
 */
export {};

// What the Iframe posts: PREVIEW_MUTE and PREVIEW_UNMUTE
const MUTE = "tokio:preview-mute";
const UNMUTE = "tokio:preview-unmute";

let muted = true;

// The browser's own, which the overlay gets wrapped
const own = (proto: object, name: string) =>
  Object.getOwnPropertyDescriptor(proto, name)!;
const media = HTMLMediaElement.prototype;
const nativeMuted = own(media, "muted");
const autoplay = own(media, "autoplay");
const play: () => Promise<void> = own(media, "play").value;
const connect: (to: AudioNode) => void = own(
  AudioNode.prototype,
  "connect",
).value;
const speak: (utterance: SpeechSynthesisUtterance) => void = own(
  SpeechSynthesis.prototype,
  "speak",
).value;

// Each player that has played or may, with what the overlay set its muted to,
// and each audio context's way out
const wanted = new WeakMap<HTMLMediaElement, boolean>();
const outs = new WeakMap<BaseAudioContext, GainNode>();
// The players heard only through a context
const graphed = new WeakSet<HTMLMediaElement>();
const heard = new Set<WeakRef<HTMLMediaElement | GainNode>>();

const apply = (sound: HTMLMediaElement | GainNode) => {
  if (sound instanceof GainNode) sound.gain.value = muted ? 0 : 1;
  else {
    nativeMuted.set!.call(
      sound,
      (muted && !graphed.has(sound)) || wanted.get(sound),
    );
  }
};
const keep = (player: HTMLMediaElement, its = player.muted) => {
  if (!wanted.has(player)) heard.add(new WeakRef(player));
  wanted.set(player, its);
  apply(player);
};

Object.defineProperty(media, "muted", {
  ...nativeMuted,
  get(this: HTMLMediaElement) {
    return wanted.get(this) ?? nativeMuted.get!.call(this);
  },
  set(this: HTMLMediaElement, its: unknown) {
    keep(this, !!its);
  },
});
// One outside the page plays by these alone
media.play = function () {
  keep(this);
  return play.call(this);
};
Object.defineProperty(media, "autoplay", {
  ...autoplay,
  set(this: HTMLMediaElement, its: unknown) {
    keep(this);
    autoplay.set!.call(this, its);
  },
});
// One in the page by its attribute too, once it has loaded something
window.addEventListener(
  "loadstart",
  ({ target }) => target instanceof HTMLMediaElement && keep(target),
  true,
);

// Web Audio: what goes to the speakers goes through a volume of ours
const out = (to: unknown) => {
  if (!(to instanceof AudioDestinationNode)) return to;
  const { context } = to;
  // It renders to a buffer, not to the speakers
  if (context instanceof OfflineAudioContext) return to;
  let gain = outs.get(context);
  if (!gain) {
    gain = new GainNode(context);
    outs.set(context, gain);
    heard.add(new WeakRef(gain));
    apply(gain);
    connect.call(gain, to);
  }
  return gain;
};
const routed = (name: string) => {
  const native: (...args: unknown[]) => unknown = own(
    AudioNode.prototype,
    name,
  ).value;
  return function (this: AudioNode, ...args: unknown[]) {
    // Its context's way out mutes it, so a visualizer still has its sound
    if (this instanceof MediaElementAudioSourceNode) {
      graphed.add(this.mediaElement);
      keep(this.mediaElement);
    }
    // connect() gives back the node it got, so calls chain
    return native.apply(this, args.map(out)) && args[0];
  };
};
Object.assign(AudioNode.prototype, {
  connect: routed("connect"),
  disconnect: routed("disconnect"),
});

// Its volume counts only as it starts
SpeechSynthesis.prototype.speak = function (utterance) {
  if (muted) utterance.volume = 0;
  speak.call(this, utterance);
};

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  if (event.data !== MUTE && event.data !== UNMUTE) return;
  // Not for the overlay, nor for previewHold.ts, which comes after it and
  // takes any other message for a test's
  event.stopImmediatePropagation();
  muted = event.data === MUTE;
  if (muted && speechSynthesis.speaking) speechSynthesis.cancel();
  for (const ref of heard) {
    const sound = ref.deref();
    if (sound) apply(sound);
    else heard.delete(ref);
  }
});
