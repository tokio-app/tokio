import { GameId } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, GamesData } from "@/common/types";
import {
  defaultProfile,
  gameIdOf,
  isModGame,
  isRobloxGame,
} from "@/common/util";
import { Page, Section } from "@/components";
import { PlatformsContext } from "@/context/platforms";
import { useIpcListener, useIpcRequest } from "@/hooks";
import { useLanguage, useT } from "@/ui/i18n";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { ReactNode, useId, useState } from "react";
import { GameArt } from "./GameArt";
import styles from "./games.module.css";
import {
  inRobloxGame,
  modStatusText,
  robloxStatusText,
  SHOWN_GAMES,
  statusText,
} from "./helper";
import { ActionsSection } from "./sections/ActionsSection";
import { MinecraftSection } from "./sections/MinecraftSection";
import { ModSection } from "./sections/ModSection";
import { OverlaySection } from "./sections/OverlaySection";
import { RobloxSection } from "./sections/RobloxSection";
import { StatusLine } from "./StatusLine";
import { useGameSettings } from "./useGameSettings";

// Main's games, its first push and then each change. A failed one keeps
// the last shown.
function useGames() {
  const [games, setGames] = useState<GamesData | null>(null);
  useIpcRequest(APP_EVENTS.GET_GAMES);
  useIpcListener(APP_EVENTS_RESPONSE.GAMES, (res) => {
    if (res?.success && res.data) setGames(res.data);
  });
  return [games, setGames] as const;
}

/** A card per game, each opening its page */
export function Games() {
  const t = useT();
  const [games] = useGames();
  return (
    <Page width="wide">
      <Section
        title={t("nav.games")}
        description={t("games.cards.description")}
      >
        <ul className={styles.cards}>
          {SHOWN_GAMES.map((entry) => (
            <GameCard
              key={entry.id}
              game={entry.id}
              name={t(entry.name)}
              line={t(entry.line)}
              games={games}
            />
          ))}
        </ul>
      </Section>
    </Page>
  );
}

// The game's art, name and line, and its connection once main answers
function GameCard({
  game,
  name,
  line,
  games,
}: {
  game: GameId;
  name: string;
  line: string;
  games: GamesData | null;
}) {
  const language = useLanguage();
  const id = useId();
  let status: ReactNode = null;
  if (games && game === "minecraft") {
    const { minecraft } = games.status;
    status = (
      <StatusLine
        id={`${id}-status`}
        text={statusText(minecraft, language)}
        live={minecraft.state === "connected"}
        error={minecraft.state === "error"}
      />
    );
  } else if (games && isRobloxGame(game)) {
    const { roblox } = games.status;
    status = (
      <StatusLine
        id={`${id}-status`}
        text={robloxStatusText(roblox, game, language)}
        live={inRobloxGame(roblox, game)}
        error={roblox.state === "error"}
      />
    );
  } else if (games && isModGame(game)) {
    const mod = games.status[game];
    status = (
      <StatusLine
        id={`${id}-status`}
        text={modStatusText(mod, game, language)}
        live={mod.state === "connected"}
        error={mod.state === "error"}
      />
    );
  }
  return (
    <li>
      <Link
        to="/games/$game"
        params={{ game }}
        className={styles.card}
        aria-labelledby={`${id}-name`}
        aria-describedby={[`${id}-line`, status && `${id}-status`]
          .filter(Boolean)
          .join(" ")}
      >
        <GameArt game={game} />
        <span className={styles.card_text}>
          <span id={`${id}-name`} className={styles.card_name}>
            {name}
          </span>
          <span id={`${id}-line`} className={styles.card_line}>
            {line}
          </span>
        </span>
        {status}
      </Link>
    </li>
  );
}

/**
 * /games/$game: a game's own page, or back to the cards for one Tokio lacks
 * or hides
 */
export function Game() {
  const { game } = useParams({ from: "/games/$game" });
  const entry = SHOWN_GAMES.find((known) => known.id === game);
  if (!entry) return <Navigate to="/games" replace />;
  return <GamePage key={entry.id} game={entry.id} />;
}

/**
 * A game's page: its connection, then its actions, and its overlay, which
 * has an editor of its own (pages/GameOverlay). The actions are one list for
 * every game (games.actions); the page shows and changes only its game's.
 */
export function GamePage({ game }: { game: GameId }) {
  const [games, setGames] = useGames();
  // Each profile loaded, which the actions open on, on the tab of an
  // edition that has some
  const [loads, setLoads] = useState(0);
  const [platforms, setPlatforms] = useState(defaultProfile.platforms);
  const { settings, update, giftChoices, emoteChoices, emotes } =
    useGameSettings((profile, switched) => {
      setPlatforms(profile.platforms);
      if (switched) setLoads((n) => n + 1);
    });

  // Only the game's switch, so the others stay as saved
  const setEnabled = (changed: Partial<GamesData["settings"]>) => {
    if (!games) return;
    window.api.emit(APP_EVENTS.SET_GAMES_SETTINGS, { settings: changed });
    // Main's push brings the status
    setGames({ ...games, settings: { ...games.settings, ...changed } });
  };

  const actions = settings.actions.filter(
    (action) => gameIdOf(action.edition) === game,
  );

  return (
    <PlatformsContext value={platforms}>
      <Page width="wide">
        {isRobloxGame(game) ? (
          <RobloxSection
            game={game}
            games={games}
            onToggle={(enabled) => setEnabled({ roblox: { enabled } })}
          />
        ) : isModGame(game) ? (
          <ModSection
            game={game}
            games={games}
            onToggle={(enabled) => setEnabled({ [game]: { enabled } })}
          />
        ) : (
          <MinecraftSection
            games={games}
            onToggle={(enabled) => setEnabled({ minecraft: { enabled } })}
          />
        )}

        <ActionsSection
          key={loads}
          game={game}
          actions={actions}
          connected={
            games?.status.minecraft.state === "connected"
              ? games.status.minecraft.edition
              : undefined
          }
          info={
            isRobloxGame(game) ? games?.status.roblox.games[game] : undefined
          }
          gifts={giftChoices}
          emotes={emoteChoices}
          update={update}
        />

        <OverlaySection
          game={game}
          games={settings}
          gifts={giftChoices}
          emotes={emotes}
        />
      </Page>
    </PlatformsContext>
  );
}
