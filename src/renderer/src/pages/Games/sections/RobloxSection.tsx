import { RobloxGame } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, GamesData } from "@/common/types";
import { getRobloxGameURL, ROBLOX_PLACE_IDS } from "@/common/util";
import { BackButton, Btn, Input, Section, Toggle } from "@/components";
import { useIpcListener } from "@/hooks";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { useId, useRef, useState } from "react";
import styles from "../games.module.css";
import { inRobloxGame, robloxStatusText } from "../helper";
import { StatusLine } from "../StatusLine";

// The kit's codes: 6 of these, no 0, O, 1 or I (its PROTOCOL.md)
const CODE_LENGTH = 6;
const NOT_IN_CODE = /[^2-9A-HJ-NP-Z]/g;

// Numbers each pairing try across mounts, so a late reply to an older one
// is dropped
let requests = 0;

type Props = {
  game: RobloxGame;
  // Null until main first answers: the header shows, so the page can go back
  games: GamesData | null;
  onToggle: (enabled: boolean) => void;
};

/**
 * One of Tokio's Roblox games: Roblox on or off (for all of them), pairing
 * with the streamer's Roblox account, and whether they're in this game.
 */
export function RobloxSection({ game, games, onToggle }: Props) {
  const t = useT();
  return (
    <Section
      icon={<BackButton to="/games" title={t("games.back")} />}
      title={t(`roblox.games.${game}.name`)}
      description={t("games.roblox.description")}
    >
      {games && <RobloxPanel game={game} games={games} onToggle={onToggle} />}
    </Section>
  );
}

function RobloxPanel({ game, games, onToggle }: Props & { games: GamesData }) {
  const t = useT();
  const language = useLanguage();
  const status = games.status.roblox;
  const enabled = games.settings.roblox.enabled;
  const here = inRobloxGame(status, game);
  // Main answers an unpair with GAMES, failures too
  const [unpairing, setUnpairing] = useState(false);
  useIpcListener(APP_EVENTS_RESPONSE.GAMES, () => setUnpairing(false));
  const name = t(`roblox.games.${game}.name`);
  // A place id of 0 isn't published yet: its name without a broken link
  const place = ROBLOX_PLACE_IDS[game].prod;
  const open = rich(t("games.roblox.open", { game: name }), {
    link: (text) =>
      place ? (
        <a
          className={styles.link}
          href={getRobloxGameURL(place)}
          target="_blank"
          rel="noreferrer"
        >
          {text}
        </a>
      ) : (
        text
      ),
  });

  return (
    <div className={styles.panel}>
      <div className={styles.status_row}>
        <Toggle
          aria-label={t("games.roblox.enable")}
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <StatusLine
          text={robloxStatusText(status, game, language)}
          live={here}
          error={status.state === "error"}
        />
      </div>

      {status.paired ? (
        <div className={styles.paired}>
          <p className={styles.paired_name}>
            {t("games.roblox.paired", { name: status.paired.name })}
          </p>
          <Btn
            loading={unpairing}
            onClick={() => {
              setUnpairing(true);
              window.api.emit(APP_EVENTS.UNPAIR_ROBLOX);
            }}
          >
            {t("games.roblox.unpair")}
          </Btn>
          {enabled && !here && <p className={styles.join}>{open}</p>}
        </div>
      ) : (
        status.state === "unpaired" && (
          <div className={styles.setup}>
            <ol className={styles.setup_steps}>
              <li>
                <span>{open}</span>
              </li>
              <li>
                <span>{t("games.roblox.press")}</span>
              </li>
              <li>
                <PairForm />
              </li>
            </ol>
          </div>
        )
      )}
    </div>
  );
}

// The code the game shows, typed here. Only this try's reply applies.
function PairForm() {
  const t = useT();
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string>();
  const asked = useRef<number | null>(null);
  const errorId = useId();

  useIpcListener(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, (res) => {
    if (!res || res.request !== asked.current) return;
    asked.current = null;
    setPairing(false);
    // A pairing shows once main's GAMES push brings it
    if (res.success) setCode("");
    else setError(res.error?.message);
  });

  return (
    <form
      className={styles.pair}
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length !== CODE_LENGTH) return;
        setPairing(true);
        setError(undefined);
        asked.current = ++requests;
        window.api.emit(APP_EVENTS.PAIR_ROBLOX, {
          code,
          request: asked.current,
        });
      }}
    >
      <label className={styles.pair_label}>
        <span>{t("games.roblox.type")}</span>
        <Input
          className={styles.code}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={CODE_LENGTH}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(NOT_IN_CODE, ""));
            setError(undefined);
          }}
        />
      </label>
      <Btn
        type="submit"
        variant="accent"
        loading={pairing}
        disabled={code.length !== CODE_LENGTH}
      >
        {t("games.roblox.pair")}
      </Btn>
      {error && (
        <p id={errorId} className={styles.pair_error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
