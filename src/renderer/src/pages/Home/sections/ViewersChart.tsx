import { cx, formatDuration, formatStat } from "@/helper";
import { useLanguage, useT } from "@/ui/i18n";
import { useState } from "react";
import styles from "../home.module.css";
import { viewerBars } from "../helper";

interface Props {
  // Each minute's highest count since the LIVE started, the current one last
  viewers: number[];
  // The platform's count now, which stands in for the current minute
  liveCount: number;
}

// A bar a minute from the LIVE's start, 0 on the floor and the peak on top,
// the current one rose, and a mark for each minute still to come. Hover is
// pointer only: the hero and Peak say the numbers.
export function ViewersChart({ viewers, liveCount }: Props) {
  const t = useT();
  const language = useLanguage();
  const [hovered, setHovered] = useState<number | null>(null);
  const { bars, slots, minutes } = viewerBars([
    ...viewers.slice(0, -1),
    liveCount,
  ]);
  const peak = Math.max(...bars);
  // The middle of a bar, across the chart
  const middle = (bar: number) => ((bar + 0.5) / slots) * 100;
  const over = middle(bars.indexOf(peak));
  const now = bars.length - 1;
  const count = hovered === null ? undefined : bars[hovered];

  return (
    <div className={styles.chart}>
      <div className={styles.plot}>
        {/* Over its bar, moved by its own share of the way across, so it never
            leaves the chart. The first minute's is the hero itself. */}
        {bars.length > 1 && (
          <p
            className={styles.peak}
            style={{ left: `${over}%`, translate: `-${over}%` }}
          >
            {t("home.pulse.peak")}{" "}
            <span
              className={styles.peak_value}
              title={formatStat(peak, language).full}
            >
              {formatStat(peak, language).short}
            </span>
          </p>
        )}

        <div
          className={styles.bars_row}
          role="img"
          aria-label={t("home.pulse.chart")}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = box.width ? (e.clientX - box.left) / box.width : 0;
            const bar = Math.floor(Math.min(Math.max(at, 0), 0.999) * slots);
            setHovered(bar <= now ? bar : null);
          }}
          onPointerLeave={() => setHovered(null)}
        >
          {Array.from({ length: slots }, (_, i) => (
            <span
              key={i}
              className={cx(
                styles.bar,
                i < bars.length && styles.bar_past,
                i === now && styles.bar_now,
                i === hovered && styles.bar_hovered,
              )}
              style={
                i < bars.length && peak > 0
                  ? { height: `${(bars[i] / peak) * 100}%` }
                  : undefined
              }
            />
          ))}

          {count !== undefined && hovered !== null && (
            <span
              className={styles.tooltip}
              // Toward the middle, so it never leaves the chart
              style={{
                left: `${middle(hovered)}%`,
                translate: middle(hovered) > 50 ? "calc(-100% - 12px)" : "12px",
              }}
            >
              <span className={styles.tooltip_value}>
                {formatStat(count, language).full}
              </span>
              <span className={styles.tooltip_time}>
                {formatDuration(hovered * minutes * 60_000)}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* How long the whole row is */}
      <p className={styles.span} aria-hidden="true">
        {new Intl.NumberFormat(language, {
          style: "unit",
          unit: slots < 60 ? "minute" : "hour",
          unitDisplay: "long",
        }).format(slots < 60 ? slots : minutes)}
      </p>
    </div>
  );
}
