import { Profile } from "@/common/schemas";
import { Btn, EmptyState, Input, Section, useListFocus } from "@/components";
import { Updater } from "@/hooks";
import { useT } from "@/ui/i18n";
import { FiArrowRight, FiPlus, FiTrash2 } from "react-icons/fi";
import styles from "../tts.module.css";

type Replacements = Profile["tts"]["replacements"];

interface Props {
  replacements: Replacements;
  update: Updater<Replacements>;
}

export function ReplacementsSection({ replacements, update }: Props) {
  const t = useT();
  const { list, add, removed } = useListFocus<HTMLDivElement>();
  return (
    <Section
      title={t("tts.replacements.title")}
      description={t("tts.replacements.description")}
      actions={
        <Btn
          ref={add}
          variant="icon"
          title={t("tts.replacements.add")}
          onClick={() =>
            update((r) => {
              r.push({ old: "", new: "" });
            })
          }
        >
          <FiPlus size={20} />
        </Btn>
      }
    >
      <div ref={list} className={styles.rows}>
        {replacements.map((replacement, index) => (
          <div key={index} className={styles.row}>
            <Input
              placeholder={t("tts.replacements.oldPlaceholder")}
              value={replacement.old}
              onChange={(e) =>
                update((r) => {
                  r[index].old = e.target.value;
                })
              }
            />
            <FiArrowRight size={16} className={styles.replacement_arrow} />
            <Input
              placeholder={t("tts.replacements.newPlaceholder")}
              value={replacement.new}
              onChange={(e) =>
                update((r) => {
                  r[index].new = e.target.value;
                })
              }
            />
            <Btn
              variant="icon"
              data-remove
              title={t("common.remove")}
              onClick={() =>
                removed(index, () =>
                  update((r) => {
                    r.splice(index, 1);
                  }),
                )
              }
            >
              <FiTrash2 size={18} />
            </Btn>
          </div>
        ))}

        {replacements.length === 0 && (
          <EmptyState>{t("tts.replacements.empty")}</EmptyState>
        )}
      </div>
    </Section>
  );
}
