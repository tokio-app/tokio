import {
  GOAL_TRIGGER,
  STUDIO_MAX_LIST_ROWS,
  StudioElement,
  StudioElementOf,
  StudioItem,
  StudioListSource,
  StudioOverlay,
  Trigger,
} from "@/common/schemas";
import {
  AlertMediaShow,
  AlertTrigger,
  AppEvents,
  Platform,
  StudioListEntry,
  StudioNumbers,
  StudioReact,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import {
  fillStudioText,
  findStudioItem,
  formatError,
  goalValue,
  otherView,
  reactsToEvents,
  SAMPLE_NUMBERS,
  Samples,
  sentPicture,
  studioEventVariables,
  studioItems,
  testedItems,
  testPlays,
  triggersOf,
} from "@/common/util";
import { isBlank } from "@/helper/chat";
import { language } from "@/helper/i18n";
import { GiftStreaks } from "@/helper/streaks";
import { eventUser, matchesTrigger, streakOf } from "@/helper/triggers";
import Logger from "@/logger";
import { Service, ServiceResult } from "../shared";

// What an element that reacted shows until its next event: the event's values
// and its viewer, and the type of the trigger it matched
export type StudioKept = {
  trigger: AlertTrigger;
  values: TokioEventMap[AppEvents];
  picture: string;
  name: string;
};

// A Test's sample, until its element's seconds and exit are over
type Tested = { kept: StudioKept; until: number };

// What a react does when it plays, with the numbers its text reads
type Play = (numbers: () => StudioNumbers) => void;

// A react waiting for its item's delay. A match meanwhile changes what it
// plays, never when.
type Waiting = {
  timer: ReturnType<typeof setTimeout>;
  play: Play;
  numbers: () => StudioNumbers;
};

// A sound element's message
type Message = NonNullable<StudioElementOf<"sound">["tts"]>;

// Makes a message's audio with the event's values; skipped when it says
// nothing (the TTS block list, banned words)
export type StudioSpeaker = (
  tts: Message,
  values: TokioEventMap[AppEvents],
) => Promise<ServiceResult<Uint8Array> & { skipped?: boolean }>;

// A message being made, and the newest one waiting for it
type Saying = { next: { tts: Message; values: Values } | undefined };
type Values = TokioEventMap[AppEvents];

// The overlay's own map in one of the service's, made when missing
function mapOf<T>(maps: Map<string, Map<string, T>>, overlay: string) {
  let map = maps.get(overlay);
  if (!map) maps.set(overlay, (map = new Map()));
  return map;
}

// Whether the element or its group is hidden in this view of its overlay
function hiddenIn(overlay: StudioOverlay, id: string) {
  const found = findStudioItem(overlay, id);
  return !found || found.item.hidden || !!found.group?.hidden;
}

// Whether no page of the overlay draws the element, in either view
const unseen = (overlay: StudioOverlay, id: string) =>
  hiddenIn(overlay, id) &&
  (!overlay.both_views || hiddenIn(otherView(overlay), id));

/**
 * A text element's text: the live numbers, its overlay's counters, and the
 * event's values when it reacts (its triggers' variables read "" before its
 * first event).
 */
export function studioText(
  element: StudioElementOf<"text">,
  numbers: StudioNumbers,
  counters: Record<string, number>,
  values: TokioEventMap[AppEvents] | null,
) {
  return fillStudioText(element.text, {
    numbers,
    counters,
    values: reactsToEvents(element) ? values : null,
    variables: studioEventVariables(element),
    language: language(),
  });
}

// The viewer an event came from, as a viewer element shows them
const viewerOf = (payload: TokioEventMap[AppEvents]) => {
  const user = eventUser(payload);
  return {
    picture: user?.profilePictures[0] ?? "",
    name: user ? user.username || user.handle : "",
  };
};

// A Like event's likes, null for any other event
const likesOf = (payload: TokioEventMap[AppEvents]) =>
  typeof payload === "object" && payload !== null && "likeCount" in payload
    ? Math.max(0, payload.likeCount)
    : null;

// The sources main keeps for lists: the tops come from the history
type Kept = Exclude<StudioListSource, "gifters" | "giftsubs">;

const noLists = (): Record<Kept, StudioListEntry[]> => ({
  followers: [],
  gifts: [],
  chat: [],
});

/**
 * Plays Overlay Studio's elements that react to live events: it matches their
 * triggers, keeps each one's last event for its page, counts the overlays'
 * counters, watches their goals, and tells onReact.
 */
export class StudioService extends Service {
  // Each viewer's streak of a gift, see GiftStreaks
  private _streaks = new GiftStreaks();
  // The maps below go by overlay id, then element or group id (or counter
  // name): a duplicated overlay holds its source's element ids.
  // Likes toward each Like element's or group's next react
  private _likes = new Map<string, Map<string, number>>();
  // Each element's last event, until Tokio quits. A hidden layer's elements
  // react too, so the layer shows the latest when shown
  private _kept = new Map<string, Map<string, StudioKept>>();
  // Each element's Test sample while it shows: views come again on every
  // numbers push, and would show its last event at once
  private _tests = new Map<string, Map<string, Tested>>();
  // Each item's react waiting for its delay
  private _waiting = new Map<string, Map<string, Waiting>>();
  // Each counter's count this LIVE, by name
  private _counts = new Map<string, Map<string, number>>();
  // The goals reached this LIVE, by item, number and goal
  private _reached = new Map<string, Map<string, true>>();
  // This LIVE's newest followers, ended gift streaks and chat messages for
  // lists, newest first, one set for every overlay
  private _lists = noLists();
  private _onReact?: (overlay: string, react: StudioReact) => void;
  // Each sound element's message being made
  private _saying = new Map<string, Map<string, Saying>>();
  private _speak?: StudioSpeaker;
  private _connected: (overlay: string) => boolean = () => false;
  private _alertMedia?: (alertId: string) => Promise<AlertMediaShow | null>;
  private _onSpeechError?: (
    overlay: string,
    element: string,
    error?: string,
  ) => void;

  // One listener, init.ts, which sends it to the overlay's page
  public onReact(listener: (overlay: string, react: StudioReact) => void) {
    this._onReact = listener;
  }

  /**
   * What speaks sound elements' messages, and whether a page of an overlay
   * is connected: with none, nothing is made, so a paid engine isn't billed
   * for a stream nobody shows.
   */
  public setSpeaker(
    speak: StudioSpeaker,
    connected: (overlay: string) => boolean,
  ) {
    this._speak = speak;
    this._connected = connected;
  }

  /**
   * What an embedded alert's Test shows: the active profile's alert's image
   * or video, as its overlay page shows it, null when it has none.
   */
  public setAlertMedia(
    media: (alertId: string) => Promise<AlertMediaShow | null>,
  ) {
    this._alertMedia = media;
  }

  // One listener, init.ts, which warns: a message that couldn't be made
  public onSpeechError(
    listener: (overlay: string, element: string, error?: string) => void,
  ) {
    this._onSpeechError = listener;
  }

  /**
   * Counts the event in every counter its trigger matches, and reacts every
   * element and group one of whose triggers it sets off, after its delay. A
   * group keeps nothing, as it has no values to show. numbers is read only
   * when a text element reacts.
   */
  public handle<K extends AppEvents>(
    type: K,
    payload: TokioEventMap[K],
    overlays: readonly StudioOverlay[],
    numbers: () => StudioNumbers,
  ) {
    // Once per event, whichever elements it sets off
    const { added, total, values } = streakOf(this._streaks, type, payload);
    this._count(type, payload, overlays, added, total);
    this._list(type, payload, total);
    // Read once for the texts it reacts now; one that waited reads its own
    let read: StudioNumbers | undefined;
    let later = false;
    const now = () => (later ? numbers() : (read ??= numbers()));

    for (const overlay of overlays) {
      for (const item of studioItems(overlay)) {
        if (!reactsToEvents(item)) continue;
        // Goals never match an event
        const trigger = triggersOf(item).find(
          (t): t is Trigger =>
            t.type !== GOAL_TRIGGER &&
            matchesTrigger(t, type, payload, added, total),
        );
        if (!trigger) continue;
        if (!this._passes(overlay.id, item, trigger, payload)) continue;
        // On stream, a Like's react waits only while few others do
        const like = trigger.type === TOKIO_EVENTS.LIKE;
        if (item.kind === "group") {
          const react = like
            ? { element: item.id, like }
            : { element: item.id };
          this._schedule(overlay.id, item, now, false, () =>
            this._onReact?.(overlay.id, react),
          );
          continue;
        }
        const kept: StudioKept = {
          trigger: trigger.type,
          values,
          ...viewerOf(payload),
        };
        this._schedule(overlay.id, item, now, true, (read) => {
          this._tests.get(overlay.id)?.delete(item.id);
          mapOf(this._kept, overlay.id).set(item.id, kept);
          this._play(overlay, item, kept, read, like);
        });
      }
    }
    later = true;
  }

  /**
   * Reacts each item with a goal trigger whose number is at or past its
   * goal, once per LIVE, after its delay. It shows the item's last event
   * again, so a text's {username} doesn't empty. numbers are the LIVE's,
   * read once for the checks and again by each react when it plays.
   */
  public goals(
    overlays: readonly StudioOverlay[],
    numbers: () => StudioNumbers,
  ) {
    const now = numbers();
    for (const overlay of overlays) {
      const counts = this.counts(overlay);
      for (const item of studioItems(overlay)) {
        if (!reactsToEvents(item)) continue;
        // A message needs an event's values, which a goal has none of
        if (item.kind === "sound" && item.tts) continue;
        for (const trigger of triggersOf(item)) {
          if (trigger.type !== GOAL_TRIGGER) continue;
          const { number, goal } = trigger;
          if (goalValue(number, now, counts) < goal) continue;
          // A changed goal can be reached again
          const key = JSON.stringify([item.id, number, goal]);
          const reached = mapOf(this._reached, overlay.id);
          if (reached.has(key)) continue;
          reached.set(key, true);
          this._schedule(overlay.id, item, numbers, false, (read) =>
            item.kind === "group"
              ? this._onReact?.(overlay.id, { element: item.id })
              : this._play(overlay, item, this.kept(overlay.id, item), read),
          );
        }
      }
    }
  }

  /**
   * An alert's media shows: each embed of that alert that shows with it
   * comes in, for the seconds the media shows. Its own triggers and delay
   * play no part (the user's call).
   */
  public alertPlayed(
    alertId: string,
    seconds: number,
    overlays: readonly StudioOverlay[],
  ) {
    for (const overlay of overlays) {
      for (const item of studioItems(overlay)) {
        if (
          item.kind === "overlay" &&
          item.source?.type === "alert" &&
          item.source.id === alertId &&
          item.when === "event"
        ) {
          this._onReact?.(overlay.id, { element: item.id, seconds });
        }
      }
    }
  }

  /**
   * What an element shows from its last event, or from a Test while it
   * shows, none before its first or once the trigger type it matched is no
   * longer one of its triggers.
   */
  public kept(overlay: string, element: StudioElement): StudioKept | null {
    const types = triggersOf(element).map((t) => t.type);
    const tests = this._tests.get(overlay);
    const tested = tests?.get(element.id);
    if (tested) {
      const { kept, until } = tested;
      if (performance.now() < until && types.includes(kept.trigger)) {
        return kept;
      }
      tests!.delete(element.id);
    }
    const kept = this._kept.get(overlay)?.get(element.id);
    return kept && types.includes(kept.trigger) ? kept : null;
  }

  /**
   * Reacts every element and group of the overlay that reacts, once, after
   * its delay, with a sample of its first trigger's event (a goal's sends
   * none). Each element keeps its sample for its seconds and a second for
   * its exit (EXIT_MS, in the stage) from when it plays, unless a real event
   * comes first, then shows its real last event again. Samples come from
   * the profile's platforms. With `only`, an item's id, just that item (see
   * testedItems), a sound whatever its When (testPlays). The messages in
   * `spoken` are the editor's to make, which testSpeech sends.
   */
  public test(
    overlay: StudioOverlay,
    numbers: () => StudioNumbers,
    platforms: readonly Platform[],
    only?: string,
    spoken: readonly string[] = [],
  ) {
    // One sample per trigger and platform, so the elements one event sets
    // off show the same viewer, as a real event does: a follow alert's
    // picture and text
    const samples = new Samples(platforms);
    for (const item of testedItems(overlay, only)) {
      if (testPlays(item, only) && !spoken.includes(item.id))
        this._testItem(overlay, item, samples, numbers);
    }
  }

  /**
   * Sends a message the editor's Test made (base64) to the overlay's pages
   * after its element's delay, as a Test's own message plays: one synthesis
   * for the editor and the stream. Only while a page is connected.
   */
  public testSpeech(overlay: StudioOverlay, element: string, speech: string) {
    const item = findStudioItem(overlay, element)?.item;
    if (item?.kind !== "sound" || !this._connected(overlay.id)) return;
    // A message's react reads no numbers
    this._schedule(
      overlay.id,
      item,
      () => SAMPLE_NUMBERS,
      true,
      () => this._onReact?.(overlay.id, { element, speech }),
    );
  }

  /** The overlay's counters this LIVE, by name, 0 while not LIVE. */
  public counts(overlay: StudioOverlay): Record<string, number> {
    const counts = this._counts.get(overlay.id);
    return Object.fromEntries(
      overlay.counters.map((c) => [c.name, counts?.get(c.name) ?? 0]),
    );
  }

  /** A list's rows of this LIVE, newest first, empty while not LIVE. */
  public list(source: Kept): readonly StudioListEntry[] {
    return this._lists[source];
  }

  /**
   * A new LIVE: the counters start from 0, every goal can be reached again
   * and the lists empty.
   */
  public startLive() {
    this._counts.clear();
    this._reached.clear();
    this._lists = noLists();
  }

  /**
   * Forgets a removed overlay: what its elements kept, Test's samples, its
   * like counts, counters and goals, and the reacts waiting.
   */
  public forget(overlay: string) {
    this._tests.delete(overlay);
    this._kept.delete(overlay);
    this._likes.delete(overlay);
    this._counts.delete(overlay);
    this._reached.delete(overlay);
    for (const { timer } of this._waiting.get(overlay)?.values() ?? []) {
      clearTimeout(timer);
    }
    this._waiting.delete(overlay);
    this._saying.delete(overlay);
  }

  /**
   * The LIVE ended: forgets the gift streaks, as their ends may be missed,
   * the likes counted toward each Like element, the counters, the goals
   * reached, the lists and the reacts waiting. What the elements kept stays.
   */
  public clear() {
    this._lists = noLists();
    this._streaks.clear();
    this._likes.clear();
    this._counts.clear();
    this._reached.clear();
    for (const waiting of this._waiting.values()) {
      for (const { timer } of waiting.values()) clearTimeout(timer);
    }
    this._waiting.clear();
    this._saying.clear();
  }

  // Plays a react after the item's delay, at once without one. One already
  // waiting keeps its time (a busy chat would hold it back for good) and
  // takes this play if it `replaces`: one that keeps an event does, so the
  // newest shows. The numbers are read when it plays.
  private _schedule(
    overlay: string,
    item: StudioItem,
    numbers: () => StudioNumbers,
    replaces: boolean,
    play: Play,
  ) {
    const waiting = mapOf(this._waiting, overlay);
    const wait = waiting.get(item.id);
    if (wait) {
      if (replaces) Object.assign(wait, { play, numbers });
      return;
    }
    if (item.delay === 0) return play(numbers);
    const entry: Waiting = {
      play,
      numbers,
      timer: setTimeout(() => {
        waiting.delete(item.id);
        try {
          entry.play(entry.numbers);
        } catch (error) {
          Logger.error(
            `<Studio> Unable to react ${item.id} -- ${formatError(error)}`,
            this._logFile,
            error,
          );
        }
      }, item.delay * 1000),
    };
    waiting.set(item.id, entry);
  }

  // Adds the event to each counter whose trigger it matches: a gift its
  // gifts (without every_gift only a streak's end matches, where added is
  // just the last increment), a Like its likes, any other event 1
  private _count(
    type: AppEvents,
    payload: TokioEventMap[AppEvents],
    overlays: readonly StudioOverlay[],
    added: number,
    total: number,
  ) {
    for (const overlay of overlays) {
      for (const { name, trigger } of overlay.counters) {
        if (!matchesTrigger(trigger, type, payload, added, total)) continue;
        const counts = mapOf(this._counts, overlay.id);
        const adds =
          trigger.type === TOKIO_EVENTS.GIFT
            ? trigger.every_gift
              ? added
              : total
            : trigger.type === TOKIO_EVENTS.LIKE
              ? (likesOf(payload) ?? 0)
              : 1;
        counts.set(name, (counts.get(name) ?? 0) + adds);
      }
    }
  }

  // Puts the event on top of its list: a follow (one who follows again
  // only moves up, so unfollowing and following can't fill the list),
  // a gift streak once it ends, with its total, and a chat message with
  // words (one of emotes alone has none to show)
  private _list(
    type: AppEvents,
    payload: TokioEventMap[AppEvents],
    total: number,
  ) {
    const row = { ...viewerOf(payload), text: "", icon: "", value: null };
    let source: Kept;
    let entry: StudioListEntry;
    if (type === TOKIO_EVENTS.FOLLOW) {
      source = "followers";
      entry = row;
    } else if (
      type === TOKIO_EVENTS.GIFT &&
      typeof payload === "object" &&
      payload !== null &&
      "gift" in payload &&
      payload.gift.repeatEnd
    ) {
      source = "gifts";
      entry = { ...row, icon: payload.gift.image, value: total };
    } else if (
      type === TOKIO_EVENTS.CHAT &&
      typeof payload === "object" &&
      payload !== null &&
      "comment" in payload &&
      !isBlank(payload.comment.content)
    ) {
      source = "chat";
      entry = { ...row, text: payload.comment.content };
    } else {
      return;
    }
    const others =
      source === "followers"
        ? // By the name it shows: TikTok's picture links change
          this._lists.followers.filter((e) => e.name !== entry.name)
        : this._lists[source];
    this._lists[source] = [entry, ...others].slice(0, STUDIO_MAX_LIST_ROWS);
  }

  // Whether a matching item reacts: when the trigger it matched is a Like,
  // once the likes from every viewer pass another likes_every (the rest
  // count toward the next), at most once per event
  private _passes(
    overlay: string,
    { id, likes_every }: Pick<StudioElement, "id" | "likes_every">,
    trigger: Trigger,
    payload: TokioEventMap[AppEvents],
  ) {
    const likes = likesOf(payload);
    if (trigger.type !== TOKIO_EVENTS.LIKE || likes === null) return true;
    const counts = mapOf(this._likes, overlay);
    const sum = (counts.get(id) ?? 0) + likes;
    counts.set(id, sum % likes_every);
    return sum >= likes_every;
  }

  /**
   * Plays one item as Test does, after its delay: an element that reacts to
   * an event with a sample of its first trigger's, kept for its seconds and
   * a second for its exit; a group, a goal's element, or one that doesn't
   * react (a sound that plays always) with no values. A message without an
   * event to fill it plays nothing.
   */
  private _testItem(
    overlay: StudioOverlay,
    item: StudioItem,
    samples: Samples,
    numbers: () => StudioNumbers,
  ) {
    // An embedded alert shows its alert's media, whatever its When, at once
    // as its alert would: only in this overlay, never on the alert's own
    // page (the user's call)
    if (item.kind === "overlay" && item.source?.type === "alert") {
      const alertId = item.source.id;
      this._alertMedia?.(alertId)
        .then((media) => {
          if (!media) return;
          this._onReact?.(overlay.id, {
            element: item.id,
            seconds: media.duration,
            media,
          });
        })
        .catch((error: unknown) =>
          Logger.error(
            `<Studio> Unable to read alert ${alertId}'s media -- ${formatError(error)}`,
            this._logFile,
            error,
          ),
        );
      return;
    }
    const { trigger } = item;
    if (
      item.kind === "group" ||
      trigger.type === GOAL_TRIGGER ||
      !reactsToEvents(item)
    ) {
      if (item.kind === "sound" && item.tts) return;
      const react = { element: item.id };
      this._schedule(overlay.id, item, numbers, false, () =>
        this._onReact?.(overlay.id, react),
      );
      return;
    }
    const values = samples.of(trigger);
    const sample: StudioKept = {
      trigger: trigger.type,
      values,
      ...viewerOf(values),
    };
    this._schedule(overlay.id, item, numbers, true, (read) => {
      mapOf(this._tests, overlay.id).set(item.id, {
        kept: sample,
        until: performance.now() + (item.seconds + 1) * 1000,
      });
      this._play(overlay, item, sample, read);
    });
  }

  // Sends an element's react, marked when a Like set it off, or makes a
  // sound element's message, which reacts once it's made
  private _play(
    overlay: StudioOverlay,
    element: StudioElement,
    kept: StudioKept | null,
    numbers: () => StudioNumbers,
    like = false,
  ) {
    if (element.kind === "sound" && element.tts) {
      // A message needs an event's values: a goal's react has none. One no
      // page plays would still bill a paid voice.
      if (kept && !unseen(overlay, element.id)) {
        this._say(overlay.id, element.id, element.tts, kept.values);
      }
      return;
    }
    const react = this._react(overlay, element, kept, numbers);
    this._onReact?.(overlay.id, like ? { ...react, like } : react);
  }

  /**
   * Makes a sound element's message with the event's values and sends it in
   * a react, only while a page of the overlay is connected. One is made at a
   * time per element: one that comes meanwhile waits, the newest in place of
   * the last (the page plays them one after another). clear() and forget()
   * drop one being made.
   */
  private _say(overlay: string, id: string, tts: Message, values: Values) {
    const speak = this._speak;
    if (!speak || !this._connected(overlay)) return;
    const saying = mapOf(this._saying, overlay);
    const busy = saying.get(id);
    if (busy) {
      busy.next = { tts, values };
      return;
    }
    const slot: Saying = { next: { tts, values } };
    saying.set(id, slot);
    const current = () => this._saying.get(overlay)?.get(id) === slot;
    const run = async () => {
      for (let job = slot.next; job && current(); job = slot.next) {
        slot.next = undefined;
        const res: Awaited<ReturnType<StudioSpeaker>> = await speak(
          job.tts,
          job.values,
        ).catch((error: unknown) => ({
          success: false,
          error: formatError(error),
        }));
        if (!current()) return;
        if (res.success && res.data) {
          const speech = Buffer.from(res.data).toString("base64");
          this._onReact?.(overlay, { element: id, speech });
        } else if (!res.skipped) {
          this._onSpeechError?.(overlay, id, res.error);
        }
      }
      if (current()) this._saying.get(overlay)?.delete(id);
    };
    run().catch((error: unknown) => {
      if (current()) this._saying.get(overlay)?.delete(id);
      Logger.error(
        `<Studio> Unable to speak ${id} -- ${formatError(error)}`,
        this._logFile,
        error,
      );
    });
  }

  private _react(
    overlay: StudioOverlay,
    element: StudioElement,
    kept: StudioKept | null,
    numbers: () => StudioNumbers,
  ): StudioReact {
    const { id } = element;
    const values = kept?.values ?? null;
    if (element.kind === "text") {
      const counters = this.counts(overlay);
      const text = studioText(element, numbers(), counters, values);
      return { element: id, text };
    }
    if (element.kind === "viewer") {
      return {
        element: id,
        picture: kept?.picture ?? "",
        name: kept?.name ?? "",
      };
    }
    if (
      (element.kind === "gift" && element.gift === null) ||
      (element.kind === "emote" && element.emote === null)
    ) {
      return { element: id, picture: sentPicture(element, values) };
    }
    return { element: id };
  }
}
