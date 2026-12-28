import { MessageKey } from "@/common/i18n";
import {
  STUDIO_KINDS,
  STUDIO_MAX_ELEMENTS,
  STUDIO_MAX_GROUPS,
  StudioElement,
  StudioGroup,
  StudioItem,
  StudioSize,
} from "@/common/schemas";
import { CustomGift, TOKIO_EVENTS } from "@/common/types";
import { triggersFor } from "@/common/util";
import { AddMenuButton, Btn } from "@/components";
import { usePlatforms } from "@/context/platforms";
import { cx } from "@/helper/cx";
import { useMenu } from "@/hooks";
import { useT } from "@/ui/i18n";
import {
  DragEvent,
  KeyboardEvent,
  MouseEvent,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  FiChevronDown,
  FiChevronRight,
  FiEye,
  FiEyeOff,
  FiLock,
  FiTrash2,
  FiUnlock,
} from "react-icons/fi";
import { LuGripVertical } from "react-icons/lu";
import { AddedKind, findElement, KIND_NAMES } from "./helper";
import { LayerThumb } from "./LayerThumb";
import styles from "./studioeditor.module.css";

// An eye's name with both views
const HIDE_IN: Record<StudioSize, MessageKey> = {
  portrait: "studio.editor.hideInPortrait",
  landscape: "studio.editor.hideInLandscape",
};

export type GroupFlags = Partial<Pick<StudioGroup, "locked" | "hidden">>;
export type ElementFlags = Partial<Pick<StudioElement, "locked" | "hidden">>;

type Props = {
  // Back to front, as the overlay keeps them, and so are groups' elements
  items: StudioItem[];
  // The selected groups' and elements' ids
  selected: string[];
  // What each element's and group's row says: its name, its kind and When
  // for screen readers, and the event it reacts to, null when it doesn't
  names: Record<string, { name: string; meta: string; when: string | null }>;
  // For the pictures of the gifts elements show
  gifts: CustomGift[];
  // The group the menu adds to, none to add on its own
  target: StudioGroup | undefined;
  // Picks these groups and elements, [] to let go of the selection
  onSelect: (ids: string[]) => void;
  onAddGroup: () => void;
  onAdd: (kind: AddedKind) => void;
  // Deletes groups with their elements, and elements
  onDelete: (ids: string[]) => void;
  // The list's view, which Undo leaves alone
  onFold: (groupId: string, folded: boolean) => void;
  onFlags: (groupId: string, flags: GroupFlags) => void;
  onElementFlags: (elementId: string, flags: ElementFlags) => void;
  // Moves a group or an element on its own to `to`, an index of the items
  // back to front
  onMoveItem: (id: string, to: number) => void;
  // Moves an element into a group, or on its own with null, at `at`: an
  // index back to front of that group's elements, or of the items, once the
  // element is taken out
  onMoveElement: (id: string, groupId: string | null, at: number) => void;
  // One step toward the front (1) or the back (-1), in or out of groups
  onStepElement: (id: string, by: 1 | -1) => void;
  // The canvas shown of an overlay with both views, whose eyes hide in it
  // only; null with one view
  view: StudioSize | null;
};

// The row the dragged one is over: an item's (a group's, or an element's
// on its own), or an element's in a group. `edge` is a group row's top
// quarter, which drops in front of the group instead of into it, and
// `lower` the lower half of an element's row in a group, which drops
// behind it instead of in front. Off the rows, it's between items, in front
// of the one `between` names, or past the last with null: on its own
// there, out of any group.
type Over =
  | { item: string; element?: string; edge?: boolean; lower?: boolean }
  | { between: string | null };

// Tells two of them apart
const overKey = (over: Over | undefined) =>
  !over
    ? ""
    : "between" in over
      ? `between ${over.between}`
      : `${over.item} ${over.element} ${!!over.edge} ${!!over.lower}`;

// Where a drop lands: the line on what it lands next to, and the move. The
// line is `outer` when the drop lands among the items: around a group's
// tray rather than on its row.
type Plan = {
  on: string;
  line: "before" | "after";
  outer?: boolean;
  run: () => void;
};

// The keys a row's select button takes
const KEYS = "ArrowUp ArrowDown ArrowLeft ArrowRight Home End Delete Backspace";

// Up the list is toward the front
const stepOf = (e: KeyboardEvent) =>
  e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;

/**
 * The overlay's groups and the elements on their own as a tree, the front
 * on top, each group with its elements under it: select one or several,
 * fold, lock or hide a group, lock or hide an element, drag a grip or use
 * its arrows to reorder, and add or delete from the header.
 */
export function LayersPanel({
  items,
  selected,
  names,
  gifts,
  target,
  onSelect,
  onAddGroup,
  onAdd,
  onDelete,
  onFold,
  onFlags,
  onElementFlags,
  onMoveItem,
  onMoveElement,
  onStepElement,
  view,
}: Props) {
  const t = useT();
  const menu = useMenu();
  const caption = useId();
  // A gift's picture needs a platform that sends gifts: TikTok or YouTube
  const sendsGifts = triggersFor(usePlatforms()).includes(TOKIO_EVENTS.GIFT);
  const kinds: AddedKind[] = [
    ...STUDIO_KINDS.filter((kind) => kind !== "gift" || sendsGifts),
    "web",
  ];
  const list = useRef<HTMLUListElement>(null);
  // The row being dragged, whether it's a group's, and the row it's over
  const [drag, setDrag] = useState<{
    id: string;
    group: boolean;
    over?: Over;
  } | null>(null);

  // Top = front
  const rows = items.toReversed();
  const groups = items.filter((item) => item.kind === "group");
  const groupName = (group: StudioGroup) =>
    group.name.trim() || t("studio.editor.untitledGroup");
  // Every row in the list's order, to tell which way a drag goes
  const order = rows.flatMap((item) => [
    item.id,
    ...(item.kind === "group" && !item.folded
      ? item.elements.toReversed().map((e) => e.id)
      : []),
  ]);

  const groupsFull = groups.length >= STUDIO_MAX_GROUPS;
  const elementsFull =
    items.reduce(
      (n, item) => n + (item.kind === "group" ? item.elements.length : 1),
      0,
    ) >= STUDIO_MAX_ELEMENTS;
  const add = t("studio.editor.addGroup");
  const reorder = t("studio.editor.move");
  const fold = t("studio.editor.fold");
  const lock = t("studio.editor.lock");
  // With both views, an eye hides in the one shown
  const hideIn = view && t(HIDE_IN[view]);
  const hide = hideIn ?? t("studio.editor.hide");
  const lockElement = t("studio.editor.lockElement");
  const hideElement = hideIn ?? t("studio.editor.hideElement");

  // A lock and an eye, Paper when on and muted when off
  const toggles = (
    flags: { locked: boolean; hidden: boolean },
    labels: { lock: string; hide: string },
    set: (flags: ElementFlags) => void,
  ) => (
    <>
      <Btn
        variant="icon"
        tabIndex={-1}
        className={cx(styles.toggle, flags.locked && styles.toggle_on)}
        title={labels.lock}
        aria-label={labels.lock}
        aria-pressed={flags.locked}
        onClick={() => set({ locked: !flags.locked })}
      >
        {flags.locked ? <FiLock size={16} /> : <FiUnlock size={16} />}
      </Btn>
      <Btn
        variant="icon"
        tabIndex={-1}
        className={cx(styles.toggle, flags.hidden && styles.toggle_on)}
        title={labels.hide}
        aria-label={labels.hide}
        aria-pressed={flags.hidden}
        onClick={() => set({ hidden: !flags.hidden })}
      >
        {flags.hidden ? <FiEyeOff size={16} /> : <FiEye size={16} />}
      </Btn>
    </>
  );

  // The list is one Tab stop: the front-most selected row, else the top one
  const current = order.find((id) => selected.includes(id)) ?? order[0];

  // The one selected, null for none or several
  const single = selected.length === 1 ? selected[0] : null;
  const selectedGroup = groups.find((g) => g.id === single);
  const selectedElement =
    !selectedGroup && single !== null && findElement(items, single);
  const remove =
    selected.length > 1
      ? t("studio.multi.delete")
      : selectedGroup
        ? t("studio.editor.deleteGroup")
        : selectedElement
          ? t("studio.editor.deleteElement")
          : t("studio.editor.deleteNone");

  // Shift or Ctrl (Cmd) and a click toggles a row in or out of the
  // selection; a plain click selects it alone. An element can't be selected
  // with its group, so one toggled in takes its group's place, as a group
  // toggled in takes its elements'.
  const pick = (e: MouseEvent, id: string, holder: string | null) => {
    if (!(e.shiftKey || e.ctrlKey || e.metaKey)) {
      onSelect([id]);
    } else if (selected.includes(id)) {
      onSelect(selected.filter((s) => s !== id));
    } else {
      onSelect([...selected.filter((s) => s !== holder), id]);
    }
  };

  const plan = ((): Plan | null => {
    const over = drag?.over;
    if (!drag || !over) return null;
    if ("between" in over) {
      // In front of the item under the pointer's gap, or past the last: the
      // back. Positions count back to front, without the one dragged.
      const below = items.find((i) => i.id === over.between);
      if (below?.id === drag.id) return null;
      const rest = items.filter((i) => i.id !== drag.id);
      const at = below ? rest.indexOf(below) + 1 : 0;
      if (items.findIndex((i) => i.id === drag.id) === at) return null;
      return {
        on: below?.id ?? rows[rows.length - 1].id,
        line: below ? "before" : "after",
        outer: true,
        run: () =>
          drag.group
            ? onMoveItem(drag.id, at)
            : onMoveElement(drag.id, null, at),
      };
    }
    const to = items.findIndex((i) => i.id === over.item);
    const item = items[to];
    if (drag.group) {
      const from = items.findIndex((i) => i.id === drag.id);
      if (from === to) return null;
      return {
        on: over.item,
        // It takes that item's place, from below or above
        line: to > from ? "before" : "after",
        outer: true,
        run: () => onMoveItem(drag.id, to),
      };
    }
    const down = (id: string) => order.indexOf(drag.id) < order.indexOf(id);
    if (item.kind === "group" && over.element !== undefined) {
      if (over.element === drag.id) return null;
      // Below it, from its row's lower half, is behind it: that's how a drag
      // from under the group gets to its back
      const rest = item.elements.filter((e) => e.id !== drag.id);
      const at =
        rest.findIndex((e) => e.id === over.element) + (over.lower ? 0 : 1);
      if (item.elements.findIndex((e) => e.id === drag.id) === at) return null;
      return {
        on: over.element,
        line: over.lower ? "after" : "before",
        run: () => onMoveElement(drag.id, item.id, at),
      };
    }
    if (item.kind === "group" && !over.edge) {
      // In front in that group, unless it's there already
      if (item.elements.at(-1)?.id === drag.id) return null;
      return {
        on: item.id,
        line: "after",
        run: () =>
          onMoveElement(
            drag.id,
            item.id,
            item.elements.filter((e) => e.id !== drag.id).length,
          ),
      };
    }
    // On its own: in front of a group, or in an element's place
    if (item.id === drag.id) return null;
    const rest = items.filter((i) => i.id !== drag.id);
    const at = rest.indexOf(item);
    if (item.kind === "group") {
      if (items[to + 1]?.id === drag.id) return null;
      return {
        on: item.id,
        line: "before",
        outer: true,
        run: () => onMoveElement(drag.id, null, at + 1),
      };
    }
    const below = down(item.id);
    return {
      on: item.id,
      line: below ? "after" : "before",
      outer: true,
      run: () => onMoveElement(drag.id, null, below ? at : at + 1),
    };
  })();

  // The line where the drop lands: on a row, or when it lands among the
  // items, in the gap by a group's tray or an element's row on its own, so
  // it's plain the drop leaves any group
  const lineOf = (on: string, outer: boolean) => {
    if (plan?.on !== on || !!plan.outer !== outer) return undefined;
    if (outer) {
      return plan.line === "before" ? styles.drop_before : styles.drop_after;
    }
    return plan.line === "before" ? styles.layer_before : styles.layer_after;
  };

  const changeOver = (over: Over) => {
    if (drag && overKey(drag.over) !== overKey(over)) {
      setDrag({ ...drag, over });
    }
  };

  const dragOver = (
    e: DragEvent<HTMLElement>,
    over: { item: string; element?: string },
  ) => {
    if (!drag) return;
    const box = e.currentTarget.getBoundingClientRect();
    const edge =
      over.element === undefined && e.clientY < box.top + box.height / 4;
    const lower =
      over.element !== undefined && e.clientY > box.top + box.height / 2;
    changeOver({ ...over, edge, lower });
  };

  const startDrag = (e: DragEvent<HTMLElement>, id: string, group: boolean) => {
    // The whole row follows the pointer, held where it was grabbed
    const row = e.currentTarget.closest<HTMLElement>("[data-row]")!;
    const box = row.getBoundingClientRect();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setDragImage(row, e.clientX - box.left, e.clientY - box.top);
    setDrag({ id, group });
  };

  const step = (e: KeyboardEvent, id: string, move: (by: 1 | -1) => void) => {
    const by = stepOf(e);
    if (!by) return;
    e.preventDefault();
    // Synchronous, so its grip takes the focus back: a row that moves drops
    // it on <body>, and one that goes in or out of a group is a new row
    flushSync(() => move(by));
    list.current?.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus();
  };

  // Delete, and Backspace (a Mac's delete key), remove the selection as the
  // trash does. The focus goes on to the row after the last one going, or
  // before it at the end, so the keyboard can go on.
  const removeByKey = (e: KeyboardEvent) => {
    if (e.key !== "Delete" && e.key !== "Backspace") return;
    if (selected.length === 0) return;
    e.preventDefault();
    const gone = new Set([
      ...selected,
      ...groups
        .filter((g) => selected.includes(g.id))
        .flatMap((g) => g.elements.map((element) => element.id)),
    ]);
    const ids = Array.from(
      list.current?.querySelectorAll<HTMLElement>("[data-select]") ?? [],
    ).map((button) => button.dataset.select!);
    const at = Math.max(...ids.map((id, i) => (gone.has(id) ? i : -1)));
    const next =
      ids.slice(at + 1).find((id) => !gone.has(id)) ??
      ids
        .slice(0, Math.max(at, 0))
        .reverse()
        .find((id) => !gone.has(id));
    flushSync(() => onDelete(selected));
    if (next) {
      list.current
        ?.querySelector<HTMLElement>(`[data-select="${next}"]`)
        ?.focus();
    }
  };

  // Up and Down (Home, End) select the row above or below, as LIVE history's
  // list does; Left and Right go through a row's buttons. The grip keeps Up
  // and Down to move its row.
  const roam = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.defaultPrevented || !(e.target instanceof HTMLElement)) return;
    const row = e.target.closest<HTMLElement>("[data-row]");
    if (!row) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const buttons = Array.from(row.querySelectorAll<HTMLElement>("button"));
      const at = buttons.indexOf(e.target) + (e.key === "ArrowLeft" ? -1 : 1);
      if (at < 0 || at >= buttons.length) return;
      e.preventDefault();
      buttons[at].focus();
      return;
    }
    const at = order.indexOf(row.dataset.row!);
    const to =
      e.key === "ArrowUp"
        ? at - 1
        : e.key === "ArrowDown"
          ? at + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? order.length - 1
              : -1;
    const id = order[to];
    if (id === undefined) return;
    e.preventDefault();
    onSelect([id]);
    list.current?.querySelector<HTMLElement>(`[data-select="${id}"]`)?.focus();
  };

  const grip = (id: string, group: boolean, move: (by: 1 | -1) => void) => (
    <Btn
      variant="icon"
      tabIndex={-1}
      className={styles.grip}
      title={reorder}
      aria-label={reorder}
      aria-keyshortcuts="ArrowUp ArrowDown"
      data-grip={id}
      draggable
      onDragStart={(e) => startDrag(e, id, group)}
      onKeyDown={(e) => step(e, id, move)}
    >
      <LuGripVertical size={16} />
    </Btn>
  );

  // An element's row, in its group's list or on its own in the top one
  const elementRow = (element: StudioElement, item: string) => {
    const { name, meta, when } = names[element.id];
    const inGroup = item !== element.id;
    return (
      <li
        key={element.id}
        data-row={element.id}
        className={cx(
          styles.layer,
          styles.element_row,
          element.hidden && styles.element_hidden,
          selected.includes(element.id) && styles.layer_selected,
          drag?.id === element.id && styles.layer_dragged,
          lineOf(element.id, !inGroup),
        )}
        data-item={inGroup ? undefined : element.id}
        onDragOver={(e) =>
          dragOver(e, inGroup ? { item, element: element.id } : { item })
        }
      >
        {grip(element.id, false, (by) => onStepElement(element.id, by))}
        <button
          type="button"
          className={styles.layer_select}
          aria-pressed={selected.includes(element.id)}
          aria-keyshortcuts={KEYS}
          tabIndex={element.id === current ? 0 : -1}
          data-select={element.id}
          onClick={(e) => pick(e, element.id, inGroup ? item : null)}
        >
          <LayerThumb element={element} gifts={gifts} />
          <span className={styles.layer_text}>
            <span className={styles.layer_name}>{name}</span>
            {/* Read as two phrases, not one run-on word */}{" "}
            {/* The picture says the kind, so its words are for screen readers */}
            <span className={styles.sr_only}>{meta}</span>
            {when && (
              <span className={styles.layer_when} aria-hidden>
                {when}
              </span>
            )}
          </span>
        </button>
        {toggles(element, { lock: lockElement, hide: hideElement }, (flags) =>
          onElementFlags(element.id, flags),
        )}
      </li>
    );
  };

  const groupItem = (group: StudioGroup) => {
    const index = items.indexOf(group);
    const name = groupName(group);
    const { when } = names[group.id];
    const shown = !group.folded && group.elements.length > 0;
    return (
      <li
        key={group.id}
        className={cx(
          styles.group_item,
          selected.includes(group.id) && styles.group_selected,
          group.hidden && styles.group_hidden,
          drag?.id === group.id && styles.layer_dragged,
          lineOf(group.id, true),
        )}
        data-item={group.id}
      >
        <div
          data-row={group.id}
          className={cx(
            styles.layer,
            styles.group_row,
            selected.includes(group.id) && styles.layer_selected,
            lineOf(group.id, false),
          )}
          onDragOver={(e) => dragOver(e, { item: group.id })}
        >
          {grip(group.id, true, (by) => onMoveItem(group.id, index + by))}
          {group.elements.length > 0 ? (
            <Btn
              variant="icon"
              tabIndex={-1}
              title={fold}
              aria-label={fold}
              aria-expanded={!group.folded}
              onClick={() => onFold(group.id, !group.folded)}
            >
              {group.folded ? (
                <FiChevronRight size={16} />
              ) : (
                <FiChevronDown size={16} />
              )}
            </Btn>
          ) : (
            <span className={styles.fold_space} aria-hidden />
          )}
          <button
            type="button"
            className={styles.layer_select}
            aria-pressed={selected.includes(group.id)}
            aria-keyshortcuts={KEYS}
            tabIndex={group.id === current ? 0 : -1}
            data-select={group.id}
            onClick={(e) => pick(e, group.id, null)}
          >
            <span className={styles.layer_text}>
              <span className={styles.layer_name}>{name}</span>
              {/* Read as two phrases, not one run-on word */}{" "}
              {/* The event it reacts to, read by screen readers too */}
              {when && (
                <>
                  <span className={styles.layer_when}>{when}</span>{" "}
                </>
              )}
              {/* Shown while its elements aren't under it */}
              <span className={shown ? styles.sr_only : styles.layer_count}>
                {t("studio.editor.elements", { count: group.elements.length })}
              </span>
            </span>
          </button>
          {toggles(group, { lock, hide }, (flags) => onFlags(group.id, flags))}
        </div>

        {shown && (
          <ul className={styles.elements} aria-label={name}>
            {group.elements
              .toReversed()
              .map((element) => elementRow(element, group.id))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className={styles.panel}>
      <div className={styles.panel_header}>
        <h3 className={styles.panel_title}>{t("studio.editor.elementList")}</h3>
        <div className={styles.panel_actions}>
          <AddMenuButton
            label={add}
            menu={menu}
            className={styles.menu_anchor}
            menuClassName={styles.menu}
          >
            <div
              role="group"
              aria-labelledby={caption}
              className={styles.menu_group}
            >
              <span id={caption} className={styles.menu_caption}>
                {target
                  ? t("studio.editor.addTo", { group: groupName(target) })
                  : t("studio.editor.addElement")}
              </span>
              {kinds.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={styles.menu_item}
                  disabled={elementsFull}
                  onClick={() => {
                    menu.close();
                    onAdd(kind);
                  }}
                >
                  {t(kind === "web" ? "studio.embed.web" : KIND_NAMES[kind])}
                </button>
              ))}
            </div>
            {/* Last: a first overlay needs an element before a group */}
            <button
              type="button"
              className={styles.menu_item}
              disabled={groupsFull}
              onClick={() => {
                menu.close();
                onAddGroup();
              }}
            >
              {t("studio.editor.newGroup")}
            </button>
            {(elementsFull || groupsFull) && (
              <p className={styles.menu_note}>
                {elementsFull
                  ? t("studio.editor.fullElements", {
                      max: String(STUDIO_MAX_ELEMENTS),
                    })
                  : t("studio.editor.full", {
                      max: String(STUDIO_MAX_GROUPS),
                    })}
              </p>
            )}
          </AddMenuButton>
          <Btn
            variant="icon"
            title={remove}
            aria-label={remove}
            disabled={selected.length === 0}
            // At once, a group with its elements too: Undo brings it back
            onClick={() => {
              if (selected.length > 0) onDelete(selected);
            }}
          >
            <FiTrash2 size={18} />
          </Btn>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className={styles.panel_empty}>{t("studio.editor.noElements")}</p>
      ) : (
        <ul
          ref={list}
          className={styles.layers}
          aria-label={t("studio.editor.elementList")}
          // Only a row's own drag drops here, not files or text
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            if (e.target instanceof Element && e.target.closest("[data-row]")) {
              return;
            }
            // Off the rows: in front of the first item below the pointer
            const items = list.current?.querySelectorAll<HTMLElement>(
              ":scope > [data-item]",
            );
            const below = Array.from(items ?? []).find(
              (node) => node.getBoundingClientRect().top >= e.clientY,
            );
            changeOver({ between: below?.dataset.item ?? null });
          }}
          onDrop={(e) => {
            if (!drag) return;
            e.preventDefault();
            plan?.run();
            setDrag(null);
          }}
          // Also when it's cancelled or dropped elsewhere: nothing moves
          onDragEnd={() => setDrag(null)}
          onKeyDown={(e) => {
            removeByKey(e);
            roam(e);
          }}
          // A click past the items, under them or between them, lets go of
          // the selection, as a click on the empty canvas does
          onClick={(e) => {
            if (
              e.target instanceof Element &&
              !e.target.closest("[data-item]")
            ) {
              onSelect([]);
            }
          }}
        >
          {rows.map((item) =>
            item.kind === "group" ? groupItem(item) : elementRow(item, item.id),
          )}
        </ul>
      )}
    </div>
  );
}
