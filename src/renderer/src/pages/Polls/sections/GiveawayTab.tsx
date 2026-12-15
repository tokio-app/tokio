import {
  GIVEAWAY_MAX_DRAW_SECONDS,
  GIVEAWAY_MAX_WINNERS,
  GIVEAWAY_MIN_DRAW_SECONDS,
  GIVEAWAY_PRIZE_MAX_LENGTH,
  GiveawayAction,
  GiveawayDraw,
  POLL_MAX_RESULT_SECONDS,
  POLL_MAX_SECONDS,
  POLLS_KEYWORD_MAX_LENGTH,
} from "@/common/schemas";
import { APP_EVENTS, GiveawayWinner } from "@/common/types";
import { PLATFORM_LABELS } from "@/common/util";
import {
  Avatar,
  Btn,
  Check,
  ClearWinnersModal,
  EmptyState,
  Field,
  FormGrid,
  Input,
  NumberInput,
  RadioGroup,
  Section,
} from "@/components";
import { PLATFORM_ICONS } from "@/helper";
import { formatDate } from "@/helper/format";
import { flushSettings, scopeUpdater, useNow } from "@/hooks";
import { useLanguage, useT } from "@/ui/i18n";
import { memo, useId, useState } from "react";
import {
  FiAward,
  FiLock,
  FiPlay,
  FiRefreshCw,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import { BoardPreview } from "../BoardPreview";
import {
  giveawayRunning,
  giveawayTimeLeft,
  PollsPush,
  TabProps,
} from "../helper";
import styles from "../polls.module.css";
import {
  InstructionsField,
  RolesField,
  SecondsField,
  StatusLine,
  WholeSeconds,
} from "./shared";

/** The giveaway: what runs and its controls, its setup, past winners. */
export function GiveawayTab(props: TabProps) {
  return (
    <>
      <LiveSection {...props} />
      <SetupSection {...props} />
      <DrawSection {...props} />
      <WinnersSection winners={props.polls.data.winners} />
    </>
  );
}

// A setting still waiting to save, like the prize, reaches main first
const control = (action: GiveawayAction, winner?: number) => {
  flushSettings();
  window.api.emit(
    APP_EVENTS.GIVEAWAY_CONTROL,
    winner === undefined ? { action } : { action, winner },
  );
};

function LiveSection(props: TabProps) {
  const t = useT();
  const { giveaway } = props.polls.data.state;
  const phase = giveaway?.phase;

  const drawNext = phase === "open" || phase === "closed";

  return (
    <Section
      title={t("polls.page.tabGiveaway")}
      description={t("polls.poll.description")}
    >
      <BoardPreview card="giveaway" {...props} />

      <div className={styles.bar}>
        <GiveawayStatus polls={props.polls} />
        <div className={styles.row}>
          {/* While one runs, a new one takes its place. Taking entries or
              closed, drawing is the next step. */}
          <Btn
            variant={drawNext ? undefined : "accent"}
            onClick={() => control("open")}
          >
            <FiPlay size={16} /> {t("polls.giveaway.open")}
          </Btn>
          <Btn disabled={phase !== "open"} onClick={() => control("close")}>
            <FiLock size={16} /> {t("polls.giveaway.close")}
          </Btn>
          <Btn
            variant={drawNext ? "accent" : undefined}
            disabled={!drawNext}
            onClick={() => control("draw")}
          >
            <FiAward size={16} /> {t("polls.giveaway.draw")}
          </Btn>
          {/* Its winners stay on stream until hidden */}
          <Btn disabled={!giveaway} onClick={() => control("cancel")}>
            <FiX size={16} />{" "}
            {phase === "drawn" ? t("polls.poll.hide") : t("common.cancel")}
          </Btn>
        </div>
      </div>

      {giveaway && giveaway.winners.length > 0 && (
        <ol className={styles.people} aria-label={t("polls.giveaway.winners")}>
          {giveaway.winners.map((winner, place) => {
            const Icon = PLATFORM_ICONS[winner.platform];
            return (
              // By place: a redraw replaces the winner in it
              <li key={place} className={styles.person}>
                <Avatar name={winner.name} picture={winner.picture} />
                <span className={styles.person_name}>{winner.name}</span>
                <Icon
                  className={styles.person_icon}
                  title={PLATFORM_LABELS[winner.platform]}
                />
                <Btn
                  disabled={phase !== "drawn"}
                  aria-label={t("polls.giveaway.redrawWinner", {
                    name: winner.name,
                  })}
                  onClick={() => control("redraw", place)}
                >
                  <FiRefreshCw size={16} /> {t("polls.giveaway.redraw")}
                </Btn>
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}

// Its own component, so the ticks don't draw the preview again
function GiveawayStatus({ polls }: { polls: PollsPush }) {
  const t = useT();
  const { giveaway } = polls.data.state;
  const running = giveawayRunning(polls);
  const now = useNow(giveaway?.phase === "open", polls.at);

  return (
    <StatusLine
      live={running}
      status={t(`polls.giveaway.phase.${giveaway?.phase ?? "idle"}`)}
      readout={
        giveaway && t("polls.giveaway.entered", { count: giveaway.entrants })
      }
      left={giveawayTimeLeft(polls, now)}
    />
  );
}

const DRAWS: GiveawayDraw[] = ["roll", "wheel", "eliminations"];

function SetupSection({ settings, update }: TabProps) {
  const t = useT();
  const { giveaway } = settings;
  const set = scopeUpdater(update, "giveaway");

  return (
    <Section
      title={t("polls.setup.title")}
      description={t("polls.giveaway.setupDescription")}
    >
      <FormGrid>
        <Field label={t("polls.giveaway.prize")}>
          <Input
            maxLength={GIVEAWAY_PRIZE_MAX_LENGTH}
            placeholder={t("polls.giveaway.prizePlaceholder")}
            value={giveaway.prize}
            onChange={(e) => {
              const prize = e.target.value;
              set((g) => {
                g.prize = prize;
              });
            }}
          />
        </Field>
        <Field label={t("polls.giveaway.keyword")}>
          <Input
            maxLength={POLLS_KEYWORD_MAX_LENGTH}
            value={giveaway.keyword}
            onChange={(e) => {
              const keyword = e.target.value;
              set((g) => {
                g.keyword = keyword;
              });
            }}
          />
        </Field>
      </FormGrid>

      <RolesField
        label={t("polls.giveaway.roles")}
        value={giveaway.roles}
        onChange={(roles) =>
          set((g) => {
            g.roles = roles;
          })
        }
      />
      <Check
        label={t("polls.giveaway.skipWinners")}
        checked={giveaway.skip_winners}
        onChange={(e) => {
          const skip = e.target.checked;
          set((g) => {
            g.skip_winners = skip;
          });
        }}
      />

      <SecondsField
        label={t("polls.giveaway.time")}
        until={t("polls.giveaway.untilClosed")}
        value={giveaway.seconds}
        max={POLL_MAX_SECONDS}
        fallback={60}
        onChange={(seconds) =>
          set((g) => {
            g.seconds = seconds;
          })
        }
      />
      {/* Nothing closes the entries on time without one */}
      <Check
        label={t("polls.giveaway.autoDraw")}
        disabled={giveaway.seconds === 0}
        checked={giveaway.auto_draw}
        onChange={(e) => {
          const auto = e.target.checked;
          set((g) => {
            g.auto_draw = auto;
          });
        }}
      />

      <Field label={t("polls.giveaway.winners")}>
        <NumberInput
          className={styles.seconds}
          integer
          min={1}
          max={GIVEAWAY_MAX_WINNERS}
          value={giveaway.winners}
          onChange={(winners) =>
            set((g) => {
              g.winners = winners;
            })
          }
        />
      </Field>

      <InstructionsField
        help={giveaway.help}
        shown={giveaway.show_help}
        placeholder={t("polls.overlay.giveaway.enter")}
        onHelp={(help) =>
          set((g) => {
            g.help = help;
          })
        }
        onShown={(shown) =>
          set((g) => {
            g.show_help = shown;
          })
        }
      />
      <Check
        label={t("polls.giveaway.showJoins")}
        checked={giveaway.show_joins}
        onChange={(e) => {
          const joins = e.target.checked;
          set((g) => {
            g.show_joins = joins;
          });
        }}
      />
    </Section>
  );
}

function DrawSection({ settings, update }: TabProps) {
  const t = useT();
  const id = useId();
  const { giveaway } = settings;
  const set = scopeUpdater(update, "giveaway");

  return (
    <Section
      title={t("polls.giveaway.drawLabel")}
      description={t("polls.giveaway.drawDescription")}
    >
      <Field label={t("polls.giveaway.drawStyle")}>
        <RadioGroup
          name={`${id}-draw`}
          value={giveaway.draw}
          options={DRAWS.map((value) => ({
            value,
            label: t(`polls.giveaway.draws.${value}`),
          }))}
          onChange={(draw) =>
            set((g) => {
              g.draw = draw;
            })
          }
        />
      </Field>

      <Field label={t("polls.giveaway.drawTime")}>
        <WholeSeconds
          min={GIVEAWAY_MIN_DRAW_SECONDS}
          max={GIVEAWAY_MAX_DRAW_SECONDS}
          value={giveaway.draw_seconds}
          onChange={(seconds) =>
            set((g) => {
              g.draw_seconds = seconds;
            })
          }
        />
      </Field>

      <SecondsField
        label={t("polls.setup.result")}
        until={t("polls.setup.untilHidden")}
        value={giveaway.result_seconds}
        max={POLL_MAX_RESULT_SECONDS}
        fallback={20}
        onChange={(seconds) =>
          set((g) => {
            g.result_seconds = seconds;
          })
        }
      />
    </Section>
  );
}

/**
 * The profile's past winners, newest first, with a Clear that asks. Drawn
 * again only when they change: every POLLS push carries up to 500 of them,
 * up to 4 times a second while votes come in. A redraw replaces an entry in
 * place, with its own `at`.
 */
const WinnersSection = memo(
  function WinnersSection({ winners }: { winners: GiveawayWinner[] }) {
    const t = useT();
    const language = useLanguage();
    const [clearing, setClearing] = useState(false);

    return (
      <Section
        title={t("polls.winners.title")}
        description={t("polls.winners.description")}
        actions={
          <Btn
            variant="icon"
            title={t("polls.winners.clear")}
            aria-label={t("polls.winners.clear")}
            disabled={winners.length === 0}
            onClick={() => setClearing(true)}
          >
            <FiTrash2 size={18} />
          </Btn>
        }
      >
        {winners.length === 0 ? (
          <EmptyState>{t("polls.winners.empty")}</EmptyState>
        ) : (
          <ul className={styles.past} aria-label={t("polls.winners.title")}>
            {winners.map((winner, at) => {
              const Icon = PLATFORM_ICONS[winner.platform];
              const name = winner.name || winner.handle;
              return (
                // Nothing else tells two draws of one viewer apart
                <li key={`${winner.at}:${at}`} className={styles.past_row}>
                  <span className={styles.when}>
                    {formatDate(winner.at, language, "shortTime")}
                  </span>
                  <span className={styles.who}>
                    <Avatar name={name} picture={winner.picture} />
                    <span className={styles.person_name}>{name}</span>
                    <Icon
                      className={styles.person_icon}
                      title={PLATFORM_LABELS[winner.platform]}
                    />
                  </span>
                  <span className={styles.prize}>{winner.prize}</span>
                </li>
              );
            })}
          </ul>
        )}
        {clearing && <ClearWinnersModal onClose={() => setClearing(false)} />}
      </Section>
    );
  },
  (before, after) =>
    before.winners.length === after.winners.length &&
    before.winners.every((winner, at) => winner.at === after.winners[at].at),
);
