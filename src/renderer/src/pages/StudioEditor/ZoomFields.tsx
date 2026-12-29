import { StudioElementOf } from "@/common/schemas";
import { embedSize, embedZoom } from "@/common/studio/stage";
import { Field, NumberInput } from "@/components";
import { useT } from "@/ui/i18n";
import styles from "./studioeditor.module.css";

type Overlay = StudioElementOf<"overlay">;

// As far as a browser zooms, in %. No lower: typing 100 goes through 1 and
// 10, which would lay the page out many times as big as its box.
const MIN = 25;
const MAX = 500;

type Props = {
  element: Overlay;
  onChange: (element: Overlay) => void;
};

/**
 * How big an embed's page shows in its box, 100 for its own size. A lower
 * zoom gives it more room in the same box, so what was cut off shows.
 */
export function ZoomFields({ element, onChange }: Props) {
  const t = useT();
  const whole = embedSize(element, element.crop);
  const zoom = Math.max(
    1,
    Math.round(embedZoom(whole, element.viewport) * 100),
  );
  // To 2 decimals, so the zoom typed reads back the same
  const room = (px: number, percent: number) =>
    Math.round((px * 10_000) / percent) / 100;

  return (
    <div className={styles.pair}>
      <Field label={t("studio.fields.zoom")}>
        <NumberInput
          scrub
          integer
          // A box dragged past them shows its own
          min={Math.min(MIN, zoom)}
          max={Math.max(MAX, zoom)}
          value={zoom}
          onChange={(percent) =>
            onChange({
              ...element,
              viewport: {
                width: room(whole.width, percent),
                height: room(whole.height, percent),
              },
            })
          }
        />
      </Field>
    </div>
  );
}
