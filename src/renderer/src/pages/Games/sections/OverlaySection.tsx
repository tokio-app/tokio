import { GameId, GamesOverlay, Profile, SavedEmote } from "@/common/schemas";
import { CustomGift, GameOverlayRow } from "@/common/types";
import {
  gameIdOf,
  gameLook,
  gameOverlayRows,
  getGameOverlayURL,
  getPicturePreviewURL,
} from "@/common/util";
import {
  Btn,
  CopyField,
  EmptyState,
  Field,
  Section,
  ServerOffNotice,
} from "@/components";
import { cx } from "@/helper/cx";
import { useLanguage, useT } from "@/ui/i18n";
import { useNavigate } from "@tanstack/react-router";
import { PiShootingStarThin } from "react-icons/pi";
import styles from "../games.module.css";
import { useOverlayTest } from "../useOverlayTest";
import { OverlayStage } from "./OverlayStage";

type Props = {
  // The game whose overlay this shows, from its actions and look
  game: GameId;
  games: Profile["games"];
  gifts: CustomGift[];
  emotes: SavedEmote[];
};

// The stage's height in px: room for the rows of its longest column, within
// what still leaves the URLs in view
const stageHeight = (look: GamesOverlay, rows: GameOverlayRow[]) => {
  if (look.layout === "horizontal") return 120 * (look.columns + 1);
  if (look.layout === "carousel") return 240;
  const counts = Array.from(
    { length: look.columns },
    (_, i) => rows.filter((row) => row.column === i + 1).length,
  );
  return Math.min(480, Math.max(240, 56 * Math.max(...counts)));
};

/**
 * A game's overlay as it shows on stream, each column's URL under it, and
 * the way to its editor. Test lights the next row, here and on stream.
 */
export function OverlaySection({ game, games, gifts, emotes }: Props) {
  const t = useT();
  const language = useLanguage();
  const navigate = useNavigate();
  const look = gameLook(games, game);
  const rows = gameOverlayRows(games, {
    gifts,
    emotes,
    mediaURL: getPicturePreviewURL,
    language,
  }).filter((row) => row.game === game);
  const { run, testNext } = useOverlayTest(rows);
  const horizontal = look.layout === "horizontal";
  // Until an action, there's nothing to show or edit
  const empty = !games.actions.some((a) => gameIdOf(a.edition) === game);

  return (
    <Section
      title={t("games.overlay.title")}
      description={t("games.overlay.description")}
      actions={
        <>
          <Btn
            variant="icon"
            title={t("games.overlay.lightNext")}
            aria-label={t("games.overlay.lightNext")}
            disabled={rows.length === 0}
            onClick={testNext}
          >
            <PiShootingStarThin size={20} />
          </Btn>
          <Btn
            variant="accent"
            disabled={empty}
            onClick={() =>
              navigate({ to: "/games/$game/overlay", params: { game } })
            }
          >
            {t("games.overlay.edit")}
          </Btn>
        </>
      }
    >
      <ServerOffNotice message="games.overlay.serverOff" />

      {empty ? (
        <EmptyState>{t("games.overlay.empty")}</EmptyState>
      ) : (
        <div style={{ height: stageHeight(look, rows) }}>
          <OverlayStage game={game} look={look} rows={rows} run={run} />
        </div>
      )}

      {/* Each column (or row) is its own overlay, its URL under it */}
      <div className={cx(styles.urls, !horizontal && styles.urls_columns)}>
        {look.columns > 1 ? (
          Array.from({ length: look.columns }, (_, i) => {
            const n = String(i + 1);
            return (
              <Field
                key={i}
                label={
                  horizontal
                    ? t("games.overlay.rowN", { row: n })
                    : t("games.overlay.columnN", { column: n })
                }
              >
                <CopyField
                  value={getGameOverlayURL(game, i + 1)}
                  title={
                    horizontal
                      ? t("games.overlay.copyRowURL", { row: n })
                      : t("games.overlay.copyColumnURL", { column: n })
                  }
                />
              </Field>
            );
          })
        ) : (
          <Field label={t("common.overlayUrl")}>
            <CopyField
              value={getGameOverlayURL(game)}
              title={t("games.overlay.copyURL")}
            />
          </Field>
        )}
      </div>
    </Section>
  );
}
