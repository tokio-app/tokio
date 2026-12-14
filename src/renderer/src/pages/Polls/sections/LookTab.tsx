import { MessageKey } from "@/common/i18n";
import {
  PollsAnchor,
  PollsLook,
  PollsNumbers,
  PollsSpacing,
} from "@/common/schemas";
import {
  Check,
  Color,
  Field,
  FontSelect,
  FormGrid,
  NumberInput,
  RadioGroup,
  Section,
  Select,
  tabPanel,
  Tabs,
} from "@/components";
import { scopeUpdater } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useId, useState } from "react";
import { BoardPreview } from "../BoardPreview";
import { PollsCard, TabProps } from "../helper";
import styles from "../polls.module.css";

const ANCHORS: { value: PollsAnchor; label: MessageKey }[] = [
  { value: "top", label: "polls.look.top" },
  { value: "bottom", label: "polls.look.bottom" },
];

const SPACINGS: { value: PollsSpacing; label: MessageKey }[] = [
  { value: "compact", label: "polls.look.compact" },
  { value: "normal", label: "polls.look.normal" },
  { value: "roomy", label: "polls.look.roomy" },
];

const NUMBERS: { value: PollsNumbers; label: MessageKey }[] = [
  { value: "percent", label: "polls.look.percent" },
  { value: "votes", label: "polls.look.votes" },
  { value: "both", label: "polls.look.both" },
];

const COLORS = [
  { key: "card_color", label: "polls.look.card" },
  { key: "text_color", label: "polls.look.text" },
  { key: "accent_color", label: "polls.look.accent" },
  { key: "bar_color", label: "polls.look.bars" },
  { key: "track_color", label: "polls.look.track" },
  { key: "border_color", label: "polls.look.borderColor" },
] as const;

const CARDS: { value: PollsCard; label: MessageKey }[] = [
  { value: "poll", label: "polls.page.tabPoll" },
  { value: "giveaway", label: "polls.page.tabGiveaway" },
  { value: "wheel", label: "polls.page.tabWheel" },
];

const SHOWS = [
  { key: "show_title", label: "polls.look.showTitle" },
  { key: "show_time", label: "polls.look.showTime" },
  { key: "show_total", label: "polls.look.showTotal" },
] as const;

/** How every card looks on stream, under a preview that stays in view. */
export function LookTab(props: TabProps) {
  const t = useT();
  const id = useId();
  const panelId = useId();
  // Page state, not saved: which card the preview draws
  const [card, setCard] = useState<PollsCard>("poll");
  const { look } = props.settings;
  const set = scopeUpdater(props.update, "look");

  // A whole number the look keeps between min and max
  const number = (
    key: "corners" | "border" | "bar_size" | "size",
    min: number,
    max: number,
  ) => (
    <NumberInput
      integer
      min={min}
      max={max}
      value={look[key]}
      onChange={(value) =>
        set((l) => {
          l[key] = value;
        })
      }
    />
  );

  const choose =
    <K extends keyof PollsLook>(key: K) =>
    (value: PollsLook[K]) =>
      set((l) => {
        l[key] = value;
      });

  return (
    <>
      {/* Sticks above the settings, so every change shows as it's made */}
      <div className={styles.look_preview}>
        <Tabs
          label={t("polls.look.preview")}
          panelId={panelId}
          value={card}
          onChange={setCard}
          tabs={CARDS.map(({ value, label }) => ({ value, label: t(label) }))}
        />
        <div {...tabPanel(panelId, card)}>
          <BoardPreview card={card} {...props} />
        </div>
      </div>

      <Section
        title={t("polls.look.colors")}
        description={t("polls.look.description")}
      >
        <div className={styles.colors}>
          {COLORS.map(({ key, label }) => (
            <Field key={key} label={t(label)}>
              <Color value={look[key]} onChange={choose(key)} />
            </Field>
          ))}
        </div>
      </Section>

      <Section
        title={t("polls.look.shape")}
        description={t("polls.look.shapeDescription")}
      >
        <FormGrid>
          <Field
            label={t("polls.look.corners")}
            hint={t("polls.look.sizeHint")}
          >
            {number("corners", 0, 100)}
          </Field>
          <Field label={t("polls.look.border")}>
            {number("border", 0, 10)}
          </Field>
          <Field
            label={t("polls.look.barSize")}
            hint={t("polls.look.sizeHint")}
          >
            {number("bar_size", 50, 300)}
          </Field>
          <Field label={t("polls.look.spacing")}>
            <Select
              value={look.spacing}
              options={SPACINGS.map(({ value, label }) => ({
                value,
                label: t(label),
              }))}
              onChange={choose("spacing")}
            />
          </Field>
        </FormGrid>
      </Section>

      <Section
        title={t("polls.look.onCard")}
        description={t("polls.look.onCardDescription")}
      >
        <Field label={t("polls.look.shows")}>
          <div className={styles.row}>
            {SHOWS.map(({ key, label }) => (
              <Check
                key={key}
                label={t(label)}
                checked={look[key]}
                onChange={(e) => choose(key)(e.target.checked)}
              />
            ))}
          </div>
        </Field>
        <FormGrid>
          <Field label={t("polls.look.numbers")}>
            <Select
              value={look.numbers}
              options={NUMBERS.map(({ value, label }) => ({
                value,
                label: t(label),
              }))}
              onChange={choose("numbers")}
            />
          </Field>
        </FormGrid>
      </Section>

      <Section
        title={t("polls.look.place")}
        description={t("polls.look.placeDescription")}
      >
        <FormGrid>
          <Field label={t("polls.look.size")} hint={t("polls.look.sizeHint")}>
            {number("size", 50, 200)}
          </Field>
          <Field label={t("polls.look.font")}>
            <FontSelect value={look.font} onChange={choose("font")} />
          </Field>
          <p className={styles.note}>{t("common.fontsNote")}</p>
        </FormGrid>

        <Field label={t("polls.look.anchor")}>
          <RadioGroup
            name={`${id}-anchor`}
            value={look.anchor}
            options={ANCHORS.map(({ value, label }) => ({
              value,
              label: t(label),
            }))}
            onChange={choose("anchor")}
          />
        </Field>
      </Section>
    </>
  );
}
