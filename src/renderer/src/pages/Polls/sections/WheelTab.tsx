import { sampleWheelRun, wheelCardView } from "@/common/polls/view";
import {
  POLL_MAX_RATE,
  POLL_MAX_SECONDS,
  pollOptionColor,
  POLLS_KEYWORD_MAX_LENGTH,
  WHEEL_MAX_CHANCE,
  WHEEL_MAX_RESULT_SECONDS,
  WHEEL_MAX_SEGMENTS,
  WHEEL_MAX_SPIN_SECONDS,
  WHEEL_MAX_SPINS,
  WHEEL_MIN_RESULT_SECONDS,
  WHEEL_MIN_SEGMENTS,
  WHEEL_MIN_SPIN_SECONDS,
  WHEEL_REWARD_MAX_LENGTH,
  WHEEL_SEGMENT_MAX_LENGTH,
  WHEEL_TITLE_MAX_LENGTH,
  WheelAction,
  WheelSetup,
} from "@/common/schemas";
import { APP_EVENTS } from "@/common/types";
import { PLATFORM_LABELS } from "@/common/util";
import {
  Avatar,
  Btn,
  Check,
  Color,
  Field,
  FormGrid,
  Input,
  NumberInput,
  PlatformTabs,
  Section,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { PLATFORM_ICONS } from "@/helper";
import { formatDate } from "@/helper/format";
import { flushSettings, scopeUpdater, Updater } from "@/hooks";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { FiEye, FiPlus, FiRotateCw, FiTrash2, FiX } from "react-icons/fi";
import { BoardPreview } from "../BoardPreview";
import { TabProps, wheelShown } from "../helper";
import styles from "../polls.module.css";
import {
  GiftRows,
  InstructionsField,
  RolesField,
  StatusLine,
  useListFocus,
  WholeSeconds,
} from "./shared";

/** The wheel: what's on stream and its controls, its segments, its spins. */
export function WheelTab(props: TabProps) {
  return (
    <>
      <LiveSection {...props} />
      <SetupSection {...props} />
      <SegmentsSection {...props} />
      <SpinsSection {...props} />
    </>
  );
}

// A setting still waiting to save, like a segment, reaches main first
const control = (action: WheelAction) => {
  flushSettings();
  window.api.emit(APP_EVENTS.WHEEL_CONTROL, { action });
};

function LiveSection(props: TabProps) {
  const t = useT();
  const language = useLanguage();
  const { wheel, results } = props.polls.data.state;
  const shown = wheelShown(props.polls);

  return (
    <Section
      title={t("polls.page.tabWheel")}
      description={t("polls.poll.description")}
    >
      <BoardPreview card="wheel" {...props} />

      <div className={styles.bar}>
        <StatusLine
          live={shown}
          status={shown ? t("polls.wheel.shown") : t("polls.wheel.hidden")}
          readout={
            wheel &&
            (wheel.waiting
              ? t("polls.wheel.waiting", { count: wheel.waiting })
              : wheel.away && t("polls.wheel.away"))
          }
        />
        <div className={styles.row}>
          {/* While it's shown, Show puts the setup's wheel in its place */}
          <Btn
            variant={shown ? undefined : "accent"}
            onClick={() => control("show")}
          >
            <FiEye size={16} /> {t("polls.wheel.show")}
          </Btn>
          <Btn
            variant={shown ? "accent" : undefined}
            disabled={!shown}
            onClick={() => control("spin")}
          >
            <FiRotateCw size={16} /> {t("polls.wheel.spin")}
          </Btn>
          <Btn disabled={!shown} onClick={() => control("hide")}>
            <FiX size={16} /> {t("polls.poll.hide")}
          </Btn>
        </div>
      </div>

      {results.length > 0 && (
        <Field label={t("polls.wheel.results")}>
          <ol className={styles.past}>
            {results.map((result, at) => {
              const Icon = result.by && PLATFORM_ICONS[result.by.platform];
              return (
                <li key={`${result.at}:${at}`} className={styles.past_row}>
                  <span className={styles.when}>
                    {formatDate(result.at, language, "time")}
                  </span>
                  <span className={styles.who}>
                    {result.by && Icon ? (
                      <>
                        <Avatar
                          name={result.by.name}
                          picture={result.by.picture}
                        />
                        <span className={styles.person_name}>
                          {result.by.name}
                        </span>
                        <Icon
                          className={styles.person_icon}
                          title={PLATFORM_LABELS[result.by.platform]}
                        />
                      </>
                    ) : (
                      <span className={styles.person_name}>
                        {t("polls.wheel.you")}
                      </span>
                    )}
                    <span className={styles.via}>
                      {t(`polls.wheel.via.${result.via}`)}
                    </span>
                  </span>
                  <span className={styles.prize}>{result.text}</span>
                </li>
              );
            })}
          </ol>
        </Field>
      )}
    </Section>
  );
}

function SetupSection({ settings, update }: TabProps) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const { wheel } = settings;
  const set = scopeUpdater(update, "wheel");
  // What viewers read while the instructions are left empty, none when the
  // wheel has no way to spin it
  const automatic = wheelCardView(
    sampleWheelRun({ ...wheel, help: "", show_help: true }, language),
    language,
    { giftPicture: () => "", platforms },
  ).help;

  return (
    <Section
      title={t("polls.setup.title")}
      description={t("polls.wheel.setupDescription")}
    >
      <Field label={t("polls.wheel.title")}>
        <Input
          maxLength={WHEEL_TITLE_MAX_LENGTH}
          placeholder={t("polls.wheel.titlePlaceholder")}
          value={wheel.title}
          onChange={(e) => {
            const title = e.target.value;
            set((w) => {
              w.title = title;
            });
          }}
        />
      </Field>

      <FormGrid>
        <Field label={t("polls.wheel.spinTime")}>
          <WholeSeconds
            min={WHEEL_MIN_SPIN_SECONDS}
            max={WHEEL_MAX_SPIN_SECONDS}
            value={wheel.spin_seconds}
            onChange={(seconds) =>
              set((w) => {
                w.spin_seconds = seconds;
              })
            }
          />
        </Field>
        <Field label={t("polls.setup.result")}>
          <WholeSeconds
            min={WHEEL_MIN_RESULT_SECONDS}
            max={WHEEL_MAX_RESULT_SECONDS}
            value={wheel.result_seconds}
            onChange={(seconds) =>
              set((w) => {
                w.result_seconds = seconds;
              })
            }
          />
        </Field>
      </FormGrid>

      <InstructionsField
        help={wheel.help}
        shown={wheel.show_help}
        placeholder={automatic}
        onHelp={(help) =>
          set((w) => {
            w.help = help;
          })
        }
        onShown={(shown) =>
          set((w) => {
            w.show_help = shown;
          })
        }
      />
      <Check
        label={t("polls.wheel.onlySpinning")}
        checked={wheel.only_spinning}
        onChange={(e) => {
          const only = e.target.checked;
          set((w) => {
            w.only_spinning = only;
          });
        }}
      />
    </Section>
  );
}

function SegmentsSection({ settings, update }: TabProps) {
  const t = useT();
  const { segments } = settings.wheel;
  const set = scopeUpdater(update, "wheel");
  const { list, add, added, removed } = useListFocus();
  const full = segments.length >= WHEEL_MAX_SEGMENTS;
  const few = segments.length <= WHEEL_MIN_SEGMENTS;

  return (
    <Section
      title={t("polls.wheel.segments")}
      description={t("polls.wheel.segmentsDescription")}
    >
      <ol ref={list} className={styles.options}>
        {segments.map((segment, at) => {
          const number = String(at + 1);
          const name = t("polls.wheel.segment", { number });
          return (
            // By place, as the poll's options
            <li key={at} className={styles.option}>
              <span className={styles.number} aria-hidden>
                {number}
              </span>
              <Input
                className={styles.option_text}
                aria-label={name}
                placeholder={name}
                maxLength={WHEEL_SEGMENT_MAX_LENGTH}
                value={segment.text}
                onChange={(e) => {
                  const text = e.target.value;
                  set((w) => {
                    w.segments[at].text = text;
                  });
                }}
              />
              <NumberInput
                className={styles.chance}
                aria-label={t("polls.wheel.chance", { number })}
                title={t("polls.wheel.chance", { number })}
                min={0.01}
                max={WHEEL_MAX_CHANCE}
                value={segment.chance}
                onChange={(chance) =>
                  set((w) => {
                    w.segments[at].chance = chance;
                  })
                }
              />
              <span className={styles.option_color}>
                <Color
                  label={t("polls.wheel.segmentColor", { number })}
                  value={pollOptionColor(segment.color, at)}
                  onChange={(color) =>
                    set((w) => {
                      w.segments[at].color = color;
                    })
                  }
                />
              </span>
              <Btn
                variant="icon"
                data-remove
                disabled={few}
                title={t("polls.wheel.removeSegment", { number })}
                aria-label={t("polls.wheel.removeSegment", { number })}
                onClick={() =>
                  removed(at, () =>
                    set((w) => {
                      w.segments.splice(at, 1);
                    }),
                  )
                }
              >
                <FiTrash2 size={16} />
              </Btn>
            </li>
          );
        })}
      </ol>
      <p className={styles.hint}>{t("polls.wheel.chanceHint")}</p>
      <Btn
        ref={add}
        className={styles.add}
        disabled={full}
        onClick={() =>
          added(() =>
            set((w) => {
              w.segments.push({ text: "", chance: 1, color: null });
            }),
          )
        }
      >
        <FiPlus size={16} /> {t("polls.wheel.addSegment")}
      </Btn>
      <Check
        label={t("polls.wheel.remove")}
        checked={settings.wheel.remove}
        onChange={(e) => {
          const remove = e.target.checked;
          set((w) => {
            w.remove = remove;
          });
        }}
      />
    </Section>
  );
}

type SpinRate = WheelSetup["kick"];
type RateUnit = "bit" | "dollar" | "kick";

// What each paying platform's rate counts
const RATES = { twitch: "bit", youtube: "dollar", kick: "kick" } as const;

// "Every 100 Bits spin it 1 time", both numbers fields. As the poll's rate,
// its form follows the amount and the spins' word their number, and every
// form keeps {every} before {spins}.
function SpinLine({
  unit,
  rate,
  set,
}: {
  unit: RateUnit;
  rate: SpinRate;
  set: Updater<SpinRate>;
}) {
  const t = useT();
  return (
    <p className={styles.rate_line}>
      {rich(t(`polls.wheel.rate.${unit}`, { count: rate.every }), {
        every: (
          <NumberInput
            className={styles.rate}
            aria-label={t(`polls.setup.amount.${unit}`)}
            min={0.01}
            max={POLL_MAX_RATE}
            value={rate.every}
            onChange={(every) =>
              set((r) => {
                r.every = every;
              })
            }
          />
        ),
        spins: (
          <NumberInput
            className={styles.rate}
            aria-label={t("polls.wheel.rateSpins")}
            integer
            min={1}
            max={WHEEL_MAX_SPINS}
            value={rate.spins}
            onChange={(spins) =>
              set((r) => {
                r.spins = spins;
              })
            }
          />
        ),
        spinUnit: t("polls.wheel.spinUnit", { count: rate.spins }),
      })}
    </p>
  );
}

function SpinsSection({ settings, update, gifts }: TabProps) {
  const t = useT();
  const platforms = usePlatforms();
  const { wheel } = settings;
  const set = scopeUpdater(update, "wheel");
  const { command } = wheel;

  return (
    <Section
      title={t("polls.wheel.spins")}
      description={t("polls.wheel.spinsDescription")}
    >
      <Check
        label={t("polls.wheel.commandOn")}
        checked={command.on}
        onChange={(e) => {
          const on = e.target.checked;
          set((w) => {
            w.command.on = on;
          });
        }}
      />
      {command.on && (
        <>
          <FormGrid>
            <Field label={t("polls.wheel.keyword")}>
              <Input
                maxLength={POLLS_KEYWORD_MAX_LENGTH}
                value={command.keyword}
                onChange={(e) => {
                  const keyword = e.target.value;
                  set((w) => {
                    w.command.keyword = keyword;
                  });
                }}
              />
            </Field>
            <Field label={t("polls.wheel.cooldown")}>
              <div className={styles.row}>
                <NumberInput
                  className={styles.seconds}
                  integer
                  min={0}
                  max={POLL_MAX_SECONDS}
                  value={command.cooldown}
                  onChange={(cooldown) =>
                    set((w) => {
                      w.command.cooldown = cooldown;
                    })
                  }
                />
                <span className={styles.unit}>{t("polls.setup.seconds")}</span>
              </div>
            </Field>
          </FormGrid>
          <RolesField
            label={t("polls.wheel.roles")}
            value={command.roles}
            onChange={(roles) =>
              set((w) => {
                w.command.roles = roles;
              })
            }
          />
        </>
      )}

      <Field label={t("polls.wheel.sends")}>
        <div className={styles.voting}>
          <PlatformTabs
            label={t("polls.wheel.sends")}
            className={styles.voting_panel}
            panel={(tab) => {
              if (tab === "tiktok") {
                return (
                  <Field label={t("polls.wheel.gifts")}>
                    <GiftRows
                      value={wheel.tiktok}
                      onChange={(list) =>
                        set((w) => {
                          w.tiktok = list;
                        })
                      }
                      gifts={gifts}
                      // A new gift starts at 1 spin
                      fresh={(gift) => ({ gift, spins: 1 })}
                      amount={({ gift, spins }, name, change) => (
                        <span className={styles.votes_each}>
                          <NumberInput
                            className={styles.votes}
                            aria-label={t("polls.wheel.giftSpins", {
                              gift: name,
                            })}
                            integer
                            min={1}
                            max={WHEEL_MAX_SPINS}
                            value={spins}
                            onChange={(next) => change({ gift, spins: next })}
                          />
                          {t("polls.wheel.spinsEach", { count: spins })}
                        </span>
                      )}
                    />
                  </Field>
                );
              }
              const rate = wheel[tab];
              return (
                <>
                  <Check
                    label={t("polls.wheel.sendOn", {
                      sent: t(`polls.overlay.sent.${tab}`),
                    })}
                    checked={rate.on}
                    onChange={(e) => {
                      const on = e.target.checked;
                      set((w) => {
                        w[tab].on = on;
                      });
                    }}
                  />
                  {rate.on && (
                    <SpinLine
                      unit={RATES[tab]}
                      rate={rate}
                      set={(recipe) => set((w) => recipe(w[tab]))}
                    />
                  )}
                </>
              );
            }}
          />
        </div>
      </Field>

      {platforms.includes("twitch") && (
        <Field label={t("polls.wheel.reward")}>
          <Input
            maxLength={WHEEL_REWARD_MAX_LENGTH}
            placeholder={t("polls.wheel.rewardPlaceholder")}
            value={wheel.reward}
            onChange={(e) => {
              const reward = e.target.value;
              set((w) => {
                w.reward = reward;
              });
            }}
          />
        </Field>
      )}
    </Section>
  );
}
