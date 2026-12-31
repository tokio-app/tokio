import { GameId, GamesOverlay } from "@/common/schemas";
import { GameOverlayRow } from "@/common/types";
import { cx } from "@/helper/cx";
import { useT } from "@/ui/i18n";
import isEqual from "fast-deep-equal";
import { useState } from "react";
import { GameArt } from "../GameArt";
import styles from "../games.module.css";
import { OverlayPreview, RowBox } from "./OverlayPreview";

type Picking = {
  // The action picked, null for none, and what each one is called, by id
  selected: string | null;
  names: Record<string, string>;
  onSelect: (id: string | null) => void;
};

type Props = {
  game: GameId;
  look: GamesOverlay;
  // The game's rows
  rows: GameOverlayRow[];
  // The last row Test lit; a new object each press
  run: { id: string } | null;
  // Its rows can be picked, in the overlay's editor
  picking?: Picking;
};

/**
 * A game's overlay over Tokio's drawing of the game, each column in a part
 * of its own (each row under the last, when horizontal) as in a browser
 * source of that shape.
 */
export function OverlayStage({ game, look, rows, run, picking }: Props) {
  const t = useT();
  const horizontal = look.layout === "horizontal";
  return (
    <div
      className={styles.stage}
      role="group"
      aria-label={t("games.preview.label")}
      // A click past the rows lets go of the one picked
      onClick={(e) => {
        if (e.target instanceof Element && !e.target.closest("button"))
          picking?.onSelect(null);
      }}
    >
      <GameArt game={game} />
      {rows.length === 0 ? (
        <p className={styles.stage_empty}>{t("games.preview.empty")}</p>
      ) : (
        <div className={cx(styles.parts, horizontal && styles.parts_rows)}>
          {Array.from({ length: look.columns }, (_, i) => {
            const n = String(i + 1);
            return (
              <StagePart
                key={i}
                name={
                  look.columns === 1
                    ? null
                    : horizontal
                      ? t("games.overlay.rowN", { row: n })
                      : t("games.overlay.columnN", { column: n })
                }
                column={i + 1}
                look={look}
                rows={rows.filter((row) => row.column === i + 1)}
                run={run}
                picking={picking}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

// One column, and over each of its rows the button that picks it
function StagePart({
  name,
  column,
  look,
  rows,
  run,
  picking,
}: Omit<Props, "game"> & { name: string | null; column: number }) {
  const [boxes, setBoxes] = useState<RowBox[]>([]);
  const { selected = null, names, onSelect } = picking ?? {};
  return (
    <div className={styles.part}>
      {name && <span className={styles.part_name}>{name}</span>}
      <div className={styles.part_view}>
        {/* The buttons over its rows say what they are */}
        <div className={styles.part_drawn} aria-hidden={!!picking}>
          <OverlayPreview
            column={column}
            label={name ?? undefined}
            look={look}
            rows={rows}
            run={run}
            held={selected}
            onDraw={(drawn) =>
              setBoxes((last) => (isEqual(last, drawn) ? last : drawn))
            }
          />
        </div>
        {names &&
          boxes.map(({ id, x, y, width, height }) => (
            <button
              key={id}
              type="button"
              className={cx(
                styles.row_pick,
                id === selected && styles.row_picked,
              )}
              aria-label={names[id]}
              aria-pressed={id === selected}
              style={{ left: x, top: y, width, height }}
              onClick={() => onSelect?.(id)}
            />
          ))}
      </div>
    </div>
  );
}
