import { listOf, MessageKey } from "@/common/i18n";
import {
  POLL_MAX_OPTIONS,
  POLL_MAX_SECONDS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX_LENGTH,
  POLL_QUESTION_MAX_LENGTH,
  PollAction,
  PollVotes,
} from "@/common/schemas";
import { APP_EVENTS, Platform } from "@/common/types";
import {
  Btn,
  Check,
  Field,
  GiftSelect,
  Input,
  NumberInput,
  RadioGroup,
  Section,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { cx } from "@/helper";
import { flushSettings, scopeUpdater, useNow } from "@/hooks";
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

// What's a vote each, as the rate line names it. A Super Chat dollar is 100.
const UNITS: Partial<Record<Platform, MessageKey>> = {
  tiktok: "polls.setup.unit.tiktok",
  twitch: "polls.setup.unit.twitch",
  kick: "polls.setup.unit.kick",
};

/** How many votes what the profile's platforms send is worth. */
function RateLine() {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const units = listOf(
    language,
    platforms.flatMap((platform) => {
      const unit = UNITS[platform];
      return unit ? [t(unit)] : [];
    }),
    { type: "or" },
  );
  let rate = t("polls.setup.rate", { units });
  if (!platforms.includes("youtube")) {
    rate = t("polls.setup.rateUnits", { units });
  } else if (!units) {
    rate = t("polls.setup.rateSuperChat");
  }
  return <p className={styles.rate}>{rate}</p>;
}

function SetupSection({ settings, update, gifts }: TabProps) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const id = useId();
  const { poll } = settings;
  const sending = poll.votes !== "chat";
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
        p.options.push({ text: "", gift: null });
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
                {/* Optional: other gifts vote for the number typed */}
                {sending && platforms.includes("tiktok") && (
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
        {sending && <RateLine />}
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
