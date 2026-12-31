import { GameAction, GameId, GamesOverlay } from "@/common/schemas";
import { getGameOverlayURL } from "@/common/util";
import { Btn, CopyButton } from "@/components";
import { cx } from "@/helper/cx";
import studio from "@/pages/StudioEditor/studioeditor.module.css";
import { useT } from "@/ui/i18n";
import { DragEvent, KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { LuGripVertical, LuImage } from "react-icons/lu";
import styles from "./gameoverlay.module.css";
import { columnOf } from "./helper";

// What a row says of its action: its name on the overlay, its event and its
// picture, "" for none
export type ActionText = { name: string; event: string; picture: string };

type Props = {
  game: GameId;
  // The game's, in order
  actions: GameAction[];
  look: GamesOverlay;
  // By id
  texts: Record<string, ActionText>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onShow: (id: string, show: boolean) => void;
  // Puts an action in a column, before another or last with null
  onPlace: (id: string, column: number, before: string | null) => void;
};

// Where the dragged row lands: in a column, before the row `before` names or
// last with null
type Spot = { column: number; before: string | null };

/**
 * The game's actions by the column of the overlay they show in, in order:
 * pick one to edit it, hide it, or drag its grip (or use its arrows) to
 * reorder, into another column too. Each column has its URL to copy.
 */
export function ActionsPanel({
  game,
  actions,
  look,
  texts,
  selected,
  onSelect,
  onShow,
  onPlace,
}: Props) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; over?: Spot } | null>(null);
  const { columns } = look;
  const horizontal = look.layout === "horizontal";
  const groups = Array.from({ length: columns }, (_, i) =>
    actions.filter((action) => columnOf(action, columns) === i + 1),
  );
  // As the list shows them
  const order = groups.flat().map((action) => action.id);

  // A drop that would leave it where it is shows no line, nor one in a column
  // an AI took away meanwhile
  const spot = ((): Spot | null => {
    if (!drag?.over || drag.over.column > columns) return null;
    const { column, before } = drag.over;
    const ids = groups[column - 1].map((action) => action.id);
    const at = ids.indexOf(drag.id);
    const next = ids[at + 1] ?? null;
    return at !== -1 && (before === drag.id || before === next)
      ? null
      : drag.over;
  })();
  const over = (e: DragEvent, column: number, before: string | null) => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    if (drag.over?.column !== column || drag.over.before !== before)
      setDrag({ ...drag, over: { column, before } });
  };

  // A step up or down, into the next column past the end of its own
  const step = (action: GameAction, by: 1 | -1) => {
    const column = columnOf(action, columns);
    const ids = groups[column - 1].map((a) => a.id);
    const at = ids.indexOf(action.id);
    if (by === -1 && at > 0) onPlace(action.id, column, ids[at - 1]);
    else if (by === -1 && column > 1) onPlace(action.id, column - 1, null);
    else if (by === 1 && at < ids.length - 1)
      onPlace(action.id, column, ids[at + 2] ?? null);
    else if (by === 1 && column < columns)
      onPlace(action.id, column + 1, groups[column][0]?.id ?? null);
  };

  // Up and Down go through the rows, as in Overlay Studio's list. A grip
  // keeps them to move its row.
  const roam = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || !(e.target instanceof HTMLElement)) return;
    const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    const id = e.target.closest<HTMLElement>("[data-action]")?.dataset.action;
    const next = by && id ? order[order.indexOf(id) + by] : undefined;
    if (!next) return;
    e.preventDefault();
    onSelect(next);
    list.current
      ?.querySelector<HTMLElement>(`[data-action="${next}"] [aria-pressed]`)
      ?.focus();
  };

  const row = (action: GameAction, column: number, index: number) => {
    const { name, event, picture } = texts[action.id];
    const reorder = t("games.overlay.move");
    const next = groups[column - 1][index + 1]?.id ?? null;
    const { show } = action.overlay;
    const last = index === groups[column - 1].length - 1;
    return (
      <li
        key={action.id}
        data-action={action.id}
        className={cx(
          studio.layer,
          styles.row,
          (!show || !action.enabled) && studio.element_hidden,
          selected === action.id && studio.layer_selected,
          drag?.id === action.id && studio.layer_dragged,
          spot?.column === column &&
            (spot.before === action.id
              ? studio.layer_before
              : last && spot.before === null && studio.layer_after),
        )}
        onDragOver={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const lower = e.clientY > box.top + box.height / 2;
          over(e, column, lower ? next : action.id);
        }}
      >
        <Btn
          variant="icon"
          className={studio.grip}
          title={reorder}
          aria-label={reorder}
          aria-keyshortcuts="ArrowUp ArrowDown"
          data-grip={action.id}
          draggable
          onDragStart={(e) => {
            // The whole row follows the pointer, held where it was grabbed
            const held = e.currentTarget.closest("li")!;
            const box = held.getBoundingClientRect();
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setDragImage(
              held,
              e.clientX - box.left,
              e.clientY - box.top,
            );
            setDrag({ id: action.id });
          }}
          onKeyDown={(e) => {
            const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
            if (!by) return;
            e.preventDefault();
            // Synchronous, so its grip takes the focus back: a row that moves
            // drops it on <body>
            flushSync(() => step(action, by));
            list.current
              ?.querySelector<HTMLElement>(`[data-grip="${action.id}"]`)
              ?.focus();
          }}
        >
          <LuGripVertical size={16} />
        </Btn>
        <button
          type="button"
          className={studio.layer_select}
          aria-pressed={selected === action.id}
          onClick={() => onSelect(action.id)}
        >
          <span className={cx(studio.thumb, styles.thumb)} aria-hidden>
            {picture ? <img src={picture} alt="" /> : <LuImage size={16} />}
          </span>
          <span className={studio.layer_text}>
            <span className={studio.layer_name}>
              {name || t("games.overlay.noName")}
            </span>{" "}
            <span className={studio.layer_when}>
              {action.enabled ? event : t("games.overlay.off")}
            </span>
          </span>
        </button>
        <Btn
          variant="icon"
          className={cx(studio.toggle, !show && studio.toggle_on)}
          title={t("games.overlay.hide")}
          aria-label={t("games.overlay.hide")}
          aria-pressed={!show}
          onClick={() => onShow(action.id, !show)}
        >
          {show ? <FiEye size={16} /> : <FiEyeOff size={16} />}
        </Btn>
      </li>
    );
  };

  return (
    <div className={studio.panel}>
      <div className={studio.panel_header}>
        <h3 className={studio.panel_title}>{t("games.actions.title")}</h3>
      </div>
      <div
        ref={list}
        className={styles.groups}
        onKeyDown={roam}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          if (spot) onPlace(drag.id, spot.column, spot.before);
          setDrag(null);
        }}
        // Also when it's cancelled or dropped elsewhere: nothing moves
        onDragEnd={() => setDrag(null)}
        // A click past the rows lets go of the one picked, as in Overlay
        // Studio's list
        onClick={(e) => {
          if (
            e.target instanceof Element &&
            !e.target.closest("[data-action], button")
          )
            onSelect(null);
        }}
      >
        {groups.map((group, i) => {
          const n = String(i + 1);
          const name = horizontal
            ? t("games.overlay.rowN", { row: n })
            : t("games.overlay.columnN", { column: n });
          return (
            <section
              key={i}
              aria-label={columns > 1 ? name : undefined}
              // Past its rows: last in it
              onDragOver={(e) => over(e, i + 1, null)}
            >
              {columns > 1 && (
                <header className={styles.group_header}>
                  <h4>{name}</h4>
                  <CopyButton
                    value={getGameOverlayURL(game, i + 1)}
                    title={
                      horizontal
                        ? t("games.overlay.copyRowURL", { row: n })
                        : t("games.overlay.copyColumnURL", { column: n })
                    }
                  />
                </header>
              )}
              {group.length > 0 ? (
                <ul className={styles.rows}>
                  {group.map((action, index) => row(action, i + 1, index))}
                </ul>
              ) : (
                <p
                  className={cx(
                    styles.group_empty,
                    spot?.column === i + 1 && styles.group_over,
                  )}
                >
                  {t("games.overlay.dropHere")}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
