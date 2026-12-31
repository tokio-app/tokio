import { AppSettings } from "@/common/schemas";
import { APP_EVENTS } from "@/common/types";
import {
  EULER_PRICING_URL,
  EULER_SIGNUP_URL,
  EULER_STREAM_URL,
} from "@/common/util";
import { Field, FormGrid, Input, Section } from "@/components";
import { useAutosave } from "@/hooks";
import { rich, useT } from "@/ui/i18n";
import { ReactNode } from "react";
import { FiBox } from "react-icons/fi";
import styles from "../settings.module.css";

interface Props {
  settings: AppSettings;
}

const link = (href: string) => (text: ReactNode) => (
  <a className={styles.link} href={href} target="_blank" rel="noreferrer">
    {text}
  </a>
);

export function ProvidersSection({ settings }: Props) {
  const t = useT();
  const { name, key: saved } = settings.activeConnProvider;
  // Saved as it changes
  const [key, setKey] = useAutosave(saved, (key) =>
    window.api.emit(APP_EVENTS.SET_PROVIDER, { name, key, type: "connector" }),
  );
  return (
    <Section
      icon={<FiBox />}
      title="TikTok LIVE"
      description={rich(t("settings.providers.description"), {
        euler: link(EULER_STREAM_URL),
        signup: link(EULER_SIGNUP_URL),
        pricing: link(EULER_PRICING_URL),
      })}
    >
      <FormGrid>
        <Field label={t("settings.providers.key")}>
          <Input
            type="password"
            placeholder={t("settings.providers.keyPlaceholder")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </Field>
      </FormGrid>
    </Section>
  );
}
