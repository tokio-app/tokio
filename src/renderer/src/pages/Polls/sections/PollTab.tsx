import { listOf, MessageKey } from "@/common/i18n";
import {
  POLL_MAX_OPTIONS,
  POLL_MAX_RATE,
  POLL_MAX_SECONDS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX_LENGTH,
  POLL_QUESTION_MAX_LENGTH,
  PollAction,
  PollPayments,
  PollVotes,
} from "@/common/schemas";
import { APP_EVENTS, CustomGift, Platform, PLATFORMS } from "@/common/types";
import { PLATFORM_LABELS } from "@/common/util";
import {
  Btn,
  Check,
  Field,
  GiftMultiSelect,
  GiftSelect,
  Input,
  NumberInput,
  RadioGroup,
  Section,
  tabPanel,
  Tabs,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { cx, PLATFORM_ICONS } from "@/helper";
import { coinsLabel } from "@/helper/gifts";
import { flushSettings, scopeUpdater, Updater, useNow } from "@/hooks";
import homeStyles from "@/pages/Home/home.module.css";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FiPlay, FiPlus, FiSquare, FiTrash2, FiX } from "react-icons/fi";
import { BoardPreview } from "../BoardPreview";
import {
  pollClock,
  pollRunning,
  PollsPush,
  pollTimeLeft,
  TabProps,
} from "../helper";
import styles from "../polls.module.css";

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
      <BoardPreview {...props} />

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

  return (
    <div className={styles.status}>
      <p className={cx(homeStyles.status, running && homeStyles.status_live)}>
        <span className={cx(homeStyles.dot, running && homeStyles.dot_live)} />
        {status}
      </p>
      {left !== null && (
        <p className={styles.left}>
          {rich(t("polls.poll.left"), {
            time: (
              <span role="timer" className={styles.clock}>
                {pollClock(left)}
              </span>
            ),
          })}
        </p>
      )}
    </div>
  );
}

// The hints of the two that count what viewers send name it, as {sent}
const VOTES: { value: PollVotes; label: MessageKey; hint: MessageKey }[] = [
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
    value: "paid",
    label: "polls.setup.votesPaid",
    hint: "polls.setup.votesPaidHint",
  },
];

type RateKey = Exclude<keyof PollPayments, "tiktok" | "chosen">;

// What's sent on each platform but TikTok, whose tab has more
const RATES: Record<Exclude<Platform, "tiktok">, RateKey> = {
  twitch: "bit",
  youtube: "dollar",
  kick: "kick",
};

/** A tab per platform of the profile's, with what its payments add. */
function Payments({
  payments,
  set,
  gifts,
}: {
  payments: PollPayments;
  set: Updater<PollPayments>;
  gifts: CustomGift[];
}) {
  const t = useT();
  const id = useId();
  const profilePlatforms = usePlatforms();
  const tabs = PLATFORMS.filter((p) => profilePlatforms.includes(p));
  // Page state, not saved
  const [picked, setPicked] = useState<Platform>();
  const tab = (picked && tabs.includes(picked) ? picked : tabs[0]) ?? "tiktok";
  const several = tabs.length > 1;

  // "Every 100 Bits are worth 1 vote", both numbers fields. Its plural form
  // follows the amount, and the votes' word their number. Every form keeps
  // {every} before {votes}, or a field typed in remounts when the form
  // changes. Keyed, so a field doesn't keep the text typed in the one it
  // replaced.
  const rate = (key: RateKey) => {
    const { every, votes } = payments[key];
    const field = (part: "every" | "votes", label: string, min: number) => (
      <NumberInput
        className={styles.rate}
        aria-label={label}
        // The amount must be more than 0, the votes may be 0
        min={min}
        max={POLL_MAX_RATE}
        value={payments[key][part]}
        onChange={(value) =>
          set((p) => {
            p[key][part] = value;
          })
        }
      />
    );
    return (
      <p key={key} className={styles.rate_line}>
        {rich(t(`polls.setup.rate.${key}`, { count: every }), {
          every: field("every", t(`polls.setup.amount.${key}`), 0.01),
          votes: field("votes", t("polls.setup.rateVotes"), 0),
          voteUnit: t("polls.setup.voteUnit", { count: votes }),
        })}
      </p>
    );
  };

  let panel;
  if (tab === "tiktok") {
    panel = (
      <>
        <Field label={t("polls.setup.tiktokCounts")}>
          <RadioGroup
            name={`${id}-tiktok`}
            value={payments.tiktok}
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
              {
                value: "gifts",
                label: t("polls.setup.tiktokGifts"),
                description: t("polls.setup.tiktokGiftsHint"),
              },
            ]}
            onChange={(tiktok) =>
              set((p) => {
                p.tiktok = tiktok;
              })
            }
          />
        </Field>
        {payments.tiktok === "coins" && rate("coin")}
        {payments.tiktok === "chosen" && (
          <ChosenGifts chosen={payments.chosen} set={set} gifts={gifts} />
        )}
      </>
    );
  } else {
    panel = rate(RATES[tab]);
  }

  return (
    <div className={styles.payments}>
      {several && (
        <Tabs
          label={t("polls.setup.payments")}
          tabs={tabs.map((value) => {
            const Icon = PLATFORM_ICONS[value];
            return {
              value,
              icon: <Icon aria-hidden />,
              label: PLATFORM_LABELS[value],
            };
          })}
          value={tab}
          onChange={setPicked}
          panelId={id}
        />
      )}
      <div
        key={tab}
        {...(several ? tabPanel(id, tab) : {})}
        className={styles.payments_panel}
      >
        {panel}
      </div>
    </div>
  );
}

// "[5] votes each" after a gift's field, its form following the number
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

/** TikTok's chosen gifts, each with the votes it adds. */
function ChosenGifts({
  chosen,
  set,
  gifts,
}: {
  chosen: PollPayments["chosen"];
  set: Updater<PollPayments>;
  gifts: CustomGift[];
}) {
  const t = useT();
  const language = useLanguage();
  return (
    <Field label={t("polls.setup.chosen")}>
      <GiftMultiSelect
        gifts={gifts}
        value={chosen.map((c) => c.gift)}
        // The gifts kept keep their votes, and a new one starts at 1
        onChange={(picked) =>
          set((p) => {
            p.chosen = picked.map(
              (gift) =>
                p.chosen.find((c) => c.gift === gift) ?? { gift, votes: 1 },
            );
          })
        }
      />
      {chosen.length > 0 && (
        <ul className={styles.chosen}>
          {chosen.map(({ gift, votes }, at) => {
            const known = gifts.find((g) => g.value === gift);
            const name = known?.label ?? String(gift);
            return (
              <li key={gift} className={styles.chosen_gift}>
                {known?.img ? (
                  <img src={known.img} alt="" className={styles.chosen_img} />
                ) : (
                  <span />
                )}
                <span className={styles.chosen_name}>{name}</span>
                <span className={styles.chosen_coins}>
                  {known && coinsLabel(known.coins, language)}
                </span>
                <VotesEach
                  label={t("polls.setup.chosenVotes", { gift: name })}
                  votes={votes}
                  onChange={(value) =>
                    set((p) => {
                      p.chosen[at].votes = value;
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </Field>
  );
}

function SetupSection({ settings, update, gifts }: TabProps) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const id = useId();
  const { poll } = settings;
  const sending = poll.votes !== "chat";
  // Then each option needs its gift: main refuses Start without
  const gifted =
    sending && poll.payments.tiktok === "gifts" && platforms.includes("tiktok");
  const sent = listOf(
    language,
    platforms.map((platform) => t(`polls.overlay.sent.${platform}`)),
    { type: "or" },
  );
  const set = scopeUpdater(update, "poll");
  // The time to go back to when "Until I end it" is unchecked
  const [lastSeconds, setLastSeconds] = useState(poll.seconds || 60);
  const list = useRef<HTMLOListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const full = poll.options.length >= POLL_MAX_OPTIONS;
  const few = poll.options.length <= POLL_MIN_OPTIONS;

  const addOption = () => {
    flushSync(() =>
      set((p) => {
        p.options.push({ text: "", gift: null, gift_votes: 1 });
      }),
    );
    // Add stays focused, unless the list is full: then the new option
    if (add.current?.disabled) {
      list.current?.lastElementChild?.querySelector("input")?.focus();
    }
  };

  const removeOption = (at: number) => {
    flushSync(() =>
      set((p) => {
        p.options.splice(at, 1);
      }),
    );
    // Rows are kept by place, so the trash pressed is still there unless it
    // was the last row's, or the list is down to its fewest
    const active = document.activeElement;
    if (active !== document.body && active?.isConnected) {
      if (!active.matches(":disabled")) return;
    }
    const rows = list.current?.children ?? [];
    const row = rows[Math.min(at, rows.length - 1)];
    (
      row?.querySelector<HTMLElement>("[data-remove]:not(:disabled)") ??
      row?.querySelector("input")
    )?.focus();
  };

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
        <ol
          ref={list}
          className={cx(styles.options, gifted && styles.options_gifted)}
        >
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
                {gifted && (
                  <div className={styles.option_gift}>
                    <div className={styles.gift}>
                      <GiftSelect
                        gifts={gifts}
                        placeholder={t("polls.setup.giftPlaceholder")}
                        value={option.gift ?? undefined}
                        onChange={(gift) =>
                          set((p) => {
                            p.options[at].gift = gift;
                          })
                        }
                      />
                      {option.gift !== null && (
                        <Btn
                          variant="icon"
                          title={t("polls.setup.clearGift", { number })}
                          aria-label={t("polls.setup.clearGift", { number })}
                          onClick={() =>
                            set((p) => {
                              p.options[at].gift = null;
                            })
                          }
                        >
                          <FiX size={16} />
                        </Btn>
                      )}
                    </div>
                    <VotesEach
                      label={t("polls.setup.giftVotes", { number })}
                      votes={option.gift_votes}
                      onChange={(votes) =>
                        set((p) => {
                          p.options[at].gift_votes = votes;
                        })
                      }
                    />
                  </div>
                )}
                <Btn
                  variant="icon"
                  className={styles.remove}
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
      </Field>

      <Field label={t("polls.setup.votes")}>
        <RadioGroup
          name={`${id}-votes`}
          value={poll.votes}
          options={VOTES.map(({ value, label, hint }) => ({
            value,
            label: t(label),
            description: t(hint, { sent }),
          }))}
          onChange={(votes) =>
            set((p) => {
              p.votes = votes;
            })
          }
        />
        {sending && (
          <Payments
            payments={poll.payments}
            set={scopeUpdater(set, "payments")}
            gifts={gifts}
          />
        )}
      </Field>

      <Field label={t("polls.setup.time")}>
        <div className={styles.row}>
          <NumberInput
            className={styles.seconds}
            integer
            min={1}
            max={POLL_MAX_SECONDS}
            disabled={poll.seconds === 0}
            value={poll.seconds || lastSeconds}
            onChange={(seconds) => {
              setLastSeconds(seconds);
              set((p) => {
                p.seconds = seconds;
              });
            }}
          />
          <span className={styles.unit}>{t("polls.setup.seconds")}</span>
          <Check
            label={t("polls.setup.untilEnd")}
            checked={poll.seconds === 0}
            onChange={(e) => {
              const seconds = e.target.checked ? 0 : lastSeconds;
              set((p) => {
                p.seconds = seconds;
              });
            }}
          />
        </div>
      </Field>
    </Section>
  );
}
