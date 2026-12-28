import { Profile, StudioElementOf, StudioSource } from "@/common/schemas";
import { gameLook, isAlertEmbed } from "@/common/util";
import { AlertsOffNotice, Btn, Field, Select } from "@/components";
import { useT } from "@/ui/i18n";
import styles from "./studioeditor.module.css";

type Overlay = StudioElementOf<"overlay">;

type Props = {
  element: Overlay;
  // The active profile's, for the columns of a game's overlay
  games: Profile["games"] | undefined;
  // An embed's name
  label: (source: StudioSource) => string;
  onChange: (element: Overlay) => void;
  // Opens the overlay picker
  onPick: () => void;
};

/**
 * What an overlay element shows, picked in the overlay picker, and which
 * column (a row when it's horizontal) of a game's overlay that has several.
 */
export function OverlayFields({
  element,
  games,
  label,
  onChange,
  onPick,
}: Props) {
  const t = useT();
  const { source } = element;
  const game = source?.type === "games" ? source : null;
  const look = games && game && gameLook(games, game.game);
  const horizontal = look?.layout === "horizontal";
  // One it kept after the game's overlay lost it is still there to see
  const columns = Math.max(look?.columns ?? 1, game?.column ?? 1);

  return (
    <>
      {isAlertEmbed(element) && <AlertsOffNotice />}
      <Field label={t("studio.fields.overlay")}>
        <Btn className={styles.file} onClick={onPick}>
          <span className={styles.file_name}>
            {/* A game's whole overlay: its column has its own field */}
            {source
              ? label(game ? { ...game, column: null } : source)
              : t("studio.fields.pickOverlay")}
          </span>
        </Btn>
      </Field>
      {game && columns > 1 && (
        <Field
          label={t(horizontal ? "games.overlay.row" : "games.overlay.column")}
        >
          <Select
            // 0 for all of them
            value={game.column ?? 0}
            options={[
              {
                value: 0,
                label: t(
                  horizontal
                    ? "studio.fields.allRows"
                    : "studio.fields.allColumns",
                ),
              },
              ...Array.from({ length: columns }, (_, i) => ({
                value: i + 1,
                label: horizontal
                  ? t("games.overlay.rowN", { row: String(i + 1) })
                  : t("games.overlay.columnN", { column: String(i + 1) }),
              })),
            ]}
            onChange={(column) =>
              onChange({
                ...element,
                source: { ...game, column: column || null },
              })
            }
          />
        </Field>
      )}
    </>
  );
}
