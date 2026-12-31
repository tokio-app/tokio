import { MessageKey } from "@/common/i18n";
import {
  Profile,
  STUDIO_MAX_BORDER,
  STUDIO_MAX_OUTLINE,
  STUDIO_NAME_MAX_LENGTH,
  STUDIO_TEXT_MAX_LENGTH,
  StudioAlign,
  StudioCounter,
  StudioCrop,
  StudioElement,
  StudioGroup,
  StudioSource,
  StudioWhen,
  Trigger,
} from "@/common/schemas";
import {
  CustomGift,
  EMOTE_TRIGGER,
  OverlayApp,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  idPlatform,
  isAlertEmbed,
  mediaKind,
  reactsToEvents,
  resized,
  studioEventVariables,
  studioNumbersFor,
  whenOf,
  zoomsEmbed,
} from "@/common/util";
import {
  Btn,
  Check,
  Color,
  EmoteOption,
  Field,
  GiftSelect,
  Input,
  NumberInput,
  RadioGroup,
  Select,
  TestState,
  VariableList,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { useVariables } from "@/hooks";
import { AlertTestRequest } from "@/hooks/useAlertTest";
import { useOptions, useT } from "@/ui/i18n";
import { ReactNode, useRef } from "react";
import { PiShootingStarThin } from "react-icons/pi";
import { VscClose } from "react-icons/vsc";
import { BarFields } from "./BarFields";
import { BoxFields } from "./BoxFields";
import { CameraFields } from "./CameraFields";
import { EffectsFields } from "./EffectsFields";
import { FontFields } from "./FontFields";
import { GradientFields } from "./GradientFields";
import {
  alignTo,
  kindName,
  neverPlays,
  reactsTo,
  retype,
  sentBy,
  Words,
} from "./helper";
import { ListFields } from "./ListFields";
import { OverlayFields } from "./OverlayFields";
import { PictureFields } from "./PictureFields";
import { ReactionFields, STUDIO_TRIGGERS, WHENS } from "./ReactionFields";
import { ShapeFields } from "./ShapeFields";
import { SoundFields } from "./SoundFields";
import styles from "./studioeditor.module.css";
import { VideoFields } from "./VideoFields";
import { WebPageFields } from "./WebPageFields";
import { ZoomFields } from "./ZoomFields";

// A gift or emote element's picture: what its event sent, or one picked
type Picture = { value: "sent" | "picked"; label: MessageKey }[];
const GIFT_PICTURES: Picture = [
  { value: "sent", label: "studio.fields.giftSent" },
  { value: "picked", label: "studio.fields.giftPicked" },
];
const EMOTE_PICTURES: Picture = [
  { value: "sent", label: "studio.fields.emoteSent" },
  { value: "picked", label: "studio.fields.emotePicked" },
];

// What a sound element offers, worded for a sound
const SOUND_WHENS: { value: StudioWhen; label: MessageKey }[] = [
  { value: "always", label: "studio.when.soundAlways" },
  { value: "event", label: "studio.when.soundEvent" },
];

// What an embedded alert offers: it shows with its alert, not on events
const ALERT_WHENS: { value: StudioWhen; label: MessageKey }[] = [
  { value: "always", label: "studio.when.always" },
  { value: "event", label: "studio.when.alertEvent" },
];

const ALIGNS: { value: StudioAlign; label: MessageKey }[] = [
  { value: "left", label: "studio.aligns.left" },
  { value: "center", label: "studio.aligns.center" },
  { value: "right", label: "studio.aligns.right" },
];

type Props = {
  element: StudioElement;
  // The group it's in, none on its own
  group?: StudioGroup;
  // What its row calls it with no label
  autoName: string;
  // The overlay's size, which the element lines up with
  canvas: { width: number; height: number };
  // Its width and height change together, in proportion
  linked: boolean;
  onLinked: (linked: boolean) => void;
  // A text's words, which its box keeps room for
  words?: Words;
  onChange: (element: StudioElement) => void;
  gifts: CustomGift[];
  emotes: EmoteOption[];
  // The overlay's, which its texts show and its goals watch
  counters: StudioCounter[];
  // The active profile's, for the columns of a game's overlay
  games: Profile["games"] | undefined;
  // The installed overlays, for the sizes theirs give
  installed: OverlayApp[];
  // An embed's name
  sourceLabel: (source: StudioSource) => string;
  // Opens the overlay picker for an overlay element
  onPickOverlay: () => void;
  // A web page just added, whose URL is typed next
  typeURL: boolean;
  // Opens the media library for a media element
  onPickMedia: () => void;
  // A picture's crop typed in, and cropping it on the canvas
  onCrop: (crop: StudioCrop) => void;
  onCropCanvas: () => void;
  // Plays only this element (and its group, if that waits for an event), null
  // while that shows nothing
  onTest: (() => void) | null;
  // A video's frame a cut's handle moved to, held still on the canvas
  onSeek: (seconds: number) => void;
  // Plays a video's cut again on the canvas
  onPlay: () => void;
  // Opens the sound picker for a sound element
  onPickSound: () => void;
  // A sound's preview loading or playing, and what plays or stops one
  previewing: TestState;
  onPreview: (req: AlertTestRequest) => void;
};

/**
 * The selected element's name, its own fields, its box, flips and opacity,
 * and its When.
 */
export function ElementSettings({
  element,
  group,
  autoName,
  canvas,
  linked,
  onLinked,
  words,
  onChange,
  gifts,
  emotes,
  counters,
  games,
  installed,
  sourceLabel,
  onPickOverlay,
  typeURL,
  onPickMedia,
  onCrop,
  onCropCanvas,
  onTest,
  onSeek,
  onPlay,
  onPickSound,
  previewing,
  onPreview,
}: Props) {
  const t = useT();
  const textRef = useRef<HTMLInputElement>(null);
  const aligns = useOptions(ALIGNS);
  const allWhens = useOptions(WHENS);
  const soundWhens = useOptions(SOUND_WHENS);
  const alertWhens = useOptions(ALERT_WHENS);
  const alert = isAlertEmbed(element);
  const allTriggers = useOptions(STUDIO_TRIGGERS);
  const giftPictures = useOptions(GIFT_PICTURES);
  const emotePictures = useOptions(EMOTE_PICTURES);
  const message = element.kind === "sound" && !!element.tts;
  const triggers = allTriggers.filter((o) => reactsTo(element, o.value));
  const never = neverPlays(element, group);
  // Both need an event: they show what it brings. A sound plays while it
  // shows or on its event, a message only on its event.
  const whens =
    element.kind === "viewer" || sentBy(element)
      ? allWhens.filter((w) => reactsToEvents({ ...element, when: w.value }))
      : element.kind === "sound"
        ? soundWhens.filter((w) => w.value === "event" || !message)
        : alert
          ? alertWhens
          : allWhens;
  // What the event sends shows: on that event alone, never always or in a
  // loop
  const onSent = <E extends StudioElement>(
    changed: E,
    type: Trigger["type"],
  ) => ({
    ...changed,
    when: reactsToEvents(changed) ? changed.when : "event",
    trigger: retype(changed.trigger, type),
    also_triggers: [],
  });
  const video =
    element.kind === "media" &&
    !!element.file &&
    mediaKind(element.file) === "video";
  // On an event, a video without loop stays until it ends, not for seconds,
  // and so does a sound but a looped library one, and an embedded alert
  // until its alert's media goes
  const untilEnd: MessageKey | undefined =
    video && element.kind === "media" && !element.loop
      ? "studio.fields.untilEnd"
      : element.kind === "sound" &&
          !(element.sound && !element.tts && element.loop)
        ? "studio.fields.untilSoundEnds"
        : alert
          ? "studio.fields.untilAlertEnds"
          : undefined;

  const platforms = usePlatforms();
  const eventVariables = useVariables(studioEventVariables(element, platforms));
  // A counter goes in any text, as the LIVE numbers do
  const liveVariables = [
    ...new Set([
      ...studioNumbersFor(platforms),
      ...counters.flatMap((c) => c.name || []),
    ]),
  ];

  let own: ReactNode = null;
  switch (element.kind) {
    case "text":
      own = (
        <>
          <Field label={t("studio.fields.text")}>
            <Input
              ref={textRef}
              maxLength={STUDIO_TEXT_MAX_LENGTH}
              value={element.text}
              onChange={(e) => onChange({ ...element, text: e.target.value })}
            />
            {/* The LIVE's numbers go in any text, the event's values only
                while it reacts to one */}
            <VariableList
              label={t("studio.variables.live")}
              variables={liveVariables}
              inputRef={textRef}
              value={element.text}
              maxLength={STUDIO_TEXT_MAX_LENGTH}
              onChange={(text) => onChange({ ...element, text })}
            />
            {reactsToEvents(element) && (
              <VariableList
                label={t("studio.variables.event")}
                variables={eventVariables}
                empty={t("common.noVariables")}
                inputRef={textRef}
                value={element.text}
                maxLength={STUDIO_TEXT_MAX_LENGTH}
                onChange={(text) => onChange({ ...element, text })}
              />
            )}
          </Field>
          <FontFields element={element} onChange={onChange} />
          {/* Each on or off, its color beside it, as a shape's paint */}
          <div className={styles.paint}>
            <GradientFields value={element} onChange={onChange} />
            <div
              role="group"
              aria-label={t("studio.fields.outline")}
              className={styles.paint_row}
            >
              <Check
                label={t("studio.fields.outline")}
                checked={element.outline}
                onChange={(e) =>
                  onChange({ ...element, outline: e.target.checked })
                }
              />
              {element.outline && (
                <>
                  <Color
                    value={element.outline_color}
                    onChange={(outline_color) =>
                      onChange({ ...element, outline_color })
                    }
                  />
                  <NumberInput
                    className={styles.number}
                    scrub
                    aria-label={t("studio.fields.outlineWidth")}
                    integer
                    min={1}
                    max={STUDIO_MAX_OUTLINE}
                    value={element.outline_width}
                    onChange={(outline_width) =>
                      onChange({ ...element, outline_width })
                    }
                  />
                </>
              )}
            </div>
          </div>
          <div className={styles.pair}>
            <Field label={t("studio.fields.letterSpacing")}>
              <NumberInput
                scrub
                integer
                min={-20}
                max={100}
                value={element.letter_spacing}
                onChange={(letter_spacing) =>
                  onChange({ ...element, letter_spacing })
                }
              />
            </Field>
            <Field label={t("studio.fields.lineHeight")}>
              <NumberInput
                scrub
                integer
                min={50}
                max={300}
                value={element.line_height}
                onChange={(line_height) =>
                  onChange({ ...element, line_height })
                }
              />
            </Field>
          </div>
          <Field label={t("studio.fields.align")} className={styles.inline}>
            <RadioGroup
              name={`studio-align-${element.id}`}
              value={element.align}
              options={aligns}
              onChange={(align) => onChange({ ...element, align })}
            />
          </Field>
          <div className={styles.checks}>
            <Check
              label={t("studio.fields.bold")}
              checked={element.bold}
              onChange={(e) => onChange({ ...element, bold: e.target.checked })}
            />
            <Check
              label={t("studio.fields.italic")}
              checked={element.italic}
              onChange={(e) =>
                onChange({ ...element, italic: e.target.checked })
              }
            />
            <Check
              label={t("studio.fields.caps")}
              checked={element.caps}
              onChange={(e) => onChange({ ...element, caps: e.target.checked })}
            />
            <Check
              label={t("studio.fields.halo")}
              checked={element.halo}
              onChange={(e) => onChange({ ...element, halo: e.target.checked })}
            />
          </div>
        </>
      );
      break;
    case "media":
      own = (
        <>
          <Field label={t("studio.fields.file")}>
            <Btn className={styles.file} onClick={onPickMedia}>
              <span className={styles.file_name}>
                {element.file ? element.name : t("studio.fields.pickFile")}
              </span>
            </Btn>
          </Field>
          {video && (
            <VideoFields
              key={element.file}
              element={element}
              onChange={onChange}
              onSeek={onSeek}
              onPlay={onPlay}
            />
          )}
        </>
      );
      break;
    case "sound":
      own = (
        <SoundFields
          element={element}
          onChange={onChange}
          onPick={onPickSound}
          testing={previewing}
          onTest={onPreview}
        />
      );
      break;
    case "camera":
      own = <CameraFields element={element} onChange={onChange} />;
      break;
    case "gift":
      own = (
        <Field label={t("studio.fields.gift")}>
          <RadioGroup
            name={`studio-gift-${element.id}`}
            value={element.gift === null ? "sent" : "picked"}
            // TikTok's catalog, with TikTok or to change a gift picked before
            options={giftPictures.filter(
              (o) =>
                o.value !== "picked" ||
                platforms.includes("tiktok") ||
                element.gift !== null,
            )}
            onChange={(picture) =>
              onChange(
                picture === "sent"
                  ? onSent({ ...element, gift: null }, TOKIO_EVENTS.GIFT)
                  : { ...element, gift: gifts[0]?.value ?? null },
              )
            }
          />
          {element.gift !== null && (
            <GiftSelect
              gifts={gifts}
              value={element.gift}
              onChange={(gift) => onChange({ ...element, gift })}
            />
          )}
        </Field>
      );
      break;
    case "emote": {
      // The profile's platforms' emotes, and the one picked
      const shown = emotes.filter(
        (e) =>
          platforms.includes(idPlatform(e.value)) ||
          e.value === element.emote?.id,
      );
      own = (
        <Field label={t("studio.fields.emote")}>
          <RadioGroup
            name={`studio-emote-${element.id}`}
            value={element.emote === null ? "sent" : "picked"}
            options={emotePictures}
            onChange={(picture) => {
              const first = shown[0];
              if (picture === "sent") {
                onChange(onSent({ ...element, emote: null }, EMOTE_TRIGGER));
              } else if (first) {
                onChange({
                  ...element,
                  emote: { id: first.value, image: first.img },
                });
              }
            }}
          />
          {shown.length === 0 ? (
            // Nothing to pick until viewers use emotes in chat
            <p className={styles.note}>{t("studio.fields.noEmotes")}</p>
          ) : element.emote === null ? null : (
            <Select
              placeholder={t("studio.fields.pickEmote")}
              options={shown}
              value={element.emote?.id}
              onChange={(id) => {
                const emote = shown.find((e) => e.value === id);
                if (emote) {
                  onChange({ ...element, emote: { id, image: emote.img } });
                }
              }}
            />
          )}
        </Field>
      );
      break;
    }
    case "shape":
      own = (
        <>
          <ShapeFields element={element} onChange={onChange} />
          {/* Each on or off, its color beside it */}
          <div className={styles.paint}>
            <div
              role="group"
              aria-label={t("studio.fields.fill")}
              className={styles.paint_row}
            >
              <Check
                label={t("studio.fields.fill")}
                checked={element.fill}
                onChange={(e) =>
                  onChange({ ...element, fill: e.target.checked })
                }
              />
              {element.fill && (
                <Color
                  value={element.color}
                  onChange={(color) => onChange({ ...element, color })}
                />
              )}
            </div>
            {element.fill && (
              <GradientFields value={element} onChange={onChange} />
            )}
            <div
              role="group"
              aria-label={t("studio.fields.border")}
              className={styles.paint_row}
            >
              <Check
                label={t("studio.fields.border")}
                checked={element.border}
                onChange={(e) =>
                  onChange({ ...element, border: e.target.checked })
                }
              />
              {element.border && (
                <>
                  <Color
                    value={element.border_color}
                    onChange={(border_color) =>
                      onChange({ ...element, border_color })
                    }
                  />
                  <NumberInput
                    className={styles.number}
                    scrub
                    aria-label={t("studio.fields.borderWidth")}
                    integer
                    min={1}
                    max={STUDIO_MAX_BORDER}
                    value={element.border_width}
                    onChange={(border_width) =>
                      onChange({ ...element, border_width })
                    }
                  />
                </>
              )}
            </div>
          </div>
        </>
      );
      break;
    case "bar":
      own = (
        <BarFields element={element} counters={counters} onChange={onChange} />
      );
      break;
    case "list":
      own = <ListFields element={element} onChange={onChange} />;
      break;
    case "overlay":
      own =
        element.source?.type === "url" ? (
          <WebPageFields
            key={element.id}
            url={element.source.url}
            autoFocus={typeURL}
            onChange={(url) =>
              onChange({ ...element, source: { type: "url", url } })
            }
          />
        ) : (
          <OverlayFields
            element={element}
            games={games}
            label={sourceLabel}
            onChange={onChange}
            onPick={onPickOverlay}
          />
        );
      break;
  }

  return (
    <>
      <PanelHeader title={t(kindName(element))} onTest={onTest} />
      <div className={styles.settings}>
        <Field label={t("common.name")}>
          <Input
            maxLength={STUDIO_NAME_MAX_LENGTH}
            placeholder={autoName}
            value={element.label}
            onChange={(e) => onChange({ ...element, label: e.target.value })}
          />
        </Field>
        {/* What it frames comes first: the rest is about that */}
        {element.kind === "overlay" && own}
        {element.kind === "overlay" &&
          zoomsEmbed(element.source, installed) && (
            <ZoomFields element={element} onChange={onChange} />
          )}
        {/* Before a text's own fields: it decides what its variables are */}
        <ReactionFields
          // An embedded alert saved moving shows always
          value={alert ? { ...element, when: whenOf(element) } : element}
          whens={whens}
          triggers={triggers}
          untilEnd={untilEnd}
          // A sound shows nothing on stream to come in or leave
          moves={element.kind !== "sound"}
          ownTrigger={!alert}
          warning={never && t(never)}
          gifts={gifts}
          emotes={emotes}
          counters={counters}
          onChange={onChange}
        />
        {element.kind !== "overlay" && own}
        {"crop" in element && (
          <PictureFields
            crop={element.crop}
            rounding={element.rounding}
            onCropCanvas={element.kind === "viewer" ? null : onCropCanvas}
            onCrop={onCrop}
            onRounding={(rounding) => onChange({ ...element, rounding })}
          />
        )}
        {/* A sound's box is only the editor's, which the canvas moves */}
        {element.kind !== "sound" && (
          <>
            <EffectsFields element={element} onChange={onChange} />

            <BoxFields
              box={element}
              flips={element}
              opacity={element.opacity}
              linked={linked}
              onLinked={onLinked}
              words={words}
              onBox={(box) => onChange(resized(element, box, installed))}
              onFlip={(key) => {
                const next = { ...element };
                next[key] = !element[key];
                onChange(next);
              }}
              onAlign={(to) =>
                onChange({ ...element, ...alignTo(element, canvas, to) })
              }
              onOpacity={(opacity) => onChange({ ...element, opacity })}
            />
          </>
        )}
      </div>
    </>
  );
}

/**
 * An element's or a group's settings title, with its Test on the title's
 * row, as Multi has its actions. No Test (null) leaves the button off. A
 * game's overlay closes an action's here too.
 */
export function PanelHeader({
  title,
  onTest,
  onClose,
}: {
  title: string;
  onTest: (() => void) | null;
  onClose?: () => void;
}) {
  const t = useT();
  return (
    <div className={styles.panel_header}>
      <h3 className={styles.panel_title}>{title}</h3>
      <div className={styles.panel_actions}>
        <Btn
          variant="icon"
          title={t("common.test")}
          aria-label={t("common.test")}
          disabled={!onTest}
          onClick={onTest ?? undefined}
        >
          <PiShootingStarThin size={18} />
        </Btn>
        {onClose && (
          <Btn
            variant="icon"
            title={t("common.close")}
            aria-label={t("common.close")}
            onClick={onClose}
          >
            <VscClose size={20} />
          </Btn>
        )}
      </div>
    </div>
  );
}
