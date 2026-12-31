import { GameAction, GameOverlayItem, GamesOverlay } from "@/common/schemas";
import { ALERT_TRIGGER_LABELS, TOKIO_EVENTS } from "@/common/types";
import { Btn, Check, Field, Input, Select } from "@/components";
import { PanelHeader } from "@/pages/StudioEditor/ElementSettings";
import studio from "@/pages/StudioEditor/studioeditor.module.css";
import { useT } from "@/ui/i18n";
import { FiPlus } from "react-icons/fi";
import styles from "./gameoverlay.module.css";
import { columnOf } from "./helper";

type Props = {
  action: GameAction;
  look: GamesOverlay;
  // The event's own text and what the steps make, which show with nothing
  // typed
  event: string;
  steps: string;
  // Its picture and the picture's name, nothing for none
  picture?: string | null;
  pictureName?: string;
  // Its event shows as pictures, which say what it is
  pictured: boolean;
  onChange: (patch: Partial<GameOverlayItem>) => void;
  onPickPicture: () => void;
  // Puts it last in another column
  onColumn: (column: number) => void;
  // Lights its row, null while the overlay doesn't show it
  onTest: (() => void) | null;
  // Back to the overlay's look
  onClose: () => void;
};

/** The picked action's row: its picture, its texts, its column and its place. */
export function ActionSettings({
  action,
  look,
  event,
  steps,
  picture,
  pictureName,
  pictured,
  onChange,
  onPickPicture,
  onColumn,
  onTest,
  onClose,
}: Props) {
  const t = useT();
  const { overlay, trigger } = action;
  const horizontal = look.layout === "horizontal";
  const column = columnOf(action, look.columns);
  // A chat's message shows by its bubble
  const texted = !pictured || trigger.type === TOKIO_EVENTS.CHAT;

  return (
    <>
      <PanelHeader
        title={event || t(ALERT_TRIGGER_LABELS[trigger.type])}
        onTest={onTest}
        onClose={onClose}
      />
      <div className={studio.settings}>
        <Field label={t("games.overlay.picture")}>
          <Btn className={styles.picture} onClick={onPickPicture}>
            <span className={styles.picture_slot} aria-hidden>
              {picture ? <img src={picture} alt="" /> : <FiPlus size={20} />}
            </span>
            <span className={studio.file_name}>
              {pictureName ??
                t(
                  picture
                    ? "games.overlay.picture"
                    : "games.overlay.pickPicture",
                )}
            </span>
          </Btn>
        </Field>
        {/* Empty, what the steps make shows */}
        <Field label={t("common.name")}>
          <Input
            maxLength={40}
            placeholder={steps || t("games.overlay.noName")}
            value={overlay.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          {!picture && !overlay.name.trim() && !steps && (
            <p className={studio.note}>{t("games.overlay.needs")}</p>
          )}
        </Field>
        {texted && (
          <Field label={t("games.overlay.eventText")}>
            <Input
              maxLength={40}
              placeholder={event || t("games.overlay.noText")}
              value={overlay.event}
              onChange={(e) => onChange({ event: e.target.value })}
            />
          </Field>
        )}
        {look.columns > 1 && (
          <Field
            label={t(horizontal ? "games.overlay.row" : "games.overlay.column")}
          >
            <Select
              options={Array.from({ length: look.columns }, (_, i) => ({
                value: i + 1,
                label: horizontal
                  ? t("games.overlay.rowN", { row: String(i + 1) })
                  : t("games.overlay.columnN", { column: String(i + 1) }),
              }))}
              value={column}
              // Its own again would put it last there
              onChange={(to) => to !== column && onColumn(to)}
            />
          </Field>
        )}
        <Check
          label={t("games.overlay.show")}
          checked={overlay.show}
          onChange={(e) => onChange({ show: e.target.checked })}
        />
      </div>
    </>
  );
}
