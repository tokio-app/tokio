import { MessageKey } from "@/common/i18n";
import { PollsAnchor } from "@/common/schemas";
import {
  Color,
  Field,
  FontSelect,
  FormGrid,
  NumberInput,
  RadioGroup,
  Section,
} from "@/components";
import { scopeUpdater } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useId } from "react";
import { BoardPreview } from "../BoardPreview";
import { TabProps } from "../helper";
import styles from "../polls.module.css";

const ANCHORS: { value: PollsAnchor; label: MessageKey }[] = [
  { value: "top", label: "polls.look.top" },
  { value: "bottom", label: "polls.look.bottom" },
];

const COLORS = [
  { key: "card_color", label: "polls.look.card" },
  { key: "text_color", label: "polls.look.text" },
  { key: "accent_color", label: "polls.look.accent" },
] as const;

/** How every card looks on stream, under a preview that follows it. */
export function LookTab(props: TabProps) {
  const t = useT();
  const id = useId();
  const { look } = props.settings;
  const set = scopeUpdater(props.update, "look");

  return (
    <Section
      title={t("polls.page.tabLook")}
      description={t("polls.look.description")}
    >
      <BoardPreview {...props} />

      <div className={styles.colors}>
        {COLORS.map(({ key, label }) => (
          <Field key={key} label={t(label)}>
            <Color
              value={look[key]}
              onChange={(color) =>
                set((l) => {
                  l[key] = color;
                })
              }
            />
          </Field>
        ))}
      </div>

      <FormGrid>
        <Field label={t("polls.look.size")} hint={t("polls.look.sizeHint")}>
          <NumberInput
            integer
            min={50}
            max={200}
            value={look.size}
            onChange={(size) =>
              set((l) => {
                l.size = size;
              })
            }
          />
        </Field>
        <Field label={t("polls.look.font")}>
          <FontSelect
            value={look.font}
            onChange={(font) =>
              set((l) => {
                l.font = font;
              })
            }
          />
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
          onChange={(anchor) =>
            set((l) => {
              l.anchor = anchor;
            })
          }
        />
      </Field>
    </Section>
  );
}
