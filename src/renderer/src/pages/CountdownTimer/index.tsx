import { BackButton, Page, Section, Spinner } from "@/components";
import { PlatformsContext } from "@/context/platforms";
import { useProfilePlatforms, useServerEnabled } from "@/hooks";
import toolsStyles from "@/pages/Tools/tools.module.css";
import { rich, useT } from "@/ui/i18n";
import { Link } from "@tanstack/react-router";
import { useTimerPush } from "./helper";
import { TimerSections } from "./sections/TimerSections";

export function CountdownTimer() {
  const t = useT();
  const serverEnabled = useServerEnabled();
  const timer = useTimerPush();
  // The rows follow the profile's platforms
  const platforms = useProfilePlatforms();

  return (
    <PlatformsContext value={platforms}>
      <Page width="wide" layout="aside">
        {!serverEnabled && (
          <p className={toolsStyles.notice}>
            {rich(t("tools.countdown.serverOff"), {
              link: (text) => <Link to="/settings">{text}</Link>,
            })}
          </p>
        )}

        {timer ? (
          <TimerSections timer={timer} />
        ) : (
          // The header until the timer comes, so the page can go back
          <Section
            icon={<BackButton to="/tools" title={t("tools.back")} />}
            title={t("tools.countdown.title")}
            description={t("tools.countdown.description")}
          >
            <div className={toolsStyles.loading}>
              <Spinner size={20} />
            </div>
          </Section>
        )}
      </Page>
    </PlatformsContext>
  );
}
