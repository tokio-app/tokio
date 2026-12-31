import {
  GOAL_TRIGGER,
  STUDIO_MAX_LIST_ROWS,
  StudioAlertSource,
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
  StudioTurn,
  StudioTurnAnswer,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import {
  fillStudioText,
  findStudioItem,
  formatError,
  goalValue,
  otherView,
  pickedAlert,
  playsSound,
  reactsToEvents,
  Samples,
  sentPicture,
  studioDelay,
  studioEventVariables,
  studioGroups,
  studioItems,
  testedItems,
  testPlays,
  triggersOf,
} from "@/common/util";
import { isBlank } from "@/helper/chat";
import { language } from "@/helper/i18n";
import { likesOf } from "@/helper/likes";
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

// What a react does when it plays, with the numbers its text reads, and the
// turn it takes on the page
type Play = (numbers: () => StudioNumbers, turn?: StudioTurn) => void;

// An item an event sets off, and what plays its react
type Reacting = { item: StudioItem; play: Play };

// A react waiting for its item's delay
type Waiting = {
  item: string;
  // A Test's, which the item's next one ends
  test: boolean;
  timer: ReturnType<typeof setTimeout>;
};

// A sound element's message
type Message = NonNullable<StudioElementOf<"sound">["tts"]>;

// How long the pages have to say whether they take a pop-up's turn, before
// its message is made all the same: one opened before an update never does
const ANSWER_MS = 500;
// How long a pop-up's message waits for its turn since a page last said it
// does: the page says it again every minute (WAITS_SECONDS, in the stage),
// unless it's closed or loads again. A page in the background can be late.
const WAITS_MS = 180_000;

// Makes a message's audio with the event's values; skipped when it says
// nothing (the TTS block list, banned words)
export type StudioSpeaker = (
  tts: Message,
  values: TokioEventMap[AppEvents],
) => Promise<ServiceResult<Uint8Array> & { skipped?: boolean }>;

// A message to make: with a turn it plays with its pop-up
type Job = { tts: Message; values: Values; turn?: StudioTurn };
// The messages waiting for the one being made: one for each turn, and else
// only the newest
type Saying = { next: Job[] };
// A pop-up's message, until the pop-up is next in line on a page. Dropped by
// one, another may still take it.
type Asked = {
  make: () => void;
  dropped: boolean;
  timer: ReturnType<typeof setTimeout>;
};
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

// Whether no page of the overlay plays the sound element, in either view
const unheard = (overlay: StudioOverlay, id: string) =>
  (overlay.both_views ? [overlay, otherView(overlay)] : [overlay]).every(
    (view) => !playsSound(view) || hiddenIn(view, id),
  );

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
  // Likes toward the next react of every element and group that reacts every
  // so many, by that number: one added mid-LIVE reacts with the others
  private _likes = new Map<string, Map<string, number>>();
  // Each element's last event, until Tokio quits. A hidden layer's elements
  // react too, so the layer shows the latest when shown
  private _kept = new Map<string, Map<string, StudioKept>>();
  // Each element's Test sample while it shows: views come again on every
  // numbers push, and would show its last event at once
  private _tests = new Map<string, Map<string, Tested>>();
  // When each overlay's last Test sample is over, and what says so
  private _testEnds = new Map<
    string,
    { at: number; timer: ReturnType<typeof setTimeout> }
  >();
  private _onTestEnd?: (overlay: string) => void;
  // The reacts waiting for their item's delay
  private _waiting = new Map<string, Set<Waiting>>();
  // Numbers what comes in together, for its turn. From the clock, so a page
  // still open from before a restart never sees one twice.
  private _set = Date.now();
  // Each counter's count this LIVE, by name
  private _counts = new Map<string, Map<string, number>>();
  // The goals reached this LIVE, by item, number and goal
  private _reached = new Map<string, Map<string, true>>();
  // From startLive to clear
  private _live = false;
  // This LIVE's newest followers, ended gift streaks and chat messages for
  // lists, newest first, one set for every overlay
  private _lists = noLists();
  private _onReact?: (overlay: string, react: StudioReact) => void;
  // Each sound element's message being made
  private _saying = new Map<string, Map<string, Saying>>();
  // The pop-ups' messages waiting for their turn on a page, by sound and turn
  private _asked = new Map<string, Map<string, Asked>>();
  private _speak?: StudioSpeaker;
  private _connected: (overlay: string) => boolean = () => false;
  private _alertMedia?: (
    source: StudioAlertSource,
  ) => Promise<AlertMediaShow | null>;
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
    media: (source: StudioAlertSource) => Promise<AlertMediaShow | null>,
  ) {
    this._alertMedia = media;
  }

  // One listener, init.ts, which draws the overlay again: its Test's samples
  // are over, and a text that moves on an event would keep them
  public onTestEnd(listener: (overlay: string) => void) {
    this._onTestEnd = listener;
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
      const passes = this._likesPass(overlay, payload);
      const reacting: Reacting[] = [];
      for (const item of studioItems(overlay)) {
        if (!reactsToEvents(item)) continue;
        // Goals never match an event
        const trigger = triggersOf(item).find(
          (t): t is Trigger =>
            t.type !== GOAL_TRIGGER &&
            matchesTrigger(t, type, payload, added, total),
        );
        if (!trigger) continue;
        // On stream, a Like's react waits only while few others do
        const like = trigger.type === TOKIO_EVENTS.LIKE;
        if (like && !passes(item)) continue;
        if (item.kind === "group") {
          reacting.push({
            item,
            play: (_, turn) => this._send(overlay, item, like, turn),
          });
          continue;
        }
        const kept: StudioKept = {
          trigger: trigger.type,
          values,
          ...viewerOf(payload),
        };
        reacting.push({
          item,
          play: (read, turn) => {
            this._tests.get(overlay.id)?.delete(item.id);
            mapOf(this._kept, overlay.id).set(item.id, kept);
            this._play(overlay, item, kept, read, like, turn);
          },
        });
      }
      this._playAll(overlay, reacting, now);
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
      const reacting: Reacting[] = [];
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
          reacting.push({
            item,
            play: (read, turn) =>
              item.kind === "group"
                ? this._send(overlay, item, false, turn)
                : this._play(
                    overlay,
                    item,
                    this.kept(overlay.id, item),
                    read,
                    false,
                    turn,
                  ),
          });
        }
      }
      this._playAll(overlay, reacting, numbers);
    }
  }

  /**
   * An alert of the profile's (its file) shows its media: each embed that
   * shows that alert in it, and shows with it, comes in for the seconds the
   * media shows. Its own triggers and delay play no part (the user's call).
   */
  public alertPlayed(
    alertId: string,
    seconds: number,
    overlays: readonly StudioOverlay[],
    profile: string,
  ) {
    for (const overlay of overlays) {
      for (const item of studioItems(overlay)) {
        if (
          item.kind === "overlay" &&
          item.source?.type === "alert" &&
          pickedAlert(item.source, profile) === alertId &&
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
    const reacting: Reacting[] = [];
    for (const item of testedItems(overlay, only)) {
      if (!testPlays(item, only) || spoken.includes(item.id)) continue;
      const tested = this._testItem(overlay, item, samples);
      if (tested) reacting.push(tested);
    }
    this._playAll(overlay, reacting, numbers, true);
  }

  /**
   * Sends a message the editor's Test made (base64) to the overlay's pages
   * after its element's delay, as a Test's own message plays: one synthesis
   * for the editor and the stream. Only while a page is connected.
   */
  public testSpeech(overlay: StudioOverlay, element: string, speech: string) {
    const { item, group } = findStudioItem(overlay, element) ?? {};
    if (item?.kind !== "sound" || !this._connected(overlay.id)) return;
    this._schedule(overlay.id, item.id, studioDelay(item, group), true, () =>
      this._onReact?.(overlay.id, { element, speech }),
    );
  }

  /** The overlay's counters this LIVE, by name, 0 while not LIVE. */
  public counts(overlay: StudioOverlay): Record<string, number> {
    const counts = this._counts.get(overlay.id);
    return Object.fromEntries(
      overlay.counters.map((c) => [c.name, counts?.get(c.name) ?? 0]),
    );
  }

  /**
   * An overlay was saved: a counter with a new name keeps its count, and the
   * goals it reached stay reached.
   */
  public renameCounters(before: StudioOverlay, after: StudioOverlay) {
    if (before.counters.length !== after.counters.length) return;
    const named = (overlay: StudioOverlay, name: string) =>
      overlay.counters.some((c) => c.name === name);
    after.counters.forEach(({ name }, index) => {
      const old = before.counters[index].name;
      if (named(after, old) || named(before, name)) return;
      const counts = this._counts.get(after.id);
      const count = counts?.get(old);
      if (counts && count !== undefined) {
        counts.delete(old);
        counts.set(name, (counts.get(name) ?? 0) + count);
      }
      const reached = this._reached.get(after.id);
      for (const key of Array.from(reached?.keys() ?? [])) {
        const [item, number, goal] = JSON.parse(key);
        if (number !== old) continue;
        reached?.set(JSON.stringify([item, name, goal]), true);
      }
    });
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
    this._live = true;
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
    clearTimeout(this._testEnds.get(overlay)?.timer);
    this._testEnds.delete(overlay);
    this._kept.delete(overlay);
    this._likes.delete(overlay);
    this._counts.delete(overlay);
    this._reached.delete(overlay);
    for (const { timer } of this._waiting.get(overlay) ?? []) {
      clearTimeout(timer);
    }
    this._waiting.delete(overlay);
    this._forgetAsked(overlay);
    this._saying.delete(overlay);
  }

  /**
   * Forgets what every element last showed: another profile's viewers don't
   * show in this one's LIVEs. With a trigger, only what that event left, as
   * a song that ended.
   */
  public forgetEvents(trigger?: AlertTrigger) {
    if (trigger === undefined) return this._kept.clear();
    for (const kept of this._kept.values()) {
      for (const [id, event] of kept) {
        if (event.trigger === trigger) kept.delete(id);
      }
    }
  }

  /**
   * The LIVE ended: forgets the gift streaks, as their ends may be missed,
   * the likes counted toward each Like element, the counters, the goals
   * reached, the lists and the reacts waiting. What the elements kept stays.
   */
  public clear() {
    this._live = false;
    for (const overlay of this._asked.keys()) this._forgetAsked(overlay);
    this._lists = noLists();
    this._streaks.clear();
    this._likes.clear();
    this._counts.clear();
    this._reached.clear();
    for (const waiting of this._waiting.values()) {
      for (const { timer } of waiting) clearTimeout(timer);
    }
    this._waiting.clear();
    this._saying.clear();
  }

  /**
   * Plays what one event set off, each after its delay, and marks what takes
   * its turn together: a group with its elements, and the elements outside
   * groups. A turn holds what comes in for the event, the sounds that go
   * with it, and what moves inside a group that comes in.
   */
  private _playAll(
    overlay: StudioOverlay,
    reacting: readonly Reacting[],
    numbers: () => StudioNumbers,
    test = false,
  ) {
    if (reacting.length === 0) return;
    const set = ++this._set;
    const groups = studioGroups(overlay);
    const setOff = new Set(reacting.map(({ item }) => item.id));
    const planned = reacting.map(({ item, play }) => {
      const group = groups.get(item.id);
      const comes = group && setOff.has(group.id) ? group : undefined;
      return {
        item,
        play,
        delay: studioDelay(item, comes),
        unit: item.kind === "group" ? item.id : (group?.id ?? ""),
        inside: comes?.when === "event",
      };
    });
    const turns = new Map<string, StudioTurn["items"]>();
    for (const { item, delay, unit } of planned) {
      if (item.when !== "event" || item.kind === "sound") continue;
      turns.set(unit, { ...turns.get(unit), [item.id]: delay });
    }
    for (const { item, play, delay, unit, inside } of planned) {
      const items = turns.get(unit);
      const turn: StudioTurn | undefined =
        items && (item.when === "event" || inside)
          ? { id: `${set}:${unit}`, items, delay, ...(test && { test }) }
          : undefined;
      this._schedule(overlay.id, item.id, delay, test, () =>
        play(numbers, turn),
      );
    }
  }

  // Runs a react's play after its delay, at once without one, and on its
  // own: an event that comes meanwhile waits for itself. A Test ends the
  // item's last one still waiting.
  private _schedule(
    overlay: string,
    item: string,
    delay: number,
    test: boolean,
    play: () => void,
  ) {
    let waiting = this._waiting.get(overlay);
    if (test) {
      for (const entry of waiting ?? []) {
        if (!entry.test || entry.item !== item) continue;
        clearTimeout(entry.timer);
        waiting?.delete(entry);
      }
    }
    if (delay === 0) return play();
    if (!waiting) this._waiting.set(overlay, (waiting = new Set()));
    const entries = waiting;
    const entry: Waiting = {
      item,
      test,
      timer: setTimeout(() => {
        entries.delete(entry);
        try {
          play();
        } catch (error) {
          Logger.error(
            `<Studio> Unable to react ${item} -- ${formatError(error)}`,
            this._logFile,
            error,
          );
        }
      }, delay * 1000),
    };
    entries.add(entry);
  }

  // Sends an item's react with no values: a group's, or a sound's
  private _send(
    overlay: StudioOverlay,
    { id }: StudioItem,
    like: boolean,
    turn?: StudioTurn,
  ) {
    this._onReact?.(overlay.id, {
      element: id,
      ...(like && { like }),
      ...(turn && { turn }),
    });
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
    // A song can change while not LIVE, when counters read 0
    if (type === TOKIO_EVENTS.MUSIC_CHANGE && !this._live) return;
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

  // Whether an item set off by this Like reacts: once the likes from every
  // viewer pass another likes_every (the rest count toward the next), at
  // most once per event. Those with the same number react together.
  private _likesPass(
    overlay: StudioOverlay,
    payload: TokioEventMap[AppEvents],
  ) {
    const likes = likesOf(payload);
    const passed = new Map<number, boolean>();
    return ({ likes_every }: Pick<StudioItem, "likes_every">) => {
      if (likes === null) return true;
      let passes = passed.get(likes_every);
      if (passes === undefined) {
        const counts = mapOf(this._likes, overlay.id);
        const key = String(likes_every);
        const sum = (counts.get(key) ?? 0) + likes;
        counts.set(key, sum % likes_every);
        passes = sum >= likes_every;
        passed.set(likes_every, passes);
      }
      return passes;
    };
  }

  /**
   * What plays one item as Test does: an element that reacts to an event
   * with a sample of its first trigger's, kept while it or its group shows
   * and a second for its exit; a group, a goal's element, or one that
   * doesn't react (a sound that plays always) with no values. None for a
   * message without an event to fill it, and for an embedded alert, which
   * plays here.
   */
  private _testItem(
    overlay: StudioOverlay,
    item: StudioItem,
    samples: Samples,
  ): Reacting | undefined {
    // An embedded alert shows its alert's media, whatever its When, at once
    // as its alert would: only in this overlay, never on the alert's own
    // page (the user's call)
    if (item.kind === "overlay" && item.source?.type === "alert") {
      this._alertMedia?.(item.source)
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
            `<Studio> Unable to read the media of embedded alert ${item.id} -- ${formatError(error)}`,
            this._logFile,
            error,
          ),
        );
      return undefined;
    }
    const { trigger } = item;
    if (
      item.kind === "group" ||
      trigger.type === GOAL_TRIGGER ||
      !reactsToEvents(item)
    ) {
      if (item.kind === "sound" && item.tts) return undefined;
      return {
        item,
        play: (_, turn) => this._send(overlay, item, false, turn),
      };
    }
    const values = samples.of(trigger);
    const sample: StudioKept = {
      trigger: trigger.type,
      values,
      ...viewerOf(values),
    };
    const { group } = findStudioItem(overlay, item.id) ?? {};
    const seconds =
      group?.when === "event"
        ? Math.max(item.seconds, group.seconds)
        : item.seconds;
    return {
      item,
      play: (read, turn) => {
        const shown = (seconds + 1) * 1000;
        mapOf(this._tests, overlay.id).set(item.id, {
          kept: sample,
          until: performance.now() + shown,
        });
        this._endTest(overlay.id, shown);
        this._play(overlay, item, sample, read, false, turn);
      },
    };
  }

  // Says the overlay's Test is over once its last sample is: nothing else
  // would draw the real event again
  private _endTest(overlay: string, shown: number) {
    const at = performance.now() + shown;
    const last = this._testEnds.get(overlay);
    if (last && last.at > at) return;
    clearTimeout(last?.timer);
    // Past its end, or the view would still hold the sample
    const timer = setTimeout(() => {
      this._testEnds.delete(overlay);
      this._onTestEnd?.(overlay);
    }, shown + 50);
    timer.unref();
    this._testEnds.set(overlay, { at, timer });
  }

  // Sends an element's react, marked when a Like set it off, or makes a
  // sound element's message, which reacts once it's made
  private _play(
    overlay: StudioOverlay,
    element: StudioElement,
    kept: StudioKept | null,
    numbers: () => StudioNumbers,
    like: boolean,
    turn?: StudioTurn,
  ) {
    if (element.kind === "sound" && element.tts) {
      // A message needs an event's values: a goal's react has none. One no
      // page plays would still bill a paid voice.
      if (kept && !unheard(overlay, element.id)) {
        const job = { tts: element.tts, values: kept.values, turn };
        if (turn) this._ask(overlay.id, element.id, job, turn, like);
        else this._say(overlay.id, element.id, job);
      }
      return;
    }
    this._onReact?.(overlay.id, {
      ...this._react(overlay, element, kept, numbers),
      ...(like && { like }),
      ...(turn && { turn }),
    });
  }

  /**
   * Asks the pages whether they play a pop-up's message, and makes it once
   * one does, when the pop-up is next in line there: a paid voice would bill
   * what nobody hears of the pop-ups a page drops, or never gets to.
   */
  private _ask(
    overlay: string,
    id: string,
    job: Job,
    turn: StudioTurn,
    like: boolean,
  ) {
    if (!this._speak || !this._connected(overlay)) return;
    const asked = mapOf(this._asked, overlay);
    const key = `${id} ${turn.id}`;
    const entry: Asked = {
      make: () => {
        clearTimeout(entry.timer);
        asked.delete(key);
        this._say(overlay, id, job);
      },
      dropped: false,
      timer: setTimeout(() => {
        if (entry.dropped) asked.delete(key);
        else entry.make();
      }, ANSWER_MS),
    };
    asked.set(key, entry);
    this._onReact?.(overlay, {
      element: id,
      message: true,
      ...(like && { like }),
      turn,
    });
  }

  /** A page's answer to _ask. */
  public answered(overlay: string, { element, turn, taken }: StudioTurnAnswer) {
    const entry = this._asked.get(overlay)?.get(`${element} ${turn}`);
    if (!entry) return;
    if (taken === "waits") {
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        this._asked.get(overlay)?.delete(`${element} ${turn}`);
      }, WAITS_MS);
    } else if (taken) entry.make();
    else entry.dropped = true;
  }

  private _forgetAsked(overlay: string) {
    for (const { timer } of this._asked.get(overlay)?.values() ?? []) {
      clearTimeout(timer);
    }
    this._asked.delete(overlay);
  }

  /**
   * Makes a sound element's message with the event's values and sends it in
   * a react, only while a page of the overlay is connected. One is made at a
   * time per element. One that comes meanwhile waits: each pop-up's, and else
   * only the newest (the page plays them one after another). clear() and
   * forget() drop one being made.
   */
  private _say(overlay: string, id: string, job: Job) {
    const speak = this._speak;
    if (!speak || !this._connected(overlay)) return;
    const saying = mapOf(this._saying, overlay);
    const busy = saying.get(id);
    if (busy) {
      if (!job.turn) busy.next = busy.next.filter((j) => j.turn);
      busy.next.push(job);
      return;
    }
    const slot: Saying = { next: [job] };
    saying.set(id, slot);
    const current = () => this._saying.get(overlay)?.get(id) === slot;
    const run = async () => {
      for (let job; current() && (job = slot.next.shift());) {
        const { tts, values, turn } = job;
        const res: Awaited<ReturnType<StudioSpeaker>> = await speak(
          tts,
          values,
        ).catch((error: unknown) => ({
          success: false,
          error: formatError(error),
        }));
        if (!current()) return;
        if (res.success && res.data) {
          const speech = Buffer.from(res.data).toString("base64");
          this._onReact?.(overlay, {
            element: id,
            speech,
            ...(turn && { turn }),
          });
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
