import {
  BackButton,
  Page,
  Section,
  ServerOffNotice,
  Spinner,
} from "@/components";
import { PlatformsContext } from "@/context/platforms";
import { useProfilePlatforms } from "@/hooks";
import toolsStyles from "@/pages/Tools/tools.module.css";
import { useT } from "@/ui/i18n";
import { useTimerPush } from "./helper";
import { TimerSections } from "./sections/TimerSections";

export function CountdownTimer() {
  const t = useT();
  const timer = useTimerPush();
  // The rows follow the profile's platforms
  const platforms = useProfilePlatforms();

  return (
    <PlatformsContext value={platforms}>
      <Page width="wide" layout="aside">
        <ServerOffNotice message="tools.countdown.serverOff" />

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
