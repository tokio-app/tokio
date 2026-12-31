import { MessageKey } from "@/common/i18n";
import { clockText } from "@/common/polls/board";
import {
  POLL_HELP_MAX_LENGTH,
  POLL_MAX_RATE,
  ViewerRole,
  VIEWER_ROLES,
  WHEEL_MAX_SPINS,
} from "@/common/schemas";
import { CustomGift, TOKIO_EVENTS } from "@/common/types";
import { roleName, rowRoles } from "@/common/util";
import {
  Check,
  Field,
  GiftMultiSelect,
  Input,
  NumberInput,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { cx } from "@/helper";
import { Updater } from "@/hooks";
import { coinsLabel } from "@/helper/gifts";
import homeStyles from "@/pages/Home/home.module.css";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { ReactNode, useState } from "react";
import styles from "../polls.module.css";

/**
 * What runs, its dot Rose while `live`, then a readout such as "128
 * entered" and the time left ticking, when there's one.
 */
export function StatusLine({
  live,
  status,
  readout,
  left = null,
}: {
  live: boolean;
  status: string;
  readout?: ReactNode;
  left?: number | null;
}) {
  const t = useT();
  return (
    <div className={styles.status}>
      <p className={cx(homeStyles.status, live && homeStyles.status_live)}>
        <span className={cx(homeStyles.dot, live && homeStyles.dot_live)} />
        {status}
      </p>
      {readout && <p className={styles.left}>{readout}</p>}
      {left !== null && (
        <p className={styles.left}>
          {rich(t("polls.poll.left"), {
            time: (
              <span role="timer" className={styles.clock}>
                {clockText(left)}
              </span>
            ),
          })}
        </p>
      )}
    </div>
  );
}

export type RateUnit = "coin" | "bit" | "dollar" | "kick";

// What a rate gives, its field's name and limits, and its word in the
// sentence, whose form follows the number. An amount must be more than 0, the
// votes may be 0.
const RATE_GIVES = {
  votes: {
    label: "polls.setup.rateVotes",
    limits: { min: 0, max: POLL_MAX_RATE },
    param: "voteUnit",
    word: "polls.setup.voteUnit",
  },
  spins: {
    label: "polls.wheel.rateSpins",
    limits: { integer: true, min: 1, max: WHEEL_MAX_SPINS },
    param: "spinUnit",
    word: "polls.wheel.spinUnit",
  },
} as const;

/**
 * "Every 100 Bits are worth 1 vote" or "spin it 1 time", both numbers
 * fields. Its plural form follows the amount. Every form of `text` keeps
 * {every} before what it gives, or a field typed in remounts when the form
 * changes.
 */
export function RateLine<Gives extends keyof typeof RATE_GIVES>({
  text,
  unit,
  gives,
  rate,
  set,
}: {
  text: MessageKey;
  unit: RateUnit;
  gives: Gives;
  rate: Record<"every" | Gives, number>;
  set: Updater<Record<"every" | Gives, number>>;
}) {
  const t = useT();
  const { label, limits, param, word } = RATE_GIVES[gives];
  const field = (
    part: "every" | Gives,
    name: MessageKey,
    range: { integer?: boolean; min: number; max: number },
  ) => (
    <NumberInput
      className={styles.rate}
      aria-label={t(name)}
      {...range}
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
      {rich(t(text, { count: rate.every }), {
        every: field("every", `polls.setup.amount.${unit}`, {
          min: 0.01,
          max: POLL_MAX_RATE,
        }),
        [gives]: field(gives, label, limits),
        [param]: t(word, { count: rate[gives] }),
      })}
    </p>
  );
}

/**
 * Gifts picked in one picker, then a row each with what it's worth, which
 * `amount` draws. A gift kept keeps its row, and a new one starts as
 * `fresh` makes it.
 */
export function GiftRows<T extends { gift: number }>({
  value,
  onChange,
  gifts,
  fresh,
  amount,
}: {
  value: T[];
  onChange: (value: T[]) => void;
  gifts: CustomGift[];
  fresh: (gift: number) => T;
  amount: (row: T, name: string, set: (row: T) => void) => ReactNode;
}) {
  const language = useLanguage();
  return (
    <div className={styles.gift_votes}>
      <GiftMultiSelect
        gifts={gifts}
        value={value.map((g) => g.gift)}
        onChange={(picked) =>
          onChange(
            picked.map(
              (gift) => value.find((g) => g.gift === gift) ?? fresh(gift),
            ),
          )
        }
      />
      {value.length > 0 && (
        <ul className={styles.gift_list}>
          {value.map((row, at) => {
            const known = gifts.find((g) => g.value === row.gift);
            const name = known?.label ?? String(row.gift);
            return (
              <li key={row.gift} className={styles.gift_row}>
                {known?.img ? (
                  <img src={known.img} alt="" className={styles.gift_img} />
                ) : (
                  <span />
                )}
                <span className={styles.gift_name}>{name}</span>
                <span className={styles.gift_coins}>
                  {known && coinsLabel(known.coins, language)}
                </span>
                {amount(row, name, (next) =>
                  onChange(value.map((g, i) => (i === at ? next : g))),
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Seconds, or none with `until` checked (saved as 0). Unchecking it goes
 * back to the last time typed, else `fallback`.
 */
export function SecondsField({
  label,
  until,
  value,
  max,
  fallback,
  onChange,
}: {
  label: string;
  until: string;
  value: number;
  max: number;
  fallback: number;
  onChange: (seconds: number) => void;
}) {
  const t = useT();
  const [last, setLast] = useState(value || fallback);
  return (
    <Field label={label}>
      <div className={styles.row}>
        <NumberInput
          className={styles.seconds}
          integer
          min={1}
          max={max}
          disabled={value === 0}
          value={value || last}
          onChange={(seconds) => {
            setLast(seconds);
            onChange(seconds);
          }}
        />
        <span className={styles.unit}>{t("polls.setup.seconds")}</span>
        <Check
          label={until}
          checked={value === 0}
          onChange={(e) => onChange(e.target.checked ? 0 : last)}
        />
      </div>
    </Field>
  );
}

// A whole number of seconds between min and max, with its unit after it
export function WholeSeconds({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (seconds: number) => void;
}) {
  const t = useT();
  return (
    <div className={styles.row}>
      <NumberInput
        className={styles.seconds}
        integer
        min={min}
        max={max}
        value={value}
        onChange={onChange}
      />
      <span className={styles.unit}>{t("polls.setup.seconds")}</span>
    </div>
  );
}

/**
 * The overlay's instructions: the streamer's own words, the automatic ones
 * (`placeholder`) while it's empty, none with Hide them checked.
 */
export function InstructionsField({
  help,
  shown,
  placeholder,
  onHelp,
  onShown,
}: {
  help: string;
  shown: boolean;
  placeholder: string;
  onHelp: (help: string) => void;
  onShown: (shown: boolean) => void;
}) {
  const t = useT();
  return (
    <Field label={t("polls.setup.instructions")}>
      <div className={styles.row}>
        <Input
          className={styles.instructions}
          maxLength={POLL_HELP_MAX_LENGTH}
          placeholder={placeholder}
          disabled={!shown}
          value={help}
          onChange={(e) => onHelp(e.target.value)}
        />
        <Check
          label={t("polls.setup.hideInstructions")}
          checked={!shown}
          onChange={(e) => onShown(!e.target.checked)}
        />
      </div>
    </Field>
  );
}

// Viewers' roles as their chat says them, as a chat trigger row's
const CHAT_ROW = { type: TOKIO_EVENTS.CHAT } as const;

/**
 * Who may take part: the roles the profile's platforms' chat says, named as
 * those platforms call them, and a role saved before, to clear. None
 * checked is any viewer.
 */
export function RolesField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ViewerRole[];
  onChange: (roles: ViewerRole[]) => void;
}) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  const offered = rowRoles(CHAT_ROW, platforms);
  const choices = VIEWER_ROLES.filter(
    (role) => offered.includes(role) || value.includes(role),
  );
  return (
    <Field label={label}>
      <div className={styles.row}>
        {choices.map((role) => (
          <Check
            key={role}
            label={roleName(role, CHAT_ROW, platforms, language)}
            checked={value.includes(role)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...value, role]
                  : value.filter((r) => r !== role),
              )
            }
          />
        ))}
      </div>
      <p className={styles.hint}>{t("polls.setup.anyViewer")}</p>
    </Field>
  );
}
