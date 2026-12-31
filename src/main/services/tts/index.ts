import { Profile } from "@/common/schemas";
import { ChatEvent, VoiceData, VoiceEngine, VoiceSample } from "@/common/types";
import {
  delay,
  formatAlertMessage,
  formatError,
  TaskQueue,
} from "@/common/util";
import { triggerPrefix } from "@/common/util/tts";
import {
  INVISIBLE,
  isBlank,
  removeEmojis,
  sameHandle,
  startsWithTrigger,
  wholeWord,
} from "@/helper/chat";
import { REPEAT_NOTICE_MS } from "@/helper/feedback";
import { hasPermission } from "@/helper/permissions";
import Logger from "@/logger";
import { ProviderService } from "../shared";
import { failureKey, GenerationResponse, TTSProvider } from "./common";
import {
  CartesiaTTS,
  EdgeTTS,
  ElevenLabsTTS,
  FishAudioTTS,
  InworldTTS,
  TikTokTTS,
  WindowsTTS,
} from "./providers";

// A message the window never says it played stops holding the next ones
// after this long, like the ones it had when it reloaded or crashed.
const HOLD_TIMEOUT_MS = 2 * 60_000;
// About how long a voice takes to read a character
const READ_MS = 70;

// An engine that refused its key or account isn't asked for live speech for
// this long, as chat translation's PAUSE_MS
const PAUSE_MS = 60_000;
const PAUSING = new Set([
  "main.tts.keyMissing",
  "main.tts.keyRejected",
  "main.tts.noCredits",
  "main.tts.keyPermissions",
  "main.tts.notAllowed",
]);

// Edge sends no audio for text of only punctuation ("?", "..."), so it isn't sent
const SPEAKABLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

// Cyrillic, Greek and Turkish letters that look Latin, and small capitals,
// and the Latin letter at the same place
const LOOKALIKES = "авекмнорстухѕіјԁһαεικνορτυχıᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ";
const LATIN = "abekmhopctyxsijdhaeikvoptuxiabcdefghijklmnopqrstuvwyz";
const LOOKALIKE = new RegExp(`[${LOOKALIKES}]`, "g");

// Without accents, invisible characters, styled letters ("ｉｄｉｏｔ") or
// look-alike letters ("іdiot"), so a banned word can't hide behind them. Only
// words that mix in a Latin letter are mapped, so Russian or Greek is kept.
const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(INVISIBLE, "")
    .toLowerCase()
    .replace(/\S+/g, (word) =>
      /\p{Script=Latin}/u.test(word)
        ? word.replace(LOOKALIKE, (c) => LATIN[LOOKALIKES.indexOf(c)])
        : word,
    );

// A chat message without the trigger: as typed, its translation when it has
// one, and the one read
type Comment = { typed: string; translation?: string; read: string };

// Every provider is an engine, and voices name the engine that speaks them.
// The active provider only speaks voices with no engine, or an unknown one.
export class TTSService extends ProviderService<TTSProvider> {
  private _queue: TaskQueue;
  // Bumped by clearTalk, so a message made after it is dropped
  private _run = 0;
  // The id of the last message sent, never reset so a late ack can't match
  private _lastId = 0;
  // Messages sent that the window hasn't finished playing
  private _held = new Set<number>();
  // The last volume given, for every message still waiting: turning a loud
  // voice down can't wait for them
  private _volume = 0;
  // The volume the last message sent gave the window, for all it plays
  private _sentVolume = 0;
  // Engines paused until then, with the error that paused them
  private _paused = new Map<TTSProvider, { until: number; error?: Error }>();
  // When each engine's failure to list was last logged
  private _voicesLogged = new Map<string, number>();

  constructor() {
    super();
    this._queue = new TaskQueue();
    this.addProvider("Default", new TikTokTTS(), true); // NOTE: DO NOT CHANGE, Add your providers below.
    if (process.platform === "win32") {
      this.addProvider("Windows", new WindowsTTS());
    }
    this.addProvider("Edge", new EdgeTTS());
    this.addProvider("ElevenLabs", new ElevenLabsTTS());
    this.addProvider("FishAudio", new FishAudioTTS());
    this.addProvider("Cartesia", new CartesiaTTS());
    this.addProvider("Inworld", new InworldTTS());
  }

  public getEngines(): VoiceEngine[] {
    return [...this._providerPool.entries()].map(([id, provider]) => ({
      id,
      label: provider.label,
      keyLabel: provider.keyLabel,
      cloning: provider.cloneVoice ? provider.cloning : undefined,
    }));
  }

  // Whether the engine's voices speak only with its key
  public voicesNeedKey(engine: string) {
    return this._providerPool.get(engine)?.needsKey === true;
  }

  public setEngineKey(engine: string, key: string) {
    const provider = this._providerPool.get(engine);
    if (!provider) return;
    provider.setKey(key.trim());
    this._paused.delete(provider);
  }

  // The voices of every engine. An engine that fails is left out, and given to
  // onFail to log, else logged here. Every voice has an id, empty for engines
  // without them: saves merge into the profile, so a pick must replace it.
  public async getVoices(
    onFail?: (engine: string, error: unknown) => void,
  ): Promise<VoiceData[]> {
    const engines = [...this._providerPool.entries()];
    const results = await Promise.allSettled(
      engines.map(async ([, provider]) => provider.getVoices()),
    );
    return results.flatMap((res, i) => {
      const [engine] = engines[i];
      if (res.status === "fulfilled") {
        return res.value.map((voice) => ({
          engine,
          ...voice,
          id: voice.id ?? "",
        }));
      }
      if (onFail) onFail(engine, res.reason);
      else this.logVoicesFailure(engine, res.reason);
      return [];
    });
  }

  // Once per REPEAT_NOTICE_MS for each engine, since every voice picker
  // lists the voices
  public logVoicesFailure(engine: string, error: unknown) {
    const now = performance.now();
    const last = this._voicesLogged.get(engine);
    if (last !== undefined && now - last < REPEAT_NOTICE_MS) return;
    this._voicesLogged.set(engine, now);
    Logger.error(
      `<TTS> Unable to get the ${engine} voices - ${formatError(error)}`,
      this._logFile,
      error,
    );
  }

  public dispose() {
    for (const provider of this._providerPool.values()) {
      provider.dispose();
    }
  }

  // Voices saved before the engines were combined have no engine, and
  // imported profiles may name one that isn't available here.
  private _engineOf(voice?: VoiceData): TTSProvider {
    const engine = voice?.engine && this._providerPool.get(voice.engine);
    return engine || this._current.provider;
  }

  // live is set for chat and live alerts, which a paused engine fails at once.
  // The tester and previews always ask.
  public async generateBuffer(
    text: string,
    voice?: VoiceData,
    { live = false } = {},
  ): Promise<GenerationResponse> {
    const engine = this._engineOf(voice);
    const pause = live ? this._pauseOf(engine) : undefined;
    if (pause) return { success: false, error: pause.error };
    const res = await engine.generateBuffer(
      text,
      voice?.lang,
      // Engines without ids list them empty
      voice?.id || voice?.name,
    );
    if (live && !res.success && PAUSING.has(failureKey(res.error) ?? "")) {
      const until = performance.now() + PAUSE_MS;
      this._paused.set(engine, { until, error: res.error });
    }
    return res;
  }

  private _pauseOf(engine: TTSProvider) {
    const pause = this._paused.get(engine);
    return pause && performance.now() < pause.until ? pause : undefined;
  }

  // The error is the engine's, whose status says why it failed. language is
  // the app's.
  public async cloneVoice(
    engine: string,
    name: string,
    samples: VoiceSample[],
    language: string,
  ): Promise<{ success: boolean; verify?: boolean; error?: Error }> {
    try {
      const provider = this._providerPool.get(engine);
      if (!provider?.cloneVoice) {
        throw new Error(`The engine "${engine}" can't clone voices.`);
      }
      const { verify } = await provider.cloneVoice(name, samples, language);
      return { success: true, verify };
    } catch (e) {
      Logger.error(
        `<TTS> Unable to clone a voice - ${formatError(e)}`,
        this._logFile,
        e,
      );
      return {
        success: false,
        error: e instanceof Error ? e : new Error(formatError(e)),
      };
    }
  }

  // The comment and its translation without the trigger, which isn't read
  // (the translation starts with it as typed), and the one that is read
  private _comment(settings: Profile["tts"], chat: ChatEvent): Comment {
    const { trigger, translate } = settings.format;
    const prefix = triggerPrefix(trigger);
    const cut = (text: string) => {
      const at = startsWithTrigger(text, prefix);
      return at < 0 ? text : text.slice(at).trim();
    };
    const typed = cut(chat.comment.content);
    const translation =
      chat.comment.translation && cut(chat.comment.translation.text);
    const read = translate && translation !== undefined ? translation : typed;
    return { typed, translation, read };
  }

  private _valid(settings: Profile["tts"], chat: ChatEvent, comment: Comment) {
    // In any case: phone keyboards often capitalize the first letter. A
    // blank command matches nothing, since it would match every message.
    const { trigger } = settings.format;
    const prefix = triggerPrefix(trigger);
    if (
      trigger.mode !== "any" &&
      startsWithTrigger(chat.comment.content, prefix) < 0
    ) {
      return false;
    }
    // Before the slower checks: a moderators-only voice refuses most chats
    if (!hasPermission(settings.permissions, chat.user)) return false;
    // Nothing to read, like only the trigger, or only emojis when they're
    // removed
    if (isBlank(this._clean(comment.read, settings))) {
      return false;
    }

    // What the viewer wrote, their name and its translation included. Not
    // the template's words.
    const { username, handle } = chat.user;
    const banned = this._hasBanned(
      [username, handle, comment.typed, comment.translation ?? ""].join("\n"),
      settings,
    );
    // Either may be read, so both count
    const over_length =
      Math.max(chat.comment.content.length, comment.translation?.length ?? 0) >
      settings.protection.comment_length;

    return !banned && !over_length;
  }

  private _hasBanned(text: string, settings: Profile["tts"]) {
    const folded = fold(text);
    return settings.protection.banned.some((b) => {
      const word = fold(b);
      return word !== "" && folded.includes(word);
    });
  }

  private _replace(text: string, settings: Profile["tts"]) {
    let out = text;
    for (const repl of settings.replacements) {
      if (!repl.old) continue;
      // A function keeps "$&" and the like in the new text literal.
      out = out.replace(this._replacementRegExp(repl.old), () => repl.new);
    }
    return out;
  }

  // The replacements, then the emojis they left when emojis aren't read. A
  // space keeps the words around an emoji apart ("I❤️you").
  private _clean(text: string, settings: Profile["tts"]) {
    const out = this._replace(text, settings);
    if (!settings.format.remove_emojis) return out;
    return removeEmojis(out, " ").replace(/\s+/g, " ").trim();
  }

  /**
   * Text from elsewhere than chat, such as an alert's message, with the
   * same protection: null when `checked` (the whole text unless given) has a
   * banned word, otherwise with the replacements applied and, when set, the
   * emojis removed. Empty when that leaves nothing to read.
   */
  public prepareText(
    text: string,
    settings: Profile["tts"],
    checked = text,
  ): string | null {
    if (this._hasBanned(checked, settings)) return null;
    const out = this._clean(text, settings);
    return this._speakable(out) ? out : "";
  }

  private _speakable(text: string) {
    return !isBlank(text) && SPEAKABLE.test(text);
  }

  private _replacementRegExp(old: string) {
    return new RegExp(wholeWord(old), "giv");
  }

  // Filled in one pass, so a name or comment that looks like a variable is
  // read as written. A template without variables reads the comment.
  private _parseText(
    settings: Profile["tts"],
    chat: ChatEvent,
    comment: Comment,
  ) {
    const template = settings.format.template;
    const { translation } = chat.comment;
    const text = formatAlertMessage(template, {
      ...chat,
      comment: {
        ...chat.comment,
        content: comment.read,
        // {translation} without the trigger too
        translation: translation && {
          ...translation,
          text: comment.translation ?? translation.text,
        },
      },
    });
    const filled = template.trim() !== "" && text !== template;
    return this._clean(filled ? text : comment.read, settings);
  }

  /**
   * Stops the messages waiting to be spoken, and drops the one being made.
   */
  public clearTalk() {
    this._run++;
    this._held.clear();
    this._queue.stop();
  }

  /** The window finished playing the message, or dropped it. */
  public played(id: number) {
    this._held.delete(id);
  }

  /** The window reloaded, so the messages it held are gone. */
  public releaseHeld() {
    this._held.clear();
  }

  public setVolume(volume: number) {
    this._volume = volume;
  }

  public talk(
    chat: ChatEvent,
    settings: Profile["tts"],
    callback?: (res: {
      // Sent back with played() once the window is done with it
      id: number;
      data: GenerationResponse["buffer"];
      filters: Profile["tts"]["filters"];
      queueOptions: {
        gapTime: number;
        maxQueueLength: number;
      };
    }) => void,
    // Called when the audio can't be generated
    onError?: (error?: Error) => void,
  ) {
    this._volume = settings.filters.volume;
    this._queue.setQueueOptions({
      gapTime: settings.protection.cooldown,
      maxQueueLength: settings.protection.queue_length,
    });
    // It would be dropped, so it isn't checked
    if (this._queue.full()) return;
    const comment = this._comment(settings, chat);
    if (!this._valid(settings, chat, comment)) return;
    const text = this._parseText(settings, chat, comment);
    if (!this._speakable(text)) return;
    // A special user's own voice, else the page's
    const voice =
      settings.user_voices.find((u) => sameHandle(u.handle, chat.user.handle))
        ?.voice ?? settings.voice;
    // Skipped without taking a place in the queue
    if (this._pauseOf(this._engineOf(voice))) return;
    const run = this._run;
    this._queue.enqueue(async () => {
      // The window gets one message to play and the next one ready. The rest
      // wait here, where the queue length drops what's too many.
      const held = Math.min(2, settings.protection.queue_length);
      // Not Date.now(), so a clock change can't end the hold early or late
      const until = performance.now() + HOLD_TIMEOUT_MS;
      // shortcut: polls every 250 ms, wake it from played() if the gap is heard
      while (this._held.size >= held && run === this._run) {
        if (performance.now() >= until) {
          this._held.clear();
          break;
        }
        await delay(250);
      }
      if (run !== this._run) return;
      // Muted, a message isn't heard, and paid engines charge for it. The
      // first one still goes, to mute what the window plays. It takes as long
      // as if it were read, so a short mute doesn't use up the ones waiting.
      if (this._volume === 0 && this._sentVolume === 0) {
        return delay((text.length * READ_MS) / settings.filters.speed);
      }

      const res = await this.generateBuffer(text, voice, { live: true });
      // Cleared while it was being made
      if (run !== this._run) return;
      if (res.success) {
        const id = ++this._lastId;
        this._held.add(id);
        this._sentVolume = this._volume;
        callback?.({
          id,
          data: res.buffer,
          filters: { ...settings.filters, volume: this._volume },
          queueOptions: {
            gapTime: settings.protection.cooldown,
            maxQueueLength: settings.protection.queue_length,
          },
        });
      } else {
        // Logged by onError, once per notice, so a broken voice can't flood the log
        onError?.(res.error);
      }
    });
  }
}
