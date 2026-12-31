import { MessageKey } from "@/common/i18n";
import {
  AlertMedia,
  AlertSound,
  AlertTts,
  Profile,
  STUDIO_MAX_ELEMENTS,
  STUDIO_MAX_GROUPS,
  STUDIO_SIZES,
  STUDIO_TEXT_MAX_LENGTH,
  StudioAlertSource,
  StudioElement,
  StudioElementKind,
  StudioCrop,
  StudioGroup,
  StudioItem,
  StudioOverlay,
  StudioSize,
  StudioSource,
} from "@/common/schemas";
import { pollsView, samplePollRun } from "@/common/polls/view";
import { Stage } from "@/common/studio/stage";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  OverlayApp,
  Platform,
  StudioReact,
} from "@/common/types";
import {
  alertName,
  defaultProfile,
  gameLook,
  gameOverlayRows,
  getAlertOverlayURL,
  getGameOverlayURL,
  getMediaPreviewURL,
  getOverlayURL,
  getPicturePreviewURL,
  getSoundPreviewURL,
  getStudioOverlayURL,
  installedId,
  inView,
  isAlertEmbed,
  mediaKind,
  newStudioElement,
  newStudioGroup,
  OTHER_SIZE,
  otherView,
  pickedAlert,
  reactsToEvents,
  resized,
  sampleCounts,
  samplePlatform,
  sampleDeps,
  sampleReact,
  Samples,
  settleViews,
  studioCameraPath,
  studioDelay,
  studioElements,
  studioView,
  testable,
  findStudioItem,
  testedItems,
  testPlays,
  POLLS_PATH,
  TIMER_PATH,
  withSource,
} from "@/common/util";
import {
  BackButton,
  Btn,
  CopyButton,
  EmptyState,
  MediaPicker,
  Page,
  Section,
  ServerOffNotice,
  SoundPicker,
  Spinner,
  Tabs,
} from "@/components";
import {
  flushSettings,
  useAlertTest,
  useAutosave,
  useIpcListener,
  useIpcRequest,
} from "@/hooks";
import { accepts, ttsDefaultsOf } from "@/pages/Alerts/helper";
import { useTriggerChoices } from "@/pages/Alerts/useTriggerChoices";
import { capitalize } from "@/helper/format";
import { useTimerPush } from "@/pages/CountdownTimer/helper";
import { postToPreviews } from "@/pages/Overlays/helper";
import { newOverlayName, sizeText } from "@/pages/Studio/helper";
import { ViewLinkIcon } from "@/pages/Studio/ViewLinkIcon";
import toolsStyles from "@/pages/Tools/tools.module.css";
import { PlatformsContext } from "@/context/platforms";
import { useLanguage, useT } from "@/ui/i18n";
import { useParams } from "@tanstack/react-router";
import {
  SetStateAction,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { IconType } from "react-icons";
import {
  LuRectangleHorizontal,
  LuRectangleVertical,
  LuRedo2,
  LuUndo2,
} from "react-icons/lu";
import { PiShootingStarThin } from "react-icons/pi";
import { ElementSettings } from "./ElementSettings";
import { AlertTest, Embed } from "./Embed";
import {
  AddedKind,
  alignEach,
  alignTo,
  Box,
  embedRows,
  extent,
  flipInFrame,
  gameName,
  groupElements,
  groupFrame,
  reframe,
  spaceEvenly,
  Turned,
  elementName,
  kindName,
  messageTriggers,
  mapElements,
  moveElement,
  moveItem,
  moveItems,
  onEventOf,
  Point,
  pictureSource,
  recrop,
  recropOther,
  fitText,
  stepElement,
  whenText,
  WHOLE,
  withoutFile,
  withSound,
  Words,
} from "./helper";
import * as clipboard from "./clipboard";
import { GroupSettings } from "./GroupSettings";
import { ElementFlags, GroupFlags, LayersPanel } from "./LayersPanel";
import { MultiSettings } from "./MultiSettings";
import { OverlayPicker } from "./OverlayPicker";
import { OverlaySettings } from "./OverlaySettings";
import { StudioStage } from "./StudioStage";
import styles from "./studioeditor.module.css";
import { useHistory } from "./useHistory";

// Numbers the media and sound browses and downloads, and Test's messages,
// kept while the page is away so a request made on its return can't get an
// older one's number, as on the Alerts page
let requests = 0;

// What Test's spoken messages are named, so the field previews' replies
// (useAlertTest's) never match
const TEST_SPEECH = "studio-test:";

// The bytes as base64, as a react's speech carries them
function base64(data: Uint8Array) {
  let text = "";
  for (const byte of data) text += String.fromCharCode(byte);
  return btoa(text);
}

// A text's fields that change how much room its words take
const WORDS = [
  "text",
  "font",
  "size",
  "bold",
  "italic",
  "caps",
  "letter_spacing",
  "line_height",
] as const;

// The canvas bar's switch between an overlay's two views
const VIEW_TABS: { value: StudioSize; label: MessageKey; Icon: IconType }[] = [
  {
    value: "portrait",
    label: "studio.settings.portrait",
    Icon: LuRectangleVertical,
  },
  {
    value: "landscape",
    label: "studio.settings.landscape",
    Icon: LuRectangleHorizontal,
  },
];
// The header's copy with both views, of the view shown
const COPY_VIEW_URL: Record<StudioSize, MessageKey> = {
  portrait: "studio.copyUrlPortrait",
  landscape: "studio.copyUrlLandscape",
};

// Fields typed in, which keep their own Ctrl+Z. Number fields take the
// editor's, like checkboxes, radios and sliders.
const TEXT_FIELDS =
  "textarea, input:not([type=number]):not([type=checkbox]):not([type=radio]):not([type=range])";
// And their own copy, cut and paste, number fields too
const TYPED_FIELDS =
  "textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])";

/**
 * An Overlay Studio overlay's editor: its groups and elements, the
 * canvas, and the selection's settings (the overlay's, with none). It opens
 * once main's list holds the overlay.
 */
export function StudioEditor() {
  const t = useT();
  const { id } = useParams({ from: "/studio/$id" });
  const [overlays, setOverlays] = useState<StudioOverlay[]>();

  useIpcRequest(APP_EVENTS.GET_STUDIO);

  // Failures still carry what main holds
  useIpcListener(APP_EVENTS_RESPONSE.STUDIO, (res) => {
    if (res?.data) setOverlays(res.data);
  });

  const saved = overlays?.find((overlay) => overlay.id === id);

  return (
    <Page width="full">
      <div className={styles.frame}>
        {saved ? (
          <Editor key={saved.id} saved={saved} />
        ) : (
          // The header until it comes, so the page can go back
          <Section
            icon={<BackButton to="/studio" title={t("studio.back")} />}
            title={t("nav.studio")}
          >
            {overlays ? (
              <EmptyState>{t("studio.editor.gone")}</EmptyState>
            ) : (
              <div className={toolsStyles.loading}>
                <Spinner size={20} />
              </div>
            )}
          </Section>
        )}
      </div>
    </Page>
  );
}

function Editor({ saved }: { saved: StudioOverlay }) {
  const t = useT();
  const language = useLanguage();
  // As saved: its first view's boxes, and the other's in each item's other
  const [stored, setSaved, , outside] = useAutosave(saved, (changed) =>
    window.api.emit(APP_EVENTS.SAVE_STUDIO_OVERLAY, { overlay: changed }),
  );
  // The selected groups' and elements' ids, in the order they were picked
  const [selected, setSelected] = useState<string[]>([]);
  // The one selected, null for none or several
  const single = selected.length === 1 ? selected[0] : null;
  // Every change below goes in the history, but folding a group. It keeps
  // the overlay as saved, so Undo and Redo work across views.
  const history = useHistory(stored, setSaved, selected.join(" "), outside);
  // The canvas shown of an overlay with both views: not saved, not a step
  const [shown, setShown] = useState<StudioSize>(saved.size);
  const showing = stored.both_views ? shown : stored.size;
  // The overlay as the view shown has it, which everything below reads and
  // changes: a plain overlay on that canvas
  const overlay = useMemo(() => inView(stored, showing), [stored, showing]);
  // A change to it, an updater or a whole value, saved swapped back. Swapped
  // by the saved size: the change's own is already the view's, so inView
  // would give it back unswapped. Laid out where the other view has no box
  // yet (a new element), or none kept with one view (a paste).
  const setOverlay = (update: SetStateAction<StudioOverlay>) =>
    history.change((o) => {
      const swap = o.both_views && showing !== o.size;
      const seen = swap ? otherView(o) : o;
      const next = typeof update === "function" ? update(seen) : update;
      return settleViews(swap ? otherView(next) : next);
    });
  const [installed, setInstalled] = useState<OverlayApp[]>([]);
  const [profile, setProfile] = useState<
    Pick<Profile, "alerts" | "games" | "polls" | "tts"> & { file: string }
  >();
  // The trigger pickers follow the active profile's, though overlays are
  // every profile's
  const [platforms, setPlatforms] = useState<Platform[]>(["tiktok"]);
  const { giftChoices, emoteChoices, emotes, setEmotes } = useTriggerChoices();
  // A new one per Test, so its samples are fresh, and for other platforms
  const [samples, setSamples] = useState(() => new Samples(platforms));
  // The element whose image or video is being picked
  const [mediaFor, setMediaFor] = useState<string | null>(null);
  // The sound element whose sound or message is being picked
  const [soundFor, setSoundFor] = useState<string | null>(null);
  // The element whose overlay is being picked, a null id for a new one, which
  // is only added once it has an overlay
  const [overlayFor, setOverlayFor] = useState<{ id: string | null } | null>(
    null,
  );
  // The web page just added, whose URL field takes the focus. Picked again,
  // it doesn't: the focus stays on its row or the canvas.
  const [typeURL, setTypeURL] = useState<string | null>(null);
  // A sound's preview, in its fields and its picker
  const soundTest = useAlertTest();
  // Width and height change together, in the fields and on the canvas, for
  // every element and group until the editor closes
  const [linked, setLinked] = useState(false);
  // The picture element being cropped on the canvas
  const [cropping, setCropping] = useState<string | null>(null);
  // Elements waiting for main to save a browsed or downloaded file, and the
  // newest request applied to each, as on the Alerts page
  const asked = useRef(new Set<string>());
  const applied = useRef(new Map<string, number>());
  // Test's messages waiting for main to speak them, by test id: a reply
  // answers only its own request, so the last Test's never plays
  const speaking = useRef(
    new Map<
      string,
      { request: number; done: (speech: string | null) => void }
    >(),
  );
  const stage = useRef<Stage | null>(null);
  // What each item's last Test still has to play after its delay, by id
  const delayed = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The embedded alerts whose media a Test shows now, by element id
  const [alertTests, setAlertTests] = useState(
    () => new Map<string, AlertTest>(),
  );
  const alertTestKey = useRef(0);
  // The action each game's overlay lit last, by element id
  const [gameRuns, setGameRuns] = useState(
    () => new Map<string, { id: string }>(),
  );
  // A text whose words its settings just changed: the canvas grows its box
  // to them once it has drawn them
  const fitting = useRef<string | null>(null);
  // The selected text's words, as the canvas measured them
  const [words, setWords] = useState<Words | null>(null);

  useIpcRequest(APP_EVENTS.GET_OVERLAYS);
  useIpcRequest(APP_EVENTS.GET_PROFILE);
  const timer = useTimerPush();

  useIpcListener(APP_EVENTS_RESPONSE.GET_OVERLAYS, (res) => {
    if (res?.success && res.data) setInstalled(res.data);
  });

  // Every reply, which is how a profile switch shows
  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, (res) => {
    if (!res?.success || !res.profile) return;
    setEmotes(res.profile.emotes);
    setProfile({
      alerts: res.profile.alerts,
      games: res.profile.games,
      polls: res.profile.polls,
      tts: res.profile.tts,
      file: res.file ?? "",
    });
    const next = res.profile.platforms;
    if (next.join() !== platforms.join()) {
      setPlatforms(next);
      setSamples(new Samples(next));
    }
  });

  const setItems = (change: (items: StudioItem[]) => StudioItem[]) =>
    setOverlay((o) => ({ ...o, items: change(o.items) }));

  const changeGroup = (
    id: string,
    change: (group: StudioGroup) => StudioGroup,
  ) =>
    setItems((items) =>
      items.map((item) =>
        item.kind === "group" && item.id === id ? change(item) : item,
      ),
    );

  const changeElement = (
    id: string,
    change: (element: StudioElement) => StudioElement,
  ) =>
    setItems((items) =>
      mapElements(items, (e) => (e.id === id ? change(e) : e)),
    );

  // Another file starts uncropped and uncut, with its volume and loop
  const setMedia = (id: string, file: { file: string; name: string } | null) =>
    changeElement(id, (element) =>
      element.kind === "media"
        ? {
            ...element,
            file: file?.file ?? "",
            name: file?.name ?? "",
            ...(file?.file !== element.file && {
              crop: WHOLE,
              start: 0,
              end: null,
            }),
          }
        : element,
    );

  // A crop typed in: a picture keeps its place and size, its box trimmed to
  // what it keeps, once the stage has read its own size, in both views. A
  // viewer's picture fills its circle, so only its crop changes.
  const cropElement = (id: string, crop: StudioCrop) =>
    changeElement(id, (element) => {
      if (!("crop" in element)) return element;
      const own = element.kind === "viewer" ? null : stage.current?.picture(id);
      return own
        ? {
            ...element,
            ...recrop(element, own, crop),
            other: recropOther(element, own, crop),
          }
        : { ...element, crop };
    });

  useIpcListener(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, (res) => {
    if (!res?.success || !res.media) return;
    if (!accepts(asked.current, applied.current, res)) return;
    setMedia(res.id, res.media);
    setMediaFor((current) => (current === res.id ? null : current));
  });

  // A sound or a message, picking one drops the other
  const setSound = (
    id: string,
    output: { sound: AlertSound | null; tts: AlertTts | null },
  ) => {
    changeElement(id, (element) =>
      element.kind === "sound" ? withSound(element, output) : element,
    );
    // A download for another element can finish while this picker is open
    setSoundFor((current) => (current === id ? null : current));
  };

  const pickSound = (
    id: string,
    output: { sound: AlertSound | null; tts: AlertTts | null },
  ) => {
    asked.current.delete(id);
    setSound(id, output);
  };

  // A download or a browsed file still applies after its picker closed
  useIpcListener(APP_EVENTS_RESPONSE.SET_ALERT_SOUND, (res) => {
    if (!res?.success || !res.sound) return;
    if (!accepts(asked.current, applied.current, res)) return;
    setSound(res.id, { sound: res.sound, tts: null });
  });

  useIpcListener(APP_EVENTS_RESPONSE.TEST_ALERT, (res) => {
    const waiting = res && speaking.current.get(res.id);
    if (!waiting || waiting.request !== res.request) return;
    speaking.current.delete(res.id);
    // A failure has main's own notice
    waiting.done(res.success && res.data ? base64(res.data) : null);
  });

  // Main took a deleted file off every element, so the next save can't
  // bring it back, nor an undo
  useIpcListener(APP_EVENTS_RESPONSE.ALERT_FILE_REMOVED, (res) => {
    if (!res) return;
    history.sweep((o) => {
      const items = withoutFile(o.items, res.field, res.file);
      return items === o.items ? o : { ...o, items };
    });
  });

  const alerts = profile?.alerts.items;
  const games = profile?.games;
  // Where the active profile's alert for a box is in its list, -1 with none
  const alertIndex = (source: StudioAlertSource) =>
    profile?.alerts.items.findIndex(
      (a) => a.id === pickedAlert(source, profile.file),
    ) ?? -1;

  // An embed's name, for its box and its row
  const label = (source: StudioSource): string => {
    switch (source.type) {
      case "installed":
        return (
          installed.find((o) => o.id === source.id)?.name ??
          t("studio.embed.removed")
        );
      case "alert": {
        const index = alertIndex(source);
        return index === -1
          ? t("studio.embed.alertGone")
          : t("studio.embed.alert", {
              name: alertName(alerts![index].name, index),
            });
      }
      case "timer":
        return t("tools.countdown.title");
      case "polls":
        return t("studio.embed.polls");
      case "url":
        return source.url
          ? t("studio.embed.webPage", { host: new URL(source.url).host })
          : t("studio.embed.web");
      default: {
        const game = t(gameName(source.game));
        if (source.column === null) return t("studio.embed.games", { game });
        const n = String(source.column);
        // Its page calls its columns rows when they sit side by side
        return games && gameLook(games, source.game).layout === "horizontal"
          ? t("studio.embed.gamesRow", { game, row: n })
          : t("studio.embed.gamesColumn", { game, column: n });
      }
    }
  };

  const view = useMemo(
    () =>
      studioView(overlay, {
        gifts: giftChoices,
        installed,
        // Each video its own player URL: Chromium fails players sharing one
        mediaURL: (file, elementId) =>
          mediaKind(file) === "video"
            ? `${getMediaPreviewURL(file)}?player=${encodeURIComponent(elementId)}`
            : getMediaPreviewURL(file),
        soundURL: (file, elementId) =>
          `${getSoundPreviewURL(file)}?player=${encodeURIComponent(elementId)}`,
        embedPath: (source) =>
          source.type === "installed"
            ? getOverlayURL(source.id)
            : source.type === "alert"
              ? getAlertOverlayURL(source.id)
              : source.type === "timer"
                ? getOverlayURL(TIMER_PATH)
                : source.type === "polls"
                  ? getOverlayURL(POLLS_PATH)
                  : source.type === "url"
                    ? source.url
                    : getGameOverlayURL(
                        source.game,
                        source.column ?? undefined,
                      ),
        // The stage shows it straight from this window (previewCamera), so
        // its src only names the camera and its quality
        camera: (element) =>
          studioCameraPath("", element.camera, element.quality),
        ...sampleDeps(samples, language, sampleCounts(overlay)),
        label,
      }),
    // label reads installed, alerts (their profile's pick), games and t
    [overlay, giftChoices, installed, alerts, games, samples, language, t],
  );

  const gamesPreview = useMemo(
    () =>
      games && {
        settings: games,
        rows: gameOverlayRows(games, {
          gifts: giftChoices,
          emotes,
          mediaURL: getPicturePreviewURL,
          language,
        }),
      },
    [games, giftChoices, emotes, language],
  );

  // The poll its tab sets up, with sample votes, in the profile's look
  const polls = profile?.polls;
  const pollsPreview = useMemo(
    () =>
      polls &&
      pollsView(
        {
          poll: samplePollRun(polls.poll, language),
          giveaway: null,
          wheel: null,
          results: [],
        },
        polls,
        language,
        {
          giftPicture: (id) =>
            giftChoices.find((gift) => gift.value === id)?.img ?? "",
          platforms,
        },
      ),
    [polls, giftChoices, language, platforms],
  );

  const elements = studioElements(overlay);

  // What each element's row calls it with no label
  const autoNames = Object.fromEntries(
    elements.map((element) => [
      element.id,
      elementName(element, {
        gifts: giftChoices,
        emotes: emoteChoices,
        label,
        t,
      }),
    ]),
  );
  const names = Object.fromEntries([
    ...elements.map((element) => {
      const name = element.label.trim() || autoNames[element.id];
      const kind = t(kindName(element));
      const when = whenText(element, t, language);
      // An element named after its kind doesn't say its kind twice
      const meta =
        name === kind
          ? capitalize(when, language)
          : t("studio.editor.rowMeta", { kind, when });
      // An embedded alert waits for its alert as others wait for an event
      const reacts =
        reactsToEvents(element) ||
        (isAlertEmbed(element) && element.when === "event");
      return [
        element.id,
        { name, meta, when: reacts ? capitalize(when, language) : null },
      ];
    }),
    ...overlay.items.flatMap((item) => {
      if (item.kind !== "group") return [];
      const name = item.name.trim() || t("studio.editor.untitledGroup");
      const when = capitalize(whenText(item, t, language), language);
      return [
        [
          item.id,
          { name, meta: when, when: reactsToEvents(item) ? when : null },
        ],
      ];
    }),
  ]);

  const groups = overlay.items.filter((item) => item.kind === "group");
  const group = groups.find((g) => g.id === single);
  const element = elements.find((e) => e.id === single);
  // The group an element is in, none on its own
  const holderOf = (id: string | null) =>
    groups.find((g) => g.elements.some((e) => e.id === id));
  // Where the menu adds: the selected group, the selected element's, else
  // on its own. With several selected, on its own.
  const target = group ?? holderOf(single);
  // The locked groups' and elements' ids: unique across both
  const locked = useMemo(
    () =>
      new Set(
        [...overlay.items, ...studioElements(overlay)]
          .filter((item) => item.locked)
          .map((item) => item.id),
      ),
    [overlay],
  );

  // The list's view, which Undo leaves alone
  const fold = (id: string, folded: boolean) =>
    setSaved((o) => ({
      ...o,
      items: o.items.map((item) =>
        item.kind === "group" && item.id === id ? { ...item, folded } : item,
      ),
    }));

  // The Canvas field, one step on the overlay as saved. Both lays out the
  // other view by Tokio's rule (settleViews) and shows it; one canvas from
  // both keeps that view's layout only, and the other canvas is laid out by
  // the same rule, which Undo brings back.
  const onCanvas = (canvas: StudioSize | "both") => {
    history.change((o) => {
      if (canvas === "both") {
        return o.both_views ? o : settleViews({ ...o, both_views: true });
      }
      const kept = canvas === o.size ? o : otherView(o);
      return settleViews({ ...kept, both_views: false });
    });
    if (canvas !== "both") setShown(canvas);
    else if (!stored.both_views) setShown(OTHER_SIZE[stored.size]);
  };

  // The view shown, with both: not while a crop's frame is on the canvas
  const viewSwitch = stored.both_views ? (
    <Tabs<StudioSize>
      variant="pill"
      className={styles.view_switch}
      label={t("studio.editor.view")}
      disabled={cropping !== null}
      value={showing}
      onChange={setShown}
      // Icons alone, named by their hidden label and title: at the window's
      // smallest width the bar has no room for words, and Canvas lists the
      // sizes
      tabs={VIEW_TABS.map(({ value, label, Icon }) => ({
        value,
        icon: <Icon size={16} aria-hidden />,
        label: <span className={styles.hidden_name}>{t(label)}</span>,
        title: t(label),
      }))}
    />
  ) : (
    <span className={styles.canvas_size}>{sizeText(overlay.size)}</span>
  );

  // Picks these groups and elements, [] for none. An element whose group is
  // picked too goes with it, and one in a folded group unfolds it.
  const select = (ids: string[]) => {
    setTypeURL(null);
    const picked = [...new Set(ids)].filter((id) => {
      const holder = holderOf(id);
      return !holder || !ids.includes(holder.id);
    });
    setSelected(picked);
    for (const id of picked) {
      const holder = holderOf(id);
      if (holder?.folded) fold(holder.id, false);
    }
  };

  // "Group N", the first number no group's name uses
  const newGroup = () =>
    newStudioGroup(
      newOverlayName(groups, (number) =>
        t("studio.editor.groupName", { number: String(number) }),
      ),
    );

  const addGroup = () => {
    if (groups.length >= STUDIO_MAX_GROUPS) return;
    const added = newGroup();
    // In front of the rest
    setItems((items) => [...items, added]);
    setSelected([added.id]);
  };

  // An overlay element comes with what it frames
  const add = (kind: StudioElementKind, source: StudioSource | null = null) => {
    if (elements.length >= STUDIO_MAX_ELEMENTS) return;
    const added = onEventOf(
      newStudioElement(kind, overlay.size, platforms, source, installed),
      target,
    );
    // In front in its group, which unfolds to show it, else in front of all
    if (target) {
      changeGroup(target.id, (g) => ({
        ...g,
        folded: false,
        elements: [...g.elements, added],
      }));
    } else {
      setItems((items) => [...items, added]);
    }
    setSelected([added.id]);
    if (source?.type === "url") setTypeURL(added.id);
  };

  // The + menu: an overlay is picked first, a web page's URL typed after
  const onAdd = (kind: AddedKind) => {
    if (kind === "overlay") setOverlayFor({ id: null });
    else if (kind === "web") add("overlay", { type: "url", url: "" });
    else add(kind);
  };

  // The picker's overlay, on a new element or in the place of another's,
  // which starts uncropped, whole in the box it had. An alert in the place of
  // an alert is the active profile's only: the others keep theirs, and the
  // box its crop, which they share.
  const pickOverlay = (id: string | null, source: StudioSource) => {
    setOverlayFor(null);
    if (id === null) {
      add("overlay", source);
      return;
    }
    changeElement(id, (e) => {
      if (e.kind !== "overlay") return e;
      if (source.type !== "alert" || e.source?.type !== "alert" || !profile) {
        return withSource(e, source, installed);
      }
      const profiles = { ...e.source.profiles, [profile.file]: source.id };
      return { ...e, source: { ...e.source, profiles } };
    });
  };

  // Groups with their elements, and elements, in one step
  const remove = (ids: string[]) => {
    const gone = new Set(ids);
    setItems((items) =>
      items
        .filter((item) => !gone.has(item.id))
        .map((item) =>
          item.kind === "group" && item.elements.some((e) => gone.has(e.id))
            ? {
                ...item,
                elements: item.elements.filter((e) => !gone.has(e.id)),
              }
            : item,
        ),
    );
    setSelected((current) => current.filter((id) => !gone.has(id)));
  };

  // The selected groups and elements, back to front as the overlay keeps
  // them, to copy or cut: an element from a group goes as an element
  const copy = (cut: boolean) => {
    const taken = overlay.items.flatMap((item) =>
      selected.includes(item.id)
        ? [item]
        : item.kind === "group"
          ? item.elements.filter((e) => selected.includes(e.id))
          : [],
    );
    if (taken.length === 0) return;
    clipboard.copy(taken, cut, overlay.size);
    if (cut) remove(selected);
  };

  // Copies with new ids where the + menu adds: elements into the selected
  // group or the selected element's group, which unfolds, else on their own
  // in front, and groups on their own in front. Not past the caps.
  const paste = () => {
    const pasted = clipboard.paste((items) => {
      const isGroup = (item: StudioItem) => item.kind === "group";
      const count = items.reduce(
        (sum, item) => sum + (item.kind === "group" ? item.elements.length : 1),
        0,
      );
      return (
        elements.length + count <= STUDIO_MAX_ELEMENTS &&
        groups.length + items.filter(isGroup).length <= STUDIO_MAX_GROUPS
      );
    }, overlay.size);
    if (!pasted) return;
    const into = target
      ? pasted.flatMap((item) => (item.kind === "group" ? [] : [item]))
      : [];
    setItems((items) => [
      ...items.map((item) =>
        item.kind === "group" && item.id === target?.id && into.length > 0
          ? { ...item, folded: false, elements: [...item.elements, ...into] }
          : item,
      ),
      ...(into.length > 0
        ? pasted.filter((item) => item.kind === "group")
        : pasted),
    ]);
    setSelected(pasted.map((item) => item.id));
  };

  const shift = (id: string, dx: number, dy: number) =>
    changeGroup(id, (g) => ({
      ...g,
      elements: g.elements.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })),
    }));

  // Groups and elements moved together by whole px, in one change. A group
  // takes its elements, locked ones too, as when it moves alone; a locked
  // group or element stays, and so does an element of a locked group.
  const nudge = (ids: string[], dx: number, dy: number) =>
    setItems((items) =>
      moveItems(items, new Map(ids.map((id) => [id, { x: dx, y: dy }]))),
    );

  // A group's frame, around its elements as they show
  const frameOf = (g: StudioGroup) =>
    groupFrame(
      g.elements.filter((e) => !e.hidden),
      g.rotation,
    );
  const frame = group ? frameOf(group) : null;
  // Every shown group's frame, for the canvas's outlines
  const frames = new Map(
    groups.flatMap((g) => {
      const f = g.hidden ? null : frameOf(g);
      return f ? [[g.id, f] as const] : [];
    }),
  );
  const canvas = STUDIO_SIZES[overlay.size];

  // Several selected move together, each by its own step from how they show
  // (an element's turned box, a group's frame), in one change. A group with
  // nothing shown has no place to go from.
  const arrange = (steps: (boxes: Box[]) => Point[]) => {
    const shown = selected.flatMap((id) => {
      const g = groups.find((item) => item.id === id);
      const turned = g ? frameOf(g) : elements.find((e) => e.id === id);
      return turned ? [{ id, box: extent(turned) }] : [];
    });
    const by = steps(shown.map(({ box }) => box));
    setItems((items) =>
      moveItems(items, new Map(shown.map(({ id }, i) => [id, by[i]]))),
    );
  };

  // Groups don't nest, and the overlay's groups have a cap
  const noGroup = selected.some((id) => groups.some((g) => g.id === id))
    ? "nested"
    : groups.length >= STUDIO_MAX_GROUPS
      ? "full"
      : null;
  // The selected elements in a new group, which is then the selection
  const groupSelected = () => {
    if (noGroup) return;
    const added = newGroup();
    setItems((items) => groupElements(items, selected, added));
    setSelected([added.id]);
  };

  // A group's elements when a change to its frame began, by the frame it
  // began from: every step of a drag, or of a run of changes in its fields,
  // goes from them, so rounding doesn't add up. A step run again, as React
  // does in development, finds the same elements, so a turn can't add to
  // the last one.
  const reframing = useRef<{ from: Turned; elements: StudioElement[] }>(null);
  const reframeGroup = (id: string, from: Turned, to: Turned) =>
    changeGroup(id, (g) => {
      if (reframing.current?.from !== from) {
        reframing.current = { from, elements: g.elements };
      }
      const { elements: began } = reframing.current;
      return {
        ...g,
        rotation: to.rotation,
        elements: reframe(began, from, to).map((e, i) =>
          resized(began[i], e, installed),
        ),
      };
    });

  const flipGroup = (id: string, key: "flip_x" | "flip_y") =>
    changeGroup(id, (g) => {
      const f = frameOf(g);
      if (!f) return g;
      const next = { ...g, elements: flipInFrame(g.elements, f, key) };
      next[key] = !g[key];
      return next;
    });

  const setBox = (id: string, box: Box) =>
    changeElement(id, (e) => resized(e, box, installed));

  // A text grown to its words as drawn, in both views: the other view's box
  // measured at its own width, so its words don't spill out there
  const fitBoth = (id: string, words: Pick<Words, "width" | "heightAt">) => {
    const text = elements.find((e) => e.id === id);
    if (text?.kind !== "text") return;
    const fit = (box: Turned) =>
      fitText(box, text.align, words.width, words.heightAt);
    const shownBox = fit(text);
    const otherBox = text.other && fit({ ...text, ...text.other });
    if (!shownBox && !otherBox) return;
    changeElement(id, (e) => ({
      ...e,
      ...shownBox,
      other: e.other && otherBox ? { ...e.other, ...otherBox } : e.other,
    }));
  };

  // The actions a game's overlay shows on the canvas, none for the rest
  const gameRows = (item: StudioItem) =>
    item.kind === "overlay" &&
    item.source?.type === "games" &&
    !item.hidden &&
    !holderOf(item.id)?.hidden
      ? embedRows(gamesPreview?.rows ?? [], item.source)
      : [];
  // One that was removed has nothing to play
  const showsInstalled = (item: StudioItem) =>
    installed.some((o) => o.id === installedId(item)) &&
    testable(item, holderOf(item.id));
  // Whether one item's Test plays something here: a game's overlay's actions
  // are the editor's to light, so testable leaves them out
  const canTest = (item: StudioItem) =>
    (installedId(item) === null
      ? testable(item, holderOf(item.id))
      : showsInstalled(item)) ||
    (item.kind === "group" ? item.elements : [item]).some(
      (e) => gameRows(e).length > 0,
    );
  // What the header's Test plays: the elements and the shown groups that
  // react, the embedded alerts, which show their media, and the overlays
  // that play their own events
  const anyReacts =
    elements.some(
      (e) =>
        reactsToEvents(e) ||
        isAlertEmbed(e) ||
        showsInstalled(e) ||
        gameRows(e).length > 0,
    ) ||
    overlay.items.some(
      (item) => item.kind === "group" && !item.hidden && reactsToEvents(item),
    );

  // A Test's events for an installed overlay, which main sent the stream too
  // if it was an item's own. One only the other view shows has no preview.
  useIpcListener(APP_EVENTS_RESPONSE.TEST_OVERLAY, (res) => {
    if (!res) return;
    if (!elements.some((e) => installedId(e) === res.id && showsInstalled(e)))
      return;
    for (const payload of res.payloads) postToPreviews(res.id, payload);
  });

  // Lights a game's overlay's next action, as its own page's Test does: on
  // stream too, but for the whole overlay's Test
  const lightNext = (item: StudioItem, live: boolean) => {
    const rows = gameRows(item);
    if (rows.length === 0) return;
    const last = rows.findIndex((row) => row.id === gameRuns.get(item.id)?.id);
    const run = { id: rows[(last + 1) % rows.length].id };
    setGameRuns((runs) => new Map(runs).set(item.id, run));
    if (live) window.api.emit(APP_EVENTS.TEST_GAMES_OVERLAY, run);
  };

  // Shows an embedded alert's media in its box; a newer Test's starts over
  const showAlertTest = (elementId: string, media: AlertMedia) =>
    setAlertTests((tests) =>
      new Map(tests).set(elementId, { media, key: ++alertTestKey.current }),
    );
  // Only the Test whose media just ended, not a newer one
  const endAlertTest = (elementId: string, key: number) =>
    setAlertTests((tests) => {
      if (tests.get(elementId)?.key !== key) return tests;
      const next = new Map(tests);
      next.delete(elementId);
      return next;
    });

  // Runs one item's play after its delay, as on stream; its next Test
  // clears the wait
  const later = (itemId: string, delay: number, play: () => void) => {
    clearTimeout(delayed.current.get(itemId));
    delayed.current.delete(itemId);
    if (delay === 0) {
      play();
      return;
    }
    const timer = setTimeout(() => {
      delayed.current.delete(itemId);
      play();
    }, delay * 1000);
    delayed.current.set(itemId, timer);
  };

  // Plays one element or group as Test does, after its delay on the stage:
  // an element with its sample, a message once main has spoken it in its
  // voice (TEST_ALERT, filled with a sample of its first event), an embedded
  // alert at once with its alert's media in its box, for as long (nothing
  // when it has none)
  const playTest = (item: StudioItem, used: Samples) => {
    const delay = studioDelay(item, holderOf(item.id));
    if (item.kind === "overlay" && item.source?.type === "alert") {
      const media = alerts?.[alertIndex(item.source)]?.media;
      later(item.id, 0, () => {
        if (!media) return;
        stage.current?.react({ element: item.id, seconds: media.duration });
        showAlertTest(item.id, media);
      });
      return;
    }
    if (item.kind === "sound" && item.tts) {
      const id = `${TEST_SPEECH}${item.id}`;
      const request = ++requests;
      const [trigger] = messageTriggers(item);
      const spoken = new Promise<string | null>((done) =>
        speaking.current.set(id, { request, done }),
      );
      // Main sends what it makes to the stream too
      window.api.emit(APP_EVENTS.TEST_ALERT, {
        id,
        request,
        tts: item.tts,
        trigger: trigger.type,
        platform: samplePlatform(trigger, platforms),
        volume: item.volume,
        studio: { overlay: overlay.id, element: item.id },
      });
      later(item.id, delay, () => {
        void spoken.then((speech) => {
          if (speech) stage.current?.react({ element: item.id, speech });
        });
      });
      return;
    }
    const react: StudioReact =
      item.kind === "group"
        ? { element: item.id }
        : sampleReact(item, used, language, sampleCounts(overlay));
    later(item.id, delay, () => stage.current?.react(react));
  };

  // Plays every element and group that reacts, or one item (testedItems; a
  // sound whatever its When, testPlays), each after its delay as on stream,
  // here and on stream. A sound this view hides plays nothing here: main
  // plays it on the view that shows it, and makes the messages this one
  // doesn't (spoken).
  const test = (id?: string) => {
    flushSettings();
    // The header's Test makes new samples; one item's keeps the canvas's
    const used = id === undefined ? new Samples(platforms) : samples;
    if (id === undefined) setSamples(used);
    const spoken: string[] = [];
    for (const item of testedItems(overlay, id)) {
      lightNext(item, id !== undefined);
      if (!testPlays(item, id)) continue;
      if (item.kind === "sound") {
        if (item.hidden || findStudioItem(overlay, item.id)?.group?.hidden) {
          continue;
        }
        if (item.tts) spoken.push(item.id);
      }
      playTest(item, used);
    }
    window.api.emit(APP_EVENTS.TEST_STUDIO_OVERLAY, {
      id: overlay.id,
      item: id,
      spoken,
    });
  };
  useEffect(() => {
    const timers = delayed.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, []);

  // Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo, Ctrl+C copies, Ctrl+X cuts
  // and Ctrl+V pastes, Cmd too. Not in a field that keeps its own, nor in a
  // dialog. Electron's Edit menu only gets the keys the page didn't take.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    // A crop on the canvas ends with Enter or Escape first
    if (!(e.ctrlKey || e.metaKey) || e.altKey || cropping) return;
    const key = e.key.toLowerCase();
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("[role=dialog]")) return;
    if (key === "z" || key === "y") {
      if (target?.matches(TEXT_FIELDS)) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) history.redo();
      else history.undo();
      return;
    }
    if (key !== "c" && key !== "x" && key !== "v") return;
    if (target?.matches(TYPED_FIELDS)) return;
    // Text selected on the page copies as text
    if (key !== "v" && document.getSelection()?.toString()) return;
    e.preventDefault();
    if (key === "v") paste();
    else copy(key === "x");
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const mediaElement = elements.find(
    (e) => e.id === mediaFor && e.kind === "media",
  );
  const soundElement = elements.find(
    (e) => e.id === soundFor && e.kind === "sound",
  );
  const overlayElement = elements.find(
    (e) => e.id === overlayFor?.id && e.kind === "overlay",
  );
  const overlaySource =
    overlayElement?.kind === "overlay" ? overlayElement.source : null;

  return (
    <PlatformsContext value={platforms}>
      <Section
        icon={<BackButton to="/studio" title={t("studio.back")} />}
        title={overlay.name.trim() || t("studio.untitled")}
        actions={
          <>
            <Btn
              variant="icon"
              title={t("studio.editor.undo")}
              aria-label={t("studio.editor.undo")}
              aria-keyshortcuts="Control+Z Meta+Z"
              disabled={!history.canUndo || cropping !== null}
              onClick={history.undo}
            >
              <LuUndo2 size={20} />
            </Btn>
            <Btn
              variant="icon"
              title={t("studio.editor.redo")}
              aria-label={t("studio.editor.redo")}
              aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z"
              disabled={!history.canRedo || cropping !== null}
              onClick={history.redo}
            >
              <LuRedo2 size={20} />
            </Btn>
            <Btn
              variant="icon"
              title={t("studio.editor.test")}
              aria-label={t("studio.editor.test")}
              // With nothing reacting, it would show nothing
              disabled={!anyReacts}
              onClick={() => test()}
            >
              <PiShootingStarThin size={20} />
            </Btn>
            {/* With both views, the one shown */}
            <CopyButton
              value={getStudioOverlayURL(
                overlay.id,
                stored.both_views ? showing : undefined,
              )}
              title={t(
                stored.both_views ? COPY_VIEW_URL[showing] : "studio.copyUrl",
              )}
              icon={<ViewLinkIcon size={showing} />}
            />
          </>
        }
      >
        <div className={styles.panes}>
          <LayersPanel
            items={overlay.items}
            selected={selected}
            names={names}
            gifts={giftChoices}
            target={target}
            onSelect={select}
            onAddGroup={addGroup}
            onAdd={onAdd}
            onDelete={remove}
            onFold={fold}
            onFlags={(id, flags: GroupFlags) =>
              changeGroup(id, (g) => ({ ...g, ...flags }))
            }
            onElementFlags={(id, flags: ElementFlags) =>
              changeElement(id, (e) => ({ ...e, ...flags }))
            }
            onMoveItem={(id, to) =>
              setItems((items) =>
                moveItem(
                  items,
                  items.findIndex((item) => item.id === id),
                  to,
                ),
              )
            }
            onMoveElement={(id, groupId, to) =>
              setItems((items) => moveElement(items, id, groupId, to))
            }
            onStepElement={(id, by) =>
              setItems((items) => stepElement(items, id, by))
            }
            view={stored.both_views ? showing : null}
          />

          <div className={styles.canvas_column}>
            <ServerOffNotice message="studio.serverOff" />
            <StudioStage
              view={view}
              stageRef={stage}
              fitting={fitting}
              onFit={fitBoth}
              onWords={setWords}
              selected={selected}
              locked={locked}
              frames={frames}
              onGroupFrame={reframeGroup}
              linked={linked}
              onSelect={select}
              onBox={setBox}
              onRotate={(id, rotation) =>
                changeElement(id, (e) => ({ ...e, rotation }))
              }
              onShift={shift}
              onNudge={nudge}
              rulers={overlay.rulers}
              // The editor's view, which Undo leaves alone, as folding
              onRulers={(rulers) => setSaved((o) => ({ ...o, rulers }))}
              guides={overlay.guides}
              onGuides={(guides) => setOverlay((o) => ({ ...o, guides }))}
              onHold={history.hold}
              onDelete={remove}
              cropping={cropping}
              onCropStart={(id) => {
                select([id]);
                setCropping(id);
              }}
              // Kept, one step of the history: the other view's box is
              // recropped too, since the crop is shared
              onCrop={(id, kept) => {
                setCropping(null);
                if (!kept) return;
                const own = stage.current?.picture(id);
                changeElement(id, (e) =>
                  "crop" in e
                    ? {
                        ...e,
                        ...kept,
                        other: own ? recropOther(e, own, kept.crop) : e.other,
                      }
                    : e,
                );
              }}
              embed={(embed, sound, still) => (
                <Embed
                  element={embed}
                  installed={installed}
                  timer={timer}
                  games={gamesPreview ?? null}
                  polls={pollsPreview ?? null}
                  noAlert={
                    embed.source?.type === "alert" &&
                    alertIndex(embed.source) === -1
                  }
                  run={gameRuns.get(embed.id) ?? null}
                  test={alertTests.get(embed.id) ?? null}
                  sound={sound}
                  onTestEnd={(key) => endAlertTest(embed.id, key)}
                  still={still}
                />
              )}
            >
              {viewSwitch}
            </StudioStage>
          </div>

          <div className={styles.panel}>
            {selected.length > 1 ? (
              <MultiSettings
                count={selected.length}
                noGroup={noGroup}
                onAlign={(to) => arrange((boxes) => alignEach(boxes, to))}
                onSpace={(axis) => arrange((boxes) => spaceEvenly(boxes, axis))}
                onGroup={groupSelected}
                onDelete={() => remove(selected)}
              />
            ) : group ? (
              <GroupSettings
                key={group.id}
                group={group}
                names={names}
                frame={frame}
                linked={linked}
                onLinked={setLinked}
                onChange={(changed) => changeGroup(changed.id, () => changed)}
                onFrame={(from, to) => reframeGroup(group.id, from, to)}
                onFlip={(key) => flipGroup(group.id, key)}
                onTest={canTest(group) ? () => test(group.id) : null}
                gifts={giftChoices}
                emotes={emoteChoices}
                counters={overlay.counters}
                onAlign={(to) => {
                  if (!frame) return;
                  const at = alignTo(frame, canvas, to);
                  shift(
                    group.id,
                    at.x - Math.round(frame.x),
                    at.y - Math.round(frame.y),
                  );
                }}
              />
            ) : element ? (
              <ElementSettings
                key={element.id}
                element={element}
                group={holderOf(element.id)}
                autoName={autoNames[element.id]}
                canvas={canvas}
                linked={linked}
                onLinked={setLinked}
                words={words?.id === element.id ? words : undefined}
                onChange={(changed) => {
                  if (
                    changed.kind === "text" &&
                    element.kind === "text" &&
                    WORDS.some((key) => changed[key] !== element[key])
                  ) {
                    fitting.current = changed.id;
                  }
                  // Another gift, emote, column or web page starts
                  // uncropped
                  const other =
                    "crop" in changed &&
                    pictureSource(changed) !== pictureSource(element);
                  changeElement(changed.id, () =>
                    other ? { ...changed, crop: WHOLE } : changed,
                  );
                }}
                gifts={giftChoices}
                emotes={emoteChoices}
                counters={overlay.counters}
                games={games}
                installed={installed}
                sourceLabel={label}
                onPickOverlay={() => setOverlayFor({ id: element.id })}
                typeURL={typeURL === element.id}
                onPickMedia={() => setMediaFor(element.id)}
                onCrop={(crop) => cropElement(element.id, crop)}
                onCropCanvas={() => setCropping(element.id)}
                onTest={canTest(element) ? () => test(element.id) : null}
                onSeek={(seconds) => stage.current?.hold(element.id, seconds)}
                onPlay={() => stage.current?.replay(element.id)}
                onPickSound={() => setSoundFor(element.id)}
                previewing={soundTest.testing}
                onPreview={soundTest.toggle}
              />
            ) : (
              <OverlaySettings
                overlay={overlay}
                onChange={setOverlay}
                onCanvas={onCanvas}
                gifts={giftChoices}
                emotes={emoteChoices}
              />
            )}
          </div>
        </div>
      </Section>

      {mediaElement?.kind === "media" && (
        <MediaPicker
          id={mediaElement.id}
          chosen={mediaElement.file ? mediaElement : null}
          onRequest={() => {
            asked.current.add(mediaElement.id);
            return ++requests;
          }}
          onSelect={(file) => {
            asked.current.delete(mediaElement.id);
            setMedia(mediaElement.id, file);
            setMediaFor(null);
          }}
          onClose={() => setMediaFor(null)}
        />
      )}

      {overlayFor && (overlayFor.id === null || overlayElement) && (
        <OverlayPicker
          // Of an alert's box, the active profile's alert
          source={
            overlaySource?.type === "alert" && profile
              ? {
                  ...overlaySource,
                  id: pickedAlert(overlaySource, profile.file),
                }
              : overlaySource
          }
          installed={installed}
          alerts={alerts ?? []}
          timer={timer}
          polls={pollsPreview ?? null}
          onPick={(source) => pickOverlay(overlayFor.id, source)}
          onClose={() => setOverlayFor(null)}
        />
      )}

      {soundElement?.kind === "sound" && (
        <SoundPicker
          id={soundElement.id}
          sound={soundElement.sound}
          tts={soundElement.tts}
          triggers={messageTriggers(soundElement)}
          ttsDefaults={ttsDefaultsOf(profile?.tts ?? defaultProfile.tts)}
          testing={soundTest.testing}
          lengths={soundTest.lengths}
          onTest={soundTest.toggle}
          onRequest={() => {
            asked.current.add(soundElement.id);
            return ++requests;
          }}
          onSelect={(sound) => pickSound(soundElement.id, { sound, tts: null })}
          onSelectTts={(tts) =>
            pickSound(soundElement.id, { sound: null, tts })
          }
          onClear={() => pickSound(soundElement.id, { sound: null, tts: null })}
          onClose={() => setSoundFor(null)}
          maxLength={STUDIO_TEXT_MAX_LENGTH}
        />
      )}
    </PlatformsContext>
  );
}
