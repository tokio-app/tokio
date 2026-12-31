import { VoiceData, VoiceEngine } from "@/common/types";
import { cx } from "@/helper/cx";
import {
  engineOptions,
  filterVoices,
  languageOptions,
  voiceEntries,
  VoiceFilter,
  voiceKey,
} from "@/helper/voices";
import { useLanguage, useT } from "@/ui/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { Btn, Input, Select } from "../Elements";
import { Modal } from "../Modal";
import { PlayButton, testProps } from "../PlayButton";
import { useVoicePreview } from "./useVoicePreview";
import styles from "./voiceselect.module.css";

type Props = {
  value: VoiceData;
  voices: VoiceData[];
  engines: VoiceEngine[];
  // Speed and pitch the previews play at
  filters: { speed: number; pitch: number };
  onSelect: (voice: VoiceData) => void;
  onClose: () => void;
};

export function VoicePicker({
  value,
  voices,
  engines,
  filters,
  onSelect,
  onClose,
}: Props) {
  const t = useT();
  const language = useLanguage();
  const [filter, setFilter] = useState<VoiceFilter>({
    search: "",
    engine: "",
    language: "",
  });
  const preview = useVoicePreview(filters);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(
    () => voiceEntries(voices, engines, language),
    [voices, engines, language],
  );
  const engineChoices = useMemo(
    () => engineOptions(entries, engines, language),
    [entries, engines, language],
  );
  const languageChoices = useMemo(
    () => languageOptions(entries, language),
    [entries, language],
  );
  const shown = useMemo(() => filterVoices(entries, filter), [entries, filter]);
  const selected = voiceKey(value);

  // Open on the current voice, once the voices are in.
  useEffect(() => {
    const list = listRef.current;
    const row = selectedRef.current;
    if (!list || !row) return;
    list.scrollTop = row.offsetTop - (list.clientHeight - row.clientHeight) / 2;
  }, [entries]);

  // The matches start at the top, wherever the list was scrolled to
  const change = (patch: Partial<VoiceFilter>) => {
    setFilter({ ...filter, ...patch });
    listRef.current?.scrollTo({ top: 0 });
  };

  return (
    <Modal
      title={t("components.voicePicker.title")}
      description={t("components.voicePicker.description")}
      maxWidth="640px"
      onClose={onClose}
      footer={<Btn onClick={onClose}>{t("common.cancel")}</Btn>}
    >
      <div className={styles.filters}>
        <Input
          autoFocus
          placeholder={t("components.voicePicker.searchPlaceholder")}
          value={filter.search}
          onChange={(e) => change({ search: e.target.value })}
        />
        <Select
          className={styles.filter}
          aria-label={t("components.voicePicker.engine")}
          options={engineChoices}
          value={filter.engine}
          onChange={(engine) => change({ engine })}
        />
        <Select
          searchable
          className={styles.filter}
          aria-label={t("components.voicePicker.language")}
          options={languageChoices}
          value={filter.language}
          onChange={(language) => change({ language })}
        />
      </div>

      <div ref={listRef} className={styles.list}>
        {shown.map(({ voice, key, details }) => (
          <div
            key={key}
            ref={key === selected ? selectedRef : undefined}
            className={styles.row}
          >
            <button
              type="button"
              className={cx(styles.pick, key === selected && styles.current)}
              aria-current={key === selected || undefined}
              title={voice.name}
              onClick={() => onSelect(voice)}
            >
              <span className={styles.name}>{voice.name}</span>
              <span className={styles.details}>{details}</span>
            </button>
            <PlayButton
              {...testProps(preview.previewing, key)}
              onClick={() => preview.toggle(voice, filter.language)}
            />
          </div>
        ))}

        {shown.length === 0 && (
          <p className={styles.status}>
            {voices.length === 0
              ? t("components.voicePicker.empty")
              : t("components.voicePicker.noMatch")}
          </p>
        )}
      </div>
    </Modal>
  );
}
