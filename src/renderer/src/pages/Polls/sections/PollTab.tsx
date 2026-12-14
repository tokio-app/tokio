import { MessageKey } from "@/common/i18n";
import { pollCardView, samplePollRun } from "@/common/polls/view";
import {
  POLL_HELP_MAX_LENGTH,
  POLL_MAX_OPTIONS,
  POLL_MAX_RATE,
  POLL_MAX_RESULT_SECONDS,
  POLL_MAX_SECONDS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX_LENGTH,
  POLL_QUESTION_MAX_LENGTH,
  PollAction,
  PollGiftVotes,
  PollMode,
  pollOptionColor,
  PollSetup,
} from "@/common/schemas";
import { APP_EVENTS, CustomGift, Platform } from "@/common/types";
import {
  Btn,
  Check,
  Color,
  Field,
  Input,
  NumberInput,
  RadioGroup,
  Section,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { flushSettings, scopeUpdater, Updater, useNow } from "@/hooks";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { useId } from "react";
import { FiPlay, FiPlus, FiSquare, FiTrash2, FiX } from "react-icons/fi";
import { BoardPreview } from "../BoardPreview";
import { pollRunning, PollsPush, pollTimeLeft, TabProps } from "../helper";
import styles from "../polls.module.css";
import {
  GiftRows,
  PlatformTabs,
  SecondsField,
  StatusLine,
  useListFocus,
} from "./shared";

/** The poll: what runs and its controls, then the next one's setup. */
export function PollTab(props: TabProps) {
  return (
    <>
      <LiveSection {...props} />
      <SetupSection {...props} />
    </>
  );
}

// A setting still waiting to save, like the question, reaches main first
const control = (action: PollAction) => {
  flushSettings();
  window.api.emit(APP_EVENTS.POLL_CONTROL, { action });
};

function LiveSection(props: TabProps) {
  const t = useT();
  const { poll } = props.polls.data.state;
  const running = pollRunning(props.polls);

  return (
    <Section
      title={t("polls.page.tabPoll")}
      description={t("polls.poll.description")}
    >
      <BoardPreview card="poll" {...props} />

      <div className={styles.bar}>
        <PollStatus polls={props.polls} />
        <div className={styles.row}>
          {/* While one runs, a new one takes its place */}
          <Btn variant="accent" onClick={() => control("start")}>
            <FiPlay size={16} /> {t("polls.poll.start")}
          </Btn>
          <Btn disabled={!running} onClick={() => control("end")}>
            <FiSquare size={16} /> {t("polls.poll.end")}
          </Btn>
          {/* An ended poll stays on stream with its result until hidden */}
          <Btn disabled={!poll} onClick={() => control("cancel")}>
            <FiX size={16} />{" "}
            {poll?.ended ? t("polls.poll.hide") : t("common.cancel")}
          </Btn>
        </div>
      </div>
    </Section>
  );
}

// Its own component, so the ticks don't draw the preview again
function PollStatus({ polls }: { polls: PollsPush }) {
  const t = useT();
  const { poll } = polls.data.state;
  const running = pollRunning(polls);
  const now = useNow(running, polls.at);
  const left = pollTimeLeft(polls, now);

  let status = t("polls.poll.idle");
  if (running) status = t("polls.poll.running");
  else if (poll) status = t("polls.poll.ended");

  return <StatusLine live={running} status={status} left={left} />;
}

// The ways to vote, the last one TikTok's only. The middle one's hint names
// what the platform's viewers send, as {sent}.
const MODES: { value: PollMode; label: MessageKey; hint: MessageKey }[] = [
  {
    value: "chat",
    label: "polls.setup.votesChat",
    hint: "polls.setup.votesChatHint",
  },
  {
    value: "both",
    label: "polls.setup.votesBoth",
    hint: "polls.setup.votesBothHint",
  },
  {
    value: "gifts",
    label: "polls.setup.votesGifts",
    hint: "polls.setup.votesGiftsHint",
  },
];

type RateKey = "coin" | "bit" | "dollar" | "kick";
type Rate = PollSetup["kick"]["rate"];

// What each platform's rate counts
const RATES: Record<Platform, RateKey> = {
  tiktok: "coin",
  twitch: "bit",
  youtube: "dollar",
  kick: "kick",
};

function ModeChoice({
  platform,
  value,
  onChange,
}: {
  platform: Platform;
  value: PollMode;
  onChange: (mode: PollMode) => void;
}) {
  const t = useT();
  const id = useId();
  const sent = t(`polls.overlay.sent.${platform}`);
  return (
    <RadioGroup
      name={`${id}-mode`}
      value={value}
      options={(platform === "tiktok" ? MODES : MODES.slice(0, 2)).map(
        ({ value, label, hint }) => ({
          value,
          label: t(label),
          description: t(hint, { sent }),
        }),
      )}
      onChange={onChange}
    />
  );
}

// "Every 100 Bits are worth 1 vote", both numbers fields. Its plural form
// follows the amount, and the votes' word their number. Every form keeps
// {every} before {votes}, or a field typed in remounts when the form
// changes.
function RateLine({
  unit,
  rate,
  set,
}: {
  unit: RateKey;
  rate: Rate;
  set: Updater<Rate>;
}) {
  const t = useT();
  const field = (part: keyof Rate, label: string, min: number) => (
    <NumberInput
      className={styles.rate}
      aria-label={label}
      // The amount must be more than 0, the votes may be 0
      min={min}
      max={POLL_MAX_RATE}
      value={rate[part]}
      onChange={(value) =>
        set((r) => {
          r[part] = value;
        })
      }
    />
  );
  return (
    <p className={styles.rate_line}>
      {rich(t(`polls.setup.rate.${unit}`, { count: rate.every }), {
        every: field("every", t(`polls.setup.amount.${unit}`), 0.01),
        votes: field("votes", t("polls.setup.rateVotes"), 0),
        voteUnit: t("polls.setup.voteUnit", { count: rate.votes }),
      })}
    </p>
  );
}

// "[5] votes each" after a gift, its form following the number
function VotesEach({
  label,
  votes,
  onChange,
}: {
  label: string;
  votes: number;
  onChange: (votes: number) => void;
}) {
  const t = useT();
  return (
    <span className={styles.votes_each}>
      <NumberInput
        className={styles.votes}
        aria-label={label}
        min={0}
        max={POLL_MAX_RATE}
        value={votes}
        onChange={onChange}
      />
      {t("polls.setup.votesEach", { count: votes })}
    </span>
  );
}

/** Gifts picked in one picker, then a row each with the votes it adds. */
function GiftVotes({
  value,
  onChange,
  gifts,
  votesLabel,
}: {
  value: PollGiftVotes[];
  onChange: (value: PollGiftVotes[]) => void;
  gifts: CustomGift[];
  votesLabel: (gift: string) => string;
}) {
  return (
    <GiftRows
      value={value}
      onChange={onChange}
      gifts={gifts}
      // A new gift starts at 1 vote
      fresh={(gift) => ({ gift, votes: 1 })}
      amount={({ gift, votes }, name, set) => (
        <VotesEach
          label={votesLabel(name)}
          votes={votes}
          onChange={(next) => set({ gift, votes: next })}
        />
      )}
    />
  );
}

/** TikTok's way to vote, and what its gifts add. */
function TikTokVotes({
  poll,
  set,
  gifts,
}: {
  poll: PollSetup;
  set: Updater<PollSetup>;
  gifts: CustomGift[];
}) {
  const t = useT();
  const id = useId();
  const { tiktok } = poll;
  return (
    <>
      <ModeChoice
        platform="tiktok"
        value={tiktok.mode}
        onChange={(mode) =>
          set((p) => {
            p.tiktok.mode = mode;
          })
        }
      />
      {tiktok.mode === "both" && (
        <Field label={t("polls.setup.tiktokCounts")}>
          <RadioGroup
            name={`${id}-counts`}
            value={tiktok.counts}
            options={[
              {
                value: "coins",
                label: t("polls.setup.tiktokCoins"),
                description: t("polls.setup.tiktokCoinsHint"),
              },
              {
                value: "chosen",
                label: t("polls.setup.tiktokChosen"),
                description: t("polls.setup.tiktokChosenHint"),
              },
            ]}
            onChange={(counts) =>
              set((p) => {
                p.tiktok.counts = counts;
              })
            }
          />
        </Field>
      )}
      {tiktok.mode === "both" && tiktok.counts === "coins" && (
        <RateLine
          unit="coin"
          rate={tiktok.rate}
          set={(recipe) => set((p) => recipe(p.tiktok.rate))}
        />
      )}
      {tiktok.mode === "both" && tiktok.counts === "chosen" && (
        <Field label={t("polls.setup.chosen")}>
          <GiftVotes
            value={tiktok.chosen}
            gifts={gifts}
            votesLabel={(gift) => t("polls.setup.chosenVotes", { gift })}
            onChange={(chosen) =>
              set((p) => {
                p.tiktok.chosen = chosen;
              })
            }
          />
        </Field>
      )}
      {tiktok.mode === "gifts" && (
        <Field label={t("polls.setup.optionGifts")}>
          <ol className={styles.option_gifts}>
            {poll.options.map((option, at) => {
              const number = String(at + 1);
              const name =
                option.text.trim() || t("polls.overlay.option", { number });
              return (
                // By place, as the options are
                <li key={at} className={styles.option_gift}>
                  <span className={styles.number} aria-hidden>
                    {number}
                  </span>
                  <div
                    role="group"
                    aria-label={name}
                    className={styles.option_gift_body}
                  >
                    <span className={styles.option_name}>{name}</span>
                    <GiftVotes
                      value={option.gifts}
                      gifts={gifts}
                      votesLabel={(gift) =>
                        t("polls.setup.optionGiftVotes", { gift, number })
                      }
                      onChange={(list) =>
                        set((p) => {
                          p.options[at].gifts = list;
                        })
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        </Field>
      )}
    </>
  );
}

/** A tab per platform of the profile's, each with how its viewers vote. */
function Votes({
  poll,
  set,
  gifts,
}: {
  poll: PollSetup;
  set: Updater<PollSetup>;
  gifts: CustomGift[];
}) {
  const t = useT();
  return (
    <PlatformTabs
      label={t("polls.setup.votes")}
      panel={(tab) => {
        if (tab === "tiktok") {
          return <TikTokVotes poll={poll} set={set} gifts={gifts} />;
        }
        const typed = poll[tab];
        return (
          <>
            <ModeChoice
              platform={tab}
              value={typed.mode}
              onChange={(mode) =>
                set((p) => {
                  if (mode !== "gifts") p[tab].mode = mode;
                })
              }
            />
            {typed.mode === "both" && (
              <RateLine
                unit={RATES[tab]}
                rate={typed.rate}
                set={(recipe) => set((p) => recipe(p[tab].rate))}
              />
            )}
          </>
        );
      }}
    />
  );
}

function SetupSection({ settings, update, gifts }: TabProps) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const { poll } = settings;
  const set = scopeUpdater(update, "poll");
  // What viewers read while the instructions are left empty
  const automatic = pollCardView(
    samplePollRun({ ...poll, help: "", show_help: true }, language),
    language,
    { giftPicture: () => "", platforms },
  ).help;
  const { list, add, added, removed } = useListFocus();
  const full = poll.options.length >= POLL_MAX_OPTIONS;
  const few = poll.options.length <= POLL_MIN_OPTIONS;

  const addOption = () =>
    added(() =>
      set((p) => {
        p.options.push({ text: "", gifts: [], color: null });
      }),
    );

  const removeOption = (at: number) =>
    removed(at, () =>
      set((p) => {
        p.options.splice(at, 1);
      }),
    );

  return (
    <Section
      title={t("polls.setup.title")}
      description={t("polls.setup.description")}
    >
      <Field label={t("polls.setup.question")}>
        <Input
          maxLength={POLL_QUESTION_MAX_LENGTH}
          placeholder={t("polls.setup.questionPlaceholder")}
          value={poll.question}
          onChange={(e) => {
            const question = e.target.value;
            set((p) => {
              p.question = question;
            });
          }}
        />
      </Field>

      <Field label={t("polls.setup.options")}>
        <ol ref={list} className={styles.options}>
          {poll.options.map((option, at) => {
            const number = String(at + 1);
            const name = t("polls.overlay.option", { number });
            return (
              // By place: an option has no id, and its number is its place
              <li key={at} className={styles.option}>
                <span className={styles.number} aria-hidden>
                  {number}
                </span>
                <Input
                  className={styles.option_text}
                  aria-label={name}
                  placeholder={name}
                  maxLength={POLL_OPTION_MAX_LENGTH}
                  value={option.text}
                  onChange={(e) => {
                    const text = e.target.value;
                    set((p) => {
                      p.options[at].text = text;
                    });
                  }}
                />
                {poll.option_colors && (
                  <span className={styles.option_color}>
                    <Color
                      label={t("polls.setup.optionColor", { number })}
                      value={pollOptionColor(option.color, at)}
                      onChange={(color) =>
                        set((p) => {
                          p.options[at].color = color;
                        })
                      }
                    />
                  </span>
                )}
                <Btn
                  variant="icon"
                  data-remove
                  disabled={few}
                  title={t("polls.setup.removeOption", { number })}
                  aria-label={t("polls.setup.removeOption", { number })}
                  onClick={() => removeOption(at)}
                >
                  <FiTrash2 size={16} />
                </Btn>
              </li>
            );
          })}
        </ol>
        <Btn
          ref={add}
          className={styles.add}
          disabled={full}
          onClick={addOption}
        >
          <FiPlus size={16} /> {t("polls.setup.addOption")}
        </Btn>
        <div className={styles.row}>
          <Check
            label={t("polls.setup.optionColors")}
            checked={poll.option_colors}
            onChange={(e) => {
              const colors = e.target.checked;
              set((p) => {
                p.option_colors = colors;
              });
            }}
          />
          <Check
            label={t("polls.setup.sort")}
            checked={poll.sort}
            onChange={(e) => {
              const sort = e.target.checked;
              set((p) => {
                p.sort = sort;
              });
            }}
          />
        </div>
      </Field>

      <SecondsField
        label={t("polls.setup.time")}
        until={t("polls.setup.untilEnd")}
        value={poll.seconds}
        max={POLL_MAX_SECONDS}
        fallback={60}
        onChange={(seconds) =>
          set((p) => {
            p.seconds = seconds;
          })
        }
      />

      <SecondsField
        label={t("polls.setup.result")}
        until={t("polls.setup.untilHidden")}
        value={poll.result_seconds}
        max={POLL_MAX_RESULT_SECONDS}
        fallback={20}
        onChange={(seconds) =>
          set((p) => {
            p.result_seconds = seconds;
          })
        }
      />

      <Field label={t("polls.setup.votes")}>
        <Votes poll={poll} set={set} gifts={gifts} />
      </Field>

      <Field label={t("polls.setup.instructions")}>
        <div className={styles.row}>
          <Input
            className={styles.instructions}
            maxLength={POLL_HELP_MAX_LENGTH}
            placeholder={automatic}
            disabled={!poll.show_help}
            value={poll.help}
            onChange={(e) => {
              const help = e.target.value;
              set((p) => {
                p.help = help;
              });
            }}
          />
          <Check
            label={t("polls.setup.hideInstructions")}
            checked={!poll.show_help}
            onChange={(e) => {
              const shown = !e.target.checked;
              set((p) => {
                p.show_help = shown;
              });
            }}
          />
        </div>
      </Field>
    </Section>
  );
}
