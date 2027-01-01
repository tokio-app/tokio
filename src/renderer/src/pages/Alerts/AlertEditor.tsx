import { MessageKey } from "@/common/i18n";
import {
  Alert,
  AlertMedia,
  MEDIA_MAX_DURATION,
  Trigger,
  TriggerSchema,
  VIEWER_ROLES,
} from "@/common/schemas";
import { CustomGift, EMOTE_TRIGGER, TOKIO_EVENTS } from "@/common/types";
import {
  cutPart,
  defaultAlertName,
  formatAdded,
  getAlertOverlayURL,
  groupNamed,
  mediaKind,
  newRowTrigger,
  roleName,
  rowRoles,
  rowStreaks,
  triggersOf,
} from "@/common/util";
import {
  alertTest,
  Btn,
  Check,
  CopyField,
  EmoteOption,
  Field,
  Input,
  MediaThumbnail,
  MinimumField,
  Modal,
  NumberInput,
  PlayButton,
  useVideoURL,
  Select,
  SettledInput,
  Slider,
  tabPanel,
  Tabs,
  TestState,
  testProps,
  TRIGGER_OPTIONS,
  TriggerFilter,
  TriggerRow,
  TriggerRows,
  TriggerSelect,
  triggerLabel,
} from "@/components";
import thumbs from "@/components/MediaPicker/mediapicker.module.css";
import { cx } from "@/helper/cx";
import { releaseOnUnmount } from "@/helper/media";
import { AlertTestRequest } from "@/hooks";
import { usePlatforms } from "@/context/platforms";
import { rich, useLanguage, useOptions, useT } from "@/ui/i18n";
import {
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  FiImage,
  FiMessageSquare,
  FiMusic,
  FiPause,
  FiPlay,
  FiVolume2,
} from "react-icons/fi";
import { flushSync } from "react-dom";
import styles from "./editor.module.css";
import { Cut, CutTrack, ResetCut, SoundCut } from "./SoundCut";

type Tab = "trigger" | "sound" | "media";

const TABS: { value: Tab; label: MessageKey }[] = [
  { value: "trigger", label: "alerts.editor.tabs.trigger" },
  { value: "sound", label: "alerts.editor.tabs.sound" },
  { value: "media", label: "alerts.editor.tabs.media" },
];

// What TriggerFilter's field is for, for the triggers that have one
const FILTER_LABELS: Partial<Record<Trigger["type"], MessageKey>> = {
  [TOKIO_EVENTS.GIFT]: "alerts.editor.filters.gifts",
  [EMOTE_TRIGGER]: "alerts.editor.filters.emotes",
  [TOKIO_EVENTS.CHAT]: "alerts.editor.filters.keyword",
  [TOKIO_EVENTS.REDEEM]: "alerts.editor.filters.reward",
  [TOKIO_EVENTS.MEMBER_JOIN]: "alerts.editor.filters.viewer",
  [TOKIO_EVENTS.SUPER_FAN_JOIN]: "alerts.editor.filters.viewer",
};

type Props = {
  alert: Alert;
  // Its place in the list, which its default name counts
  index: number;
  // Every alert's, to pick from
  groups: string[];
  // TikTok's gifts and the ones seen in LIVEs, see giftOptions
  gifts: CustomGift[];
  emotes: EmoteOption[];
  // The sound test loading or playing, maybe this alert's
  testing: TestState;
  onTest: (req: AlertTestRequest) => void;
  onChange: (alert: Alert) => void;
  // Open the sound or media picker over the editor
  onPickSound: () => void;
  onPickMedia: () => void;
  onClose: () => void;
};

/**
 * Edits an alert: its name, what sets it off, what it plays and how much of
 * it, and what it shows. Changes save as they're made.
 */
export function AlertEditor({
  alert,
  index,
  groups,
  gifts,
  emotes,
  testing,
  onTest,
  onChange,
  onPickSound,
  onPickMedia,
  onClose,
}: Props) {
  const t = useT();
  const language = useLanguage();
  const [tab, setTab] = useState<Tab>("trigger");
  const platforms = usePlatforms();
  const test = alertTest(alert, platforms);
  const tabs = useOptions(TABS);
  const panelId = useId();

  return (
    <Modal
      title={t("alerts.editor.title", {
        trigger: triggerLabel(alert, t, language),
      })}
      maxWidth="720px"
      onClose={onClose}
      footer={
        <Btn variant="accent" onClick={onClose}>
          {t("common.done")}
        </Btn>
      }
    >
      {/* The whole alert's, so above the tabs */}
      <div className={styles.whole}>
        <label className={styles.name}>
          {t("common.name")}
          <Input
            className={styles.name_input}
            placeholder={defaultAlertName(index)}
            value={alert.name}
            onChange={(e) => onChange({ ...alert, name: e.target.value })}
          />
        </label>
        <GroupField
          value={alert.group}
          groups={groups}
          onChange={(group) => onChange({ ...alert, group })}
        />
      </div>

      <Tabs tabs={tabs} value={tab} onChange={setTab} panelId={panelId} />

      <div
        {...tabPanel(panelId, tab)}
        className={cx(styles.panel, tab === "trigger" && styles.scrolls)}
      >
        {tab === "trigger" && (
          <TriggerTab
            alert={alert}
            gifts={gifts}
            emotes={emotes}
            onChange={onChange}
          />
        )}
        {tab === "sound" && (
          <SoundTab
            alert={alert}
            playing={testing?.id === alert.id && !testing.loading}
            play={
              <PlayButton
                {...testProps(testing, alert.id)}
                disabled={!test}
                onClick={() => test && onTest(test)}
              />
            }
            onChange={onChange}
            onPick={onPickSound}
          />
        )}
        {tab === "media" && (
          <MediaTab alert={alert} onChange={onChange} onPick={onPickMedia} />
        )}
      </div>
    </Modal>
  );
}

// No group's name: theirs are trimmed
const NEW_GROUP = " ";

/** The alerts it takes turns with: none, a group there is, or a new one. */
function GroupField({
  value,
  groups,
  onChange,
}: {
  value: string;
  groups: string[];
  onChange: (group: string) => void;
}) {
  const t = useT();
  const [naming, setNaming] = useState(false);
  const field = useRef<HTMLDivElement>(null);

  return (
    <div ref={field}>
      <Field label={t("alerts.groups.label")} className={styles.group}>
        {naming ? (
          <SettledInput
            autoFocus
            placeholder={t("alerts.groups.name")}
            value=""
            onChange={(typed) => {
              const group = groupNamed(typed, groups);
              if (group) onChange(group);
            }}
            onBlur={() => setNaming(false)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              // The field leaves with the focus, which the list takes back
              flushSync(() => setNaming(false));
              field.current
                ?.querySelector<HTMLElement>("[role=combobox]")
                ?.focus();
            }}
          />
        ) : (
          <Select
            value={value}
            options={[
              { value: "", label: t("alerts.groups.none") },
              ...groups.map((group) => ({ value: group, label: group })),
              { value: NEW_GROUP, label: t("alerts.groups.new") },
            ]}
            onChange={(group) =>
              group === NEW_GROUP ? setNaming(true) : onChange(group)
            }
          />
        )}
      </Field>
    </div>
  );
}

type TriggerTabProps = {
  alert: Alert;
  gifts: CustomGift[];
  emotes: EmoteOption[];
  onChange: (alert: Alert) => void;
};

function TriggerTab({ alert, gifts, emotes, onChange }: TriggerTabProps) {
  const t = useT();
  const triggers = useOptions(TRIGGER_OPTIONS);
  const platforms = usePlatforms();
  const language = useLanguage();
  const rows = triggersOf(alert);

  // Row 0 is the alert's trigger, the others its also_triggers
  const setRow = (index: number, changed: Trigger) =>
    onChange(
      index === 0
        ? { ...alert, trigger: changed }
        : {
            ...alert,
            also_triggers: alert.also_triggers.map((other, i) =>
              i === index - 1 ? changed : other,
            ),
          },
    );

  const row = (index: number, name: string): TriggerRow => {
    const trigger = rows[index];
    const filter = FILTER_LABELS[trigger.type];
    const { roles } = trigger;
    const change = (changed: Trigger) => setRow(index, changed);
    // YouTube's gift rows have nothing to filter
    const filtered =
      filter &&
      (trigger.type !== TOKIO_EVENTS.GIFT ||
        rowStreaks(trigger, platforms) ||
        trigger.gifts.length > 0);
    // The roles the row's platforms say, and one saved before, to clear
    const offered = rowRoles(trigger, platforms);
    const roleChoices = VIEWER_ROLES.filter(
      (role) => offered.includes(role) || roles.includes(role),
    );

    return {
      main: (
        <TriggerSelect
          aria-label={name}
          options={triggers}
          trigger={trigger}
          onChange={change}
        />
      ),
      more: (
        <>
          {filtered && (
            <Field label={t(filter)}>
              <TriggerFilter
                trigger={trigger}
                gifts={gifts}
                emotes={emotes}
                onChange={change}
              />
            </Field>
          )}

          <MinimumField trigger={trigger} onChange={change} />

          {roleChoices.length > 0 && (
            <Field label={t("alerts.editor.from")}>
              <div className={styles.roles}>
                {roleChoices.map((role) => (
                  <Check
                    key={role}
                    label={roleName(role, trigger, platforms, language)}
                    checked={roles.includes(role)}
                    onChange={(e) =>
                      change({
                        ...trigger,
                        roles: e.target.checked
                          ? [...roles, role]
                          : roles.filter((r) => r !== role),
                      })
                    }
                  />
                ))}
              </div>
              <p className={styles.note}>{t("alerts.editor.rolesNote")}</p>
            </Field>
          )}
        </>
      ),
    };
  };

  return (
    <TriggerRows
      className={styles.rows}
      count={rows.length}
      label={t("alerts.editor.event")}
      row={row}
      onAdd={() =>
        onChange({
          ...alert,
          also_triggers: [
            ...alert.also_triggers,
            TriggerSchema.parse({ type: newRowTrigger(platforms), gifts: [] }),
          ],
        })
      }
      onRemove={(index) =>
        onChange({
          ...alert,
          also_triggers: alert.also_triggers.filter((_, i) => i !== index - 1),
        })
      }
    />
  );
}

// A volume and its value, the sound's or the video's
function Volume({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (volume: number) => void;
}) {
  const t = useT();
  return (
    // The value in the label, as TTS's sliders show theirs
    <Field label={t("alerts.editor.volume", { volume: value })}>
      <div className={styles.volume}>
        <FiVolume2 size={18} aria-hidden />
        <Slider
          aria-label={label}
          min={0}
          max={100}
          value={value}
          onChange={onChange}
        />
      </div>
    </Field>
  );
}

type TabProps = {
  alert: Alert;
  onChange: (alert: Alert) => void;
  onPick: () => void;
};

function SoundTab({
  alert,
  playing,
  play,
  onChange,
  onPick,
}: TabProps & { playing: boolean; play: ReactNode }) {
  const t = useT();
  const { sound, tts } = alert;

  return (
    <>
      <div className={styles.current}>
        {tts ? (
          <>
            <FiMessageSquare size={18} aria-hidden />
            <span className={styles.current_name}>
              {t("common.quotedMessage", { message: tts.message })}
            </span>
          </>
        ) : sound ? (
          <>
            <FiMusic size={18} aria-hidden />
            <span className={styles.current_name}>{sound.name}</span>
          </>
        ) : (
          <span className={styles.none}>{t("alerts.editor.noSound")}</span>
        )}
        <span className={styles.current_actions}>
          {/* A sound's goes with its cut */}
          {tts && play}
          <Btn onClick={onPick}>
            {t(
              tts || sound
                ? "alerts.editor.change"
                : "alerts.editor.chooseSound",
            )}
          </Btn>
        </span>
      </div>

      {tts ? (
        <p className={styles.note}>
          {t("alerts.editor.spokenWith", { voice: tts.voice.name })}
        </p>
      ) : (
        sound && (
          <SoundCut
            sound={sound}
            playing={playing}
            play={play}
            onChange={(cut) =>
              onChange({ ...alert, sound: { ...sound, ...cut } })
            }
          />
        )
      )}

      {(tts || sound) && (
        <Volume
          label={t("alerts.editor.soundVolume")}
          value={alert.volume}
          onChange={(volume) => onChange({ ...alert, volume })}
        />
      )}
    </>
  );
}

function MediaTab({ alert, onChange, onPick }: TabProps) {
  const t = useT();
  const { media } = alert;
  // The video's length in seconds, read by its preview
  const [length, setLength] = useState<{ file: string; seconds: number }>();
  // The file whose preview plays, so another one picked meanwhile doesn't
  const [playing, setPlaying] = useState<string | null>(null);
  // A video no browser shows: broken, or in a format only its own app plays
  const [unshown, setUnshown] = useState<string | null>(null);
  const player = useRef<HTMLVideoElement>(null);

  const video = media ? mediaKind(media.file) === "video" : false;
  const read = !!media && length?.file === media.file;
  // Unknown for videos that don't say their length, like some recordings
  const seconds = media && length?.file === media.file ? length.seconds : NaN;
  const cuttable = video && Number.isFinite(seconds) && seconds > 0;
  // A cut video shows while its part plays, an image or a video of unknown
  // length for the duration typed.
  const shows =
    media && cuttable
      ? Math.min(
          Math.max(Math.round(partLength(media, seconds) * 100) / 100, 1),
          MEDIA_MAX_DURATION,
        )
      : null;

  // Also for a video picked or cut while the tab shows
  useEffect(() => {
    if (media && shows !== null && media.duration !== shows) {
      onChange({ ...alert, media: { ...media, duration: shows } });
    }
  }, [shows, media, alert, onChange]);

  // The preview shows the frame where the cut changed.
  const seek = (time: number) => {
    const el = player.current;
    if (!el) return;
    el.pause();
    el.currentTime = time;
  };
  const setCut = (cut: Cut) =>
    media && onChange({ ...alert, media: { ...media, ...cut } });

  return (
    <>
      {/* The file, and beside it what sets how it shows */}
      <div className={styles.media}>
        {media ? (
          <MediaPreview
            key={media.file}
            ref={player}
            media={media}
            playing={playing === media.file}
            onLength={(s) => setLength({ file: media.file, seconds: s })}
            onPlaying={(on) => setPlaying(on ? media.file : null)}
            onUnshown={() => setUnshown(media.file)}
          />
        ) : (
          <span className={styles.preview_empty}>
            <FiImage size={28} aria-hidden />
          </span>
        )}

        <div className={styles.media_details}>
          <div className={styles.current}>
            {media ? (
              <span className={styles.current_name}>{media.name}</span>
            ) : (
              <span className={styles.none}>{t("alerts.editor.noMedia")}</span>
            )}
            <span className={styles.current_actions}>
              <Btn onClick={onPick}>
                {t(
                  media ? "alerts.editor.change" : "alerts.editor.chooseMedia",
                )}
              </Btn>
            </span>
          </div>

          {media && unshown === media.file && (
            <p className={styles.error} role="alert">
              {t("alerts.editor.unshown")}
            </p>
          )}

          {/* None while the preview reads the video's length */}
          {media && (!video || (read && !cuttable)) && (
            <Field label={t("alerts.editor.duration")}>
              <span className={styles.inline}>
                {rich(t("alerts.editor.durationInput"), {
                  input: (
                    <NumberInput
                      integer
                      min={1}
                      max={MEDIA_MAX_DURATION}
                      className={styles.number}
                      aria-label={t("common.durationSeconds")}
                      value={media.duration}
                      onChange={(duration) =>
                        onChange({ ...alert, media: { ...media, duration } })
                      }
                    />
                  ),
                })}
              </span>
              <p className={styles.note}>
                {t(
                  video
                    ? "alerts.editor.videoDurationNote"
                    : "alerts.editor.durationNote",
                )}
              </p>
            </Field>
          )}

          {media && video && (
            <Volume
              label={t("alerts.editor.videoVolume")}
              value={media.volume}
              onChange={(volume) =>
                onChange({ ...alert, media: { ...media, volume } })
              }
            />
          )}
        </div>
      </div>

      {media && cuttable && (
        <Field label={t("alerts.editor.cut")}>
          <CutTrack
            duration={seconds}
            cut={media}
            playing={playing === media.file}
            actions={
              <span className={styles.cut_actions}>
                <ResetCut
                  cut={media}
                  onChange={(cut) => {
                    seek(0);
                    setCut(cut);
                  }}
                />
              </span>
            }
            onChange={setCut}
            onSeek={seek}
            max={MEDIA_MAX_DURATION}
          />
        </Field>
      )}

      <Field label={t("common.overlayUrl")}>
        <CopyField
          value={getAlertOverlayURL(alert.id)}
          title={t("common.copyUrl")}
        />
      </Field>
    </>
  );
}

const partLength = (cut: Cut, seconds: number) => {
  const { start, stop } = cutPart(cut, seconds);
  return stop - start;
};

/**
 * The alert's image, or its video with a button that plays its cut right
 * here, at the video's volume, and the cut's length.
 */
function MediaPreview({
  media,
  ref,
  playing,
  onLength,
  onPlaying,
  onUnshown,
}: {
  media: AlertMedia;
  ref: RefObject<HTMLVideoElement | null>;
  playing: boolean;
  onLength: (seconds: number) => void;
  onPlaying: (playing: boolean) => void;
  // It can't be shown, here or on stream
  onUnshown: () => void;
}) {
  const t = useT();
  const language = useLanguage();
  const [length, setLength] = useState(NaN);
  // Pauses the video at its cut's end
  const stop = useRef<number>(undefined);
  const { file, volume, start, end } = media;
  const src = useVideoURL(file);

  // The video's clock can lag behind the timer, so it waits for the rest.
  const stopAtEnd = (el: HTMLVideoElement) => {
    if (end === null || el.paused) return;
    const left = end - el.currentTime;
    if (left <= 0.02) el.pause();
    else stop.current = window.setTimeout(() => stopAtEnd(el), left * 1000);
  };

  // Heard as it's set, while it plays
  useEffect(() => {
    if (ref.current) ref.current.volume = volume / 100;
  }, [ref, volume]);

  // The editor's player, freed once it's removed
  const video = useCallback(
    (el: HTMLVideoElement | null) => {
      ref.current = el;
      const release = releaseOnUnmount(el);
      return () => {
        ref.current = null;
        release();
      };
    },
    [ref],
  );

  if (mediaKind(file) !== "video") {
    return (
      <span className={styles.preview}>
        <MediaThumbnail file={file} />
      </span>
    );
  }

  return (
    <span className={styles.preview}>
      <video
        ref={video}
        className={thumbs.thumb}
        src={`${src}#t=0.1`}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setLength(el.duration);
          onLength(el.duration);
          // Chromium plays the sound of one whose picture it can't read
          if (el.videoWidth === 0) onUnshown();
          // Its first frame is the cut's
          if (start > 0) el.currentTime = start;
        }}
        // Its length unknown, the duration is typed
        onError={() => {
          onLength(NaN);
          onUnshown();
        }}
        onPlaying={(e) => {
          onPlaying(true);
          window.clearTimeout(stop.current);
          stopAtEnd(e.currentTarget);
        }}
        onPause={() => {
          window.clearTimeout(stop.current);
          onPlaying(false);
        }}
        onEnded={() => onPlaying(false)}
      />
      <Btn
        variant="icon"
        className={styles.preview_play}
        title={t(playing ? "common.pause" : "alerts.editor.playVideo")}
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          if (!el.paused) {
            el.pause();
            return;
          }
          el.volume = volume / 100;
          // The whole cut, as the alert plays it
          el.currentTime = start;
          el.play().catch(() => onPlaying(false));
        }}
      >
        {playing ? <FiPause size={16} /> : <FiPlay size={16} />}
      </Btn>
      {Number.isFinite(length) && length > 0 && (
        <span className={styles.preview_length}>
          {formatAdded(
            Math.min(partLength(media, length), MEDIA_MAX_DURATION) * 1000,
            language,
          )}
        </span>
      )}
    </span>
  );
}
