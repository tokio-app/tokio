import { PREVIEW_HOLD, PREVIEW_MUTE, PREVIEW_UNMUTE } from "@/common/util";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withPreviewStyles } from "./preview";

// Web Audio and speech, which jsdom doesn't have, as far as an overlay's
// preview touches them. Built in the page, whose classes the script checks.
const AUDIO = `
  class AudioNode {
    constructor(context) { this.context = context; this.to = []; }
    connect(to) { this.to.push(to); return to instanceof AudioNode ? to : undefined; }
    disconnect(to) { this.to = to ? this.to.filter((one) => one !== to) : []; }
  }
  class AudioDestinationNode extends AudioNode {}
  class GainNode extends AudioNode { gain = { value: 1 }; }
  class MediaElementAudioSourceNode extends AudioNode {
    constructor(context, { mediaElement }) { super(context); this.mediaElement = mediaElement; }
  }
  class AudioContext { destination = new AudioDestinationNode(this); }
  class OfflineAudioContext { destination = new AudioDestinationNode(this); }
  class SpeechSynthesis { speaking = false; speak() { this.speaking = true; } cancel() { this.speaking = false; } }
  Object.assign(window, {
    AudioNode, AudioDestinationNode, GainNode, MediaElementAudioSourceNode,
    AudioContext, OfflineAudioContext, SpeechSynthesis,
    speechSynthesis: new SpeechSynthesis(),
    IntersectionObserver: class { observe() {} },
  });
  document.getAnimations = () => [];
`;

const OVERLAY = `<!doctype html><html><body><audio src="a.mp3" autoplay></audio><script>
  var messages = [];
  addEventListener("message", function (event) { messages.push(event.data); });
</script></body></html>`;

let close = () => {};
/** An overlay's muted preview, as it opens. jsdom plays nothing. */
async function open() {
  const page = await withPreviewStyles(
    new Response(OVERLAY),
    "/a/index.html",
    true,
    true,
  );
  let muted: PropertyDescriptor;
  const play = vi.fn(async () => {});
  const { window } = new JSDOM(await page.text(), {
    runScripts: "dangerously",
    beforeParse(window) {
      window.eval(AUDIO);
      const media = window.HTMLMediaElement.prototype;
      muted = Object.getOwnPropertyDescriptor(media, "muted")!;
      Object.assign(media, { play });
    },
  });
  close = () => window.close();
  return {
    window,
    play,
    // What the browser has, whatever the overlay reads
    silent: (player: HTMLMediaElement) => Boolean(muted.get!.call(player)),
    // The window showing it is its parent, itself here
    post: (data: unknown, source: unknown = window) =>
      window.dispatchEvent(
        Object.assign(new window.Event("message"), { data, source }),
      ),
  };
}

afterEach(() => close());

describe("a muted preview", () => {
  it("is silent from its first sound, and heard while the window lets it", async () => {
    const { window, play, silent, post } = await open();
    const [played, autoplays] = [new window.Audio(), new window.Audio()];
    await played.play();
    autoplays.autoplay = true;
    // By its attribute, which says so only as it loads
    const tag = window.document.querySelector("audio")!;
    tag.dispatchEvent(new window.Event("loadstart"));
    const all = [played, autoplays, tag];

    expect(play).toHaveBeenCalledOnce();
    expect(autoplays.autoplay).toBe(true);
    expect(all.map(silent)).toEqual([true, true, true]);
    // The overlay doesn't notice
    expect(all.map((player) => player.muted)).toEqual([false, false, false]);

    post(PREVIEW_UNMUTE);
    expect(all.map(silent)).toEqual([false, false, false]);
    post(PREVIEW_MUTE);
    expect(all.map(silent)).toEqual([true, true, true]);
  });

  it("keeps what the overlay mutes itself, and doesn't let it unmute", async () => {
    const { window, silent, post } = await open();
    const music = new window.Audio();
    const video = window.document.createElement("video");
    video.muted = true;
    await Promise.all([music.play(), video.play()]);

    music.muted = false;
    expect(silent(music)).toBe(true);

    post(PREVIEW_UNMUTE);
    expect([music, video].map(silent)).toEqual([false, true]);
    expect(video.muted).toBe(true);
    video.muted = false;
    expect(silent(video)).toBe(false);
  });

  it("mutes what goes to a context's speakers, and nothing else", async () => {
    const { window, post } = await open();
    const context = new window.AudioContext();
    const [sound, effect] = [
      new window.AudioNode(context),
      new window.AudioNode(context),
    ];

    // Calls chain, and the overlay's own graph stays as it built it
    expect(sound.connect(effect)).toBe(effect);
    expect(effect.connect(context.destination)).toBe(context.destination);
    expect(sound.to).toEqual([effect]);
    const [out] = effect.to;
    expect(out.to).toEqual([context.destination]);
    expect(out.gain.value).toBe(0);

    post(PREVIEW_UNMUTE);
    expect(out.gain.value).toBe(1);
    // One way out per context, whoever uses it
    sound.connect(context.destination);
    expect(sound.to).toEqual([effect, out]);
    sound.disconnect(context.destination);
    expect(sound.to).toEqual([effect]);

    // One that renders to a buffer makes no sound
    const offline = new window.OfflineAudioContext();
    const rendered = new window.AudioNode(offline);
    rendered.connect(offline.destination);
    expect(rendered.to).toEqual([offline.destination]);
  });

  it("leaves a visualizer the sound it draws", async () => {
    const { window, silent, post } = await open();
    const context = new window.AudioContext();
    const music = new window.Audio();
    await music.play();
    expect(silent(music)).toBe(true);

    const source = new window.MediaElementAudioSourceNode(context, {
      mediaElement: music,
    });
    source.connect(context.destination);
    post(PREVIEW_MUTE);

    expect(silent(music)).toBe(false);
    expect(source.to[0].gain.value).toBe(0);
  });

  it("speaks in silence, and stops what it says when it's muted", async () => {
    const { window, post } = await open();
    const { speechSynthesis } = window;
    const quiet = { volume: 0.8 };
    speechSynthesis.speak(quiet);
    expect(quiet.volume).toBe(0);

    post(PREVIEW_UNMUTE);
    const loud = { volume: 0.8 };
    speechSynthesis.speak(loud);
    expect(loud.volume).toBe(0.8);
    expect(speechSynthesis.speaking).toBe(true);
    post(PREVIEW_MUTE);
    expect(speechSynthesis.speaking).toBe(false);
  });

  it("listens to the window alone, and keeps it from the overlay", async () => {
    const { window, silent, post } = await open();
    const music = new window.Audio();
    await music.play();

    post(PREVIEW_UNMUTE, null);
    expect(silent(music)).toBe(true);
    post(PREVIEW_UNMUTE);
    post(PREVIEW_HOLD);
    post({ action: "TOKIO_PREVIEW" });
    expect(silent(music)).toBe(false);
    // Another page's isn't the window's, so the overlay may want it
    expect(window.messages).toEqual([
      PREVIEW_UNMUTE,
      { action: "TOKIO_PREVIEW" },
    ]);
  });
});
