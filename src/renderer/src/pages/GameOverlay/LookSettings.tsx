import { MessageKey } from "@/common/i18n";
import {
  GAMES_OVERLAY_MAX_COLUMNS,
  GamesOverlay,
  GamesOverlayFormat,
  GamesOverlayLayout,
  GamesOverlaySize,
} from "@/common/schemas";
import { Color, Field, FontSelect } from "@/components";
import { cx } from "@/helper/cx";
import { Recipe } from "@/hooks";
import studio from "@/pages/StudioEditor/studioeditor.module.css";
import { useT } from "@/ui/i18n";
import { ReactNode } from "react";
import styles from "./gameoverlay.module.css";
import { setTextPlace, TextPlace, textPlace } from "./helper";

// The overlay's pieces in miniature, around their middle: an event, the
// arrow, what it brings, and a text
const Event = ({ x, y, r = 4 }: { x: number; y: number; r?: number }) => (
  <circle cx={x} cy={y} r={r} />
);
const Arrow = ({ x, y }: { x: number; y: number }) => (
  <path d={`M${x - 4} ${y - 1}h4v-2.5l4.5 3.5l-4.5 3.5v-2.5h-4z`} />
);
const Result = ({
  x,
  y,
  size = 8,
}: {
  x: number;
  y: number;
  size?: number;
}) => (
  <rect
    x={x - size / 2}
    y={y - size / 2}
    width={size}
    height={size}
    rx={size / 6}
  />
);
const Text = ({ x, y, width }: { x: number; y: number; width: number }) => (
  <rect
    x={x - width / 2}
    y={y - 1.5}
    width={width}
    height={3}
    rx={1.5}
    opacity={0.55}
  />
);
const Recipe3 = ({ x, y }: { x: number; y: number }) => (
  <>
    <Event x={x} y={y} r={3.5} />
    <Arrow x={x + 10} y={y} />
    <Result x={x + 21} y={y} />
  </>
);

type Choice<T extends string> = {
  value: T;
  label: MessageKey;
  drawing: ReactNode;
};

const LAYOUTS: Choice<GamesOverlayLayout>[] = [
  {
    value: "list",
    label: "games.overlay.layout.list",
    drawing: [7, 20, 33].map((y) => (
      <g key={y}>
        <Recipe3 x={14} y={y} />
        <Text x={50} y={y} width={16} />
      </g>
    )),
  },
  {
    value: "horizontal",
    label: "games.overlay.layout.horizontal",
    drawing: (
      <>
        <Recipe3 x={5} y={20} />
        <Recipe3 x={41} y={20} />
      </>
    ),
  },
  {
    value: "carousel",
    label: "games.overlay.layout.carousel",
    drawing: (
      <>
        <Event x={18} y={15} r={5.5} />
        <Arrow x={32} y={15} />
        <Result x={48} y={15} size={13} />
        {[28, 36, 44].map((x, i) => (
          <circle key={x} cx={x} cy={33} r={2} opacity={i === 0 ? 1 : 0.35} />
        ))}
      </>
    ),
  },
];

const FORMATS: Choice<GamesOverlayFormat>[] = [
  {
    value: "arrow",
    label: "games.overlay.format.arrow",
    drawing: (
      <>
        <Event x={16} y={20} r={7} />
        <Arrow x={33} y={20} />
        <Result x={53} y={20} size={18} />
      </>
    ),
  },
  {
    value: "sticker",
    label: "games.overlay.format.sticker",
    drawing: (
      <>
        <Result x={30} y={18} size={24} />
        {/* A gap around it, as it sits over the picture's corner */}
        <circle className={styles.cut} cx={18} cy={29} r={8.5} />
        <Event x={18} y={29} r={6.5} />
        <Text x={56} y={15} width={18} />
        <Text x={53} y={22} width={12} />
      </>
    ),
  },
];

const TEXTS: Choice<TextPlace>[] = [
  {
    value: "beside",
    label: "games.overlay.text.beside",
    drawing: (
      <>
        <Result x={22} y={20} size={18} />
        <Text x={49} y={20} width={24} />
      </>
    ),
  },
  {
    value: "below",
    label: "games.overlay.text.below",
    drawing: (
      <>
        <Result x={36} y={15} size={18} />
        <Text x={36} y={31} width={26} />
      </>
    ),
  },
  {
    value: "none",
    label: "games.overlay.picturesOnly",
    drawing: <Result x={36} y={20} size={22} />,
  },
];

const SIZES: { value: GamesOverlaySize; label: MessageKey; scale: number }[] = [
  { value: "small", label: "games.overlay.size.small", scale: 1 },
  { value: "medium", label: "games.overlay.size.medium", scale: 1.35 },
  { value: "large", label: "games.overlay.size.large", scale: 1.7 },
];

const COLORS = [
  { key: "text_color", label: "games.overlay.color.text" },
  { key: "accent_color", label: "games.overlay.color.accent" },
  { key: "arrow_color", label: "games.overlay.color.arrow" },
] as const;

type TilesProps<T extends string> = {
  // Of its radios
  name: string;
  label: string;
  value: T;
  options: { value: T; label: string; drawing: ReactNode }[];
  // Names under the drawings; without, only on hover and for screen readers
  named?: boolean;
  onChange: (value: T) => void;
};

/** A choice of drawings: native radios, so the arrow keys go through them. */
function Tiles<T extends string>({
  name,
  label,
  value,
  options,
  named,
  onChange,
}: TilesProps<T>) {
  return (
    <Field label={label} className={named ? undefined : styles.inline}>
      <div className={styles.tiles}>
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(studio.shape_tile, styles.tile)}
            title={named ? undefined : option.label}
          >
            <input
              type="radio"
              name={`games-overlay-${name}`}
              className={studio.shape_input}
              aria-label={option.label}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.drawing}
            {named && <span aria-hidden>{option.label}</span>}
          </label>
        ))}
      </div>
    </Field>
  );
}

const drawn = (drawing: ReactNode) => (
  <svg viewBox="0 0 72 40" fill="currentColor" aria-hidden>
    {drawing}
  </svg>
);

type Props = {
  look: GamesOverlay;
  onChange: (recipe: Recipe<GamesOverlay>) => void;
};

/** How the whole overlay looks, while no action is picked. */
export function LookSettings({ look, onChange }: Props) {
  const t = useT();
  const horizontal = look.layout === "horizontal";
  const choices = <T extends string>(options: Choice<T>[]) =>
    options.map(({ value, label, drawing }) => ({
      value,
      label: t(label),
      drawing: drawn(drawing),
    }));

  return (
    <>
      <div className={studio.panel_header}>
        <h3 className={studio.panel_title}>{t("games.overlay.look")}</h3>
      </div>
      <div className={studio.settings}>
        <Tiles
          name="layout"
          label={t("games.overlay.layout")}
          named
          value={look.layout}
          options={choices(LAYOUTS)}
          onChange={(layout) =>
            onChange((l) => {
              l.layout = layout;
            })
          }
        />
        <Tiles
          name="format"
          label={t("games.overlay.format")}
          named
          value={look.format}
          options={choices(FORMATS)}
          onChange={(format) =>
            onChange((l) => {
              l.format = format;
            })
          }
        />
        <Tiles
          name="text"
          label={t("games.overlay.color.text")}
          named
          value={textPlace(look)}
          options={choices(TEXTS)}
          onChange={(place) => onChange((l) => setTextPlace(l, place))}
        />
        <Tiles
          name="columns"
          label={t(
            horizontal ? "games.overlay.rowCount" : "games.overlay.columns",
          )}
          value={String(look.columns)}
          options={Array.from(
            { length: GAMES_OVERLAY_MAX_COLUMNS },
            (_, i) => ({
              value: String(i + 1),
              label: String(i + 1),
              drawing: <span>{i + 1}</span>,
            }),
          )}
          onChange={(columns) =>
            onChange((l) => {
              l.columns = Number(columns);
            })
          }
        />
        <Tiles
          name="event-size"
          label={t("games.overlay.eventPictures")}
          value={look.event_size}
          options={SIZES.map(({ value, label, scale }) => ({
            value,
            label: t(label),
            drawing: (
              <svg viewBox="0 0 24 24" width={24} height={24} aria-hidden>
                <circle cx={12} cy={12} r={5 * scale} fill="currentColor" />
              </svg>
            ),
          }))}
          onChange={(size) =>
            onChange((l) => {
              l.event_size = size;
            })
          }
        />
        <Tiles
          name="count-size"
          label={t("games.overlay.counts")}
          value={look.count_size}
          options={SIZES.map(({ value, label, scale }) => ({
            value,
            label: t(label),
            drawing: (
              <span className={styles.count} style={{ fontSize: 10 * scale }}>
                64
              </span>
            ),
          }))}
          onChange={(size) =>
            onChange((l) => {
              l.count_size = size;
            })
          }
        />
        <Field label={t("games.overlay.font")}>
          <FontSelect
            value={look.font}
            onChange={(font) =>
              onChange((l) => {
                l.font = font;
              })
            }
          />
          {/* Tokio's own font comes with the overlay */}
          {look.font && <p className={studio.note}>{t("common.fontsNote")}</p>}
        </Field>
        <Field label={t("games.overlay.colors")}>
          <div className={styles.colors}>
            {/* Stickers have no arrow */}
            {COLORS.filter(
              ({ key }) => key !== "arrow_color" || look.format === "arrow",
            ).map(({ key, label }) => (
              <Field key={key} label={t(label)} className={styles.color}>
                <Color
                  value={look[key]}
                  onChange={(color) =>
                    onChange((l) => {
                      l[key] = color;
                    })
                  }
                />
              </Field>
            ))}
          </div>
        </Field>
      </div>
    </>
  );
}
