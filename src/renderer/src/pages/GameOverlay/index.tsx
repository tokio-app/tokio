import {
  GameId,
  GameOverlayItem,
  GamesOverlay,
  GamesOverlaySchema,
} from "@/common/schemas";
import { ALERT_TRIGGER_LABELS, APP_EVENTS_RESPONSE } from "@/common/types";
import {
  actionPicture,
  actionPictureURL,
  gameCount,
  gameEventPictures,
  gameEventText,
  gameIdOf,
  gameLook,
  gameOverlayRows,
  gameStepsText,
  getGameOverlayURL,
  getPicturePreviewURL,
} from "@/common/util";
import {
  BackButton,
  Btn,
  CopyButton,
  EmptyState,
  Page,
  Section,
  ServerOffNotice,
} from "@/components";
import { Recipe, useIpcListener } from "@/hooks";
import { SHOWN_GAMES } from "@/pages/Games/helper";
import { PicturePicker } from "@/pages/Games/PicturePicker";
import { gamePictures } from "@/pages/Games/ready";
import { OverlayStage } from "@/pages/Games/sections/OverlayStage";
import { useGameSettings } from "@/pages/Games/useGameSettings";
import { useOverlayTest } from "@/pages/Games/useOverlayTest";
import studio from "@/pages/StudioEditor/studioeditor.module.css";
import { useLanguage, useT } from "@/ui/i18n";
import { Navigate, useParams } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { PiShootingStarThin } from "react-icons/pi";
import { ActionSettings } from "./ActionSettings";
import { ActionsPanel, ActionText } from "./ActionsPanel";
import styles from "./gameoverlay.module.css";
import { placeAction } from "./helper";
import { LookSettings } from "./LookSettings";

// Numbers the browses, kept while the page is away so a browse made on its
// return can't get an older one's number
let requests = 0;

/**
 * /games/$game/overlay: the editor of a game's overlay, opened from its
 * page, or back to the cards for a game Tokio lacks or hides
 */
export function GameOverlay() {
  const t = useT();
  const { game } = useParams({ from: "/games/$game/overlay" });
  const entry = SHOWN_GAMES.find((known) => known.id === game);
  if (!entry) return <Navigate to="/games" replace />;
  return <Editor key={entry.id} game={entry.id} name={t(entry.name)} />;
}

function Editor({ game, name }: { game: GameId; name: string }) {
  const t = useT();
  const language = useLanguage();
  // The action being edited, null for the overlay's look
  const [picked, setPicked] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLDivElement>(null);
  // The action whose picture is being picked
  const [pictureFor, setPictureFor] = useState<string | null>(null);
  // Actions waiting for main to save browsed pictures. A pick made since
  // drops the action, so a slow dialog can't replace it.
  const asked = useRef(new Set<string>());
  // The newest browse applied per action, so a late reply to an older
  // browse can't replace a newer one
  const applied = useRef(new Map<string, number>());
  const {
    settings: games,
    update,
    giftChoices: gifts,
    emotes,
  } = useGameSettings((_, switched) => {
    // A clone has the same action ids: a browse for the last profile mustn't
    // land in this one
    if (switched) asked.current.clear();
  });

  const actions = games.actions.filter((a) => gameIdOf(a.edition) === game);
  const look = gameLook(games, game);
  const rows = gameOverlayRows(games, {
    gifts,
    emotes,
    mediaURL: getPicturePreviewURL,
    language,
  }).filter((row) => row.game === game);
  const { run, test, testNext } = useOverlayTest(rows);
  const action = actions.find((a) => a.id === picked);
  const pictureAction = actions.find((a) => a.id === pictureFor);
  const picture = action && actionPictureURL(action, getPicturePreviewURL);
  const pictures = useMemo(
    () => gamePictures(game, language),
    [game, language],
  );

  const setItem = (id: string, patch: Partial<GameOverlayItem>) =>
    update((s) => {
      const changed = s.actions.find((a) => a.id === id);
      if (changed) Object.assign(changed.overlay, patch);
    });
  const place = (id: string, column: number, before: string | null) =>
    update((s) => placeAction(s.actions, id, column, before, look.columns));
  // Minecraft's look is games.overlay, another game's its own in looks
  const setLook = (recipe: Recipe<GamesOverlay>) =>
    update((s) =>
      recipe(
        game === "minecraft"
          ? s.overlay
          : (s.looks[game] ??= GamesOverlaySchema.parse({})),
      ),
    );

  // A browse still applies after its picker closed
  useIpcListener(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE, (res) => {
    if (!res?.success || !res.picture || !asked.current.has(res.id)) return;
    if (res.request <= (applied.current.get(res.id) ?? 0)) return;
    applied.current.set(res.id, res.request);
    setItem(res.id, { image: res.picture });
  });

  // What each action says in the list: as on the overlay, whether it shows
  // there or not
  const texts = Object.fromEntries(
    actions.map((a): [string, ActionText] => {
      const { name: typed, event } = a.overlay;
      const picture = actionPictureURL(a, getPicturePreviewURL);
      return [
        a.id,
        {
          name:
            typed.trim() ||
            gameStepsText(
              a,
              language,
              !!picture && gameCount(a, language) !== "",
            ),
          // Any chat message has no text of its own
          event:
            event.trim() ||
            gameEventText(a, gifts, language) ||
            t(ALERT_TRIGGER_LABELS[a.trigger.type]),
          picture: picture ?? gameEventPictures(a, gifts, emotes)[0] ?? "",
        },
      ];
    }),
  );
  const names = Object.fromEntries(
    Object.entries(texts).map(([id, text]) => [
      id,
      t("games.actions.name", {
        event: text.event,
        steps: text.name || t("games.overlay.noName"),
      }),
    ]),
  );
  // Back to the look. An action's settings leave with the focus they had,
  // which its row takes: it would drop on <body>.
  const close = () => {
    if (settings.current?.contains(document.activeElement))
      frame.current
        ?.querySelector<HTMLElement>(`[data-action="${picked}"] [aria-pressed]`)
        ?.focus();
    setPicked(null);
  };
  const setPicture = (id: string, picture: Partial<GameOverlayItem>) => {
    asked.current.delete(id);
    setItem(id, picture);
  };

  return (
    <Page width="full">
      <div
        ref={frame}
        className={studio.frame}
        onKeyDown={(e) => {
          if (e.key === "Escape" && action) close();
        }}
      >
        <Section
          icon={
            <BackButton
              to="/games/$game"
              params={{ game }}
              title={t("games.overlay.back", { game: name })}
            />
          }
          title={t("studio.embed.games", { game: name })}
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
              {/* With several, each column's is on its heading */}
              {look.columns === 1 && (
                <CopyButton
                  value={getGameOverlayURL(game)}
                  title={t("games.overlay.copyURL")}
                />
              )}
            </>
          }
        >
          {actions.length === 0 ? (
            <EmptyState>{t("games.overlay.empty")}</EmptyState>
          ) : (
            <div className={styles.panes}>
              <ActionsPanel
                game={game}
                actions={actions}
                look={look}
                texts={texts}
                selected={picked}
                onSelect={setPicked}
                onShow={(id, show) => setItem(id, { show })}
                onPlace={place}
              />
              <div className={studio.canvas_column}>
                <ServerOffNotice message="games.overlay.serverOff" />
                <OverlayStage
                  game={game}
                  look={look}
                  rows={rows}
                  run={run}
                  picking={{ selected: picked, names, onSelect: setPicked }}
                />
              </div>
              <div ref={settings} className={studio.panel}>
                {action ? (
                  <ActionSettings
                    key={action.id}
                    action={action}
                    look={look}
                    event={gameEventText(action, gifts, language)}
                    steps={gameStepsText(
                      action,
                      language,
                      !!picture && gameCount(action, language) !== "",
                    )}
                    picture={picture}
                    pictureName={
                      action.overlay.image?.name ??
                      pictures.find(
                        (own) => own.picture === actionPicture(action),
                      )?.name
                    }
                    pictured={
                      gameEventPictures(action, gifts, emotes).length > 0
                    }
                    onChange={(patch) => setItem(action.id, patch)}
                    onPickPicture={() => setPictureFor(action.id)}
                    onColumn={(column) => place(action.id, column, null)}
                    onTest={
                      rows.some((row) => row.id === action.id)
                        ? () => test(action.id)
                        : null
                    }
                    onClose={close}
                  />
                ) : (
                  <LookSettings look={look} onChange={setLook} />
                )}
              </div>
            </div>
          )}
        </Section>
      </div>

      {pictureAction && (
        <PicturePicker
          id={pictureAction.id}
          picture={pictureAction.overlay.image}
          own={pictures}
          ownPicture={actionPicture(pictureAction)}
          onOwn={(own) =>
            setPicture(pictureAction.id, { image: null, picture: own })
          }
          onRequest={() => {
            asked.current.add(pictureAction.id);
            return ++requests;
          }}
          onSelect={(image) =>
            setPicture(
              pictureAction.id,
              image ? { image } : { image, picture: null },
            )
          }
          onClose={() => setPictureFor(null)}
        />
      )}
    </Page>
  );
}
