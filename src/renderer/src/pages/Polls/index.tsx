import { PollsSettings } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, CustomGift } from "@/common/types";
import { defaultProfile, getOverlayURL, POLLS_PATH } from "@/common/util";
import {
  BackButton,
  CopyField,
  Field,
  Page,
  Section,
  Spinner,
  tabPanel,
  Tabs,
} from "@/components";
import { PlatformsContext } from "@/context/platforms";
import { cx } from "@/helper";
import {
  Updater,
  useAutosave,
  useIpcListener,
  useIpcRequest,
  useServerEnabled,
} from "@/hooks";
import homeStyles from "@/pages/Home/home.module.css";
import toolsStyles from "@/pages/Tools/tools.module.css";
import { rich, useT } from "@/ui/i18n";
import { Link } from "@tanstack/react-router";
import { produce } from "immer";
import { useId, useState } from "react";
import {
  giveawayRunning,
  pollRunning,
  PollsPush,
  usePollsPush,
  wheelShown,
} from "./helper";
import styles from "./polls.module.css";
import { GiveawayTab } from "./sections/GiveawayTab";
import { LookTab } from "./sections/LookTab";
import { PollTab } from "./sections/PollTab";
import { WheelTab } from "./sections/WheelTab";

type PollsTab = "poll" | "giveaway" | "wheel" | "look";

export function Polls() {
  const t = useT();
  const serverEnabled = useServerEnabled();
  const polls = usePollsPush();
  // The votes' hints and the preview's help line name what they send
  const [platforms, setPlatforms] = useState(defaultProfile.platforms);

  useIpcRequest(APP_EVENTS.GET_PROFILE);
  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, (res) => {
    if (res?.success && res.profile) setPlatforms(res.profile.platforms);
  });

  return (
    <PlatformsContext value={platforms}>
      <Page width="wide" layout="aside">
        {!serverEnabled && (
          <p className={toolsStyles.notice}>
            {rich(t("polls.page.serverOff"), {
              link: (text) => <Link to="/settings">{text}</Link>,
            })}
          </p>
        )}

        {/* Its own box, so the tabs' line ends it instead of a divider */}
        <div className={styles.header}>
          <Section
            icon={<BackButton to="/tools" title={t("tools.back")} />}
            title={t("polls.page.title")}
            description={t("polls.page.description")}
          >
            <Field label={t("common.overlayUrl")}>
              <CopyField
                value={getOverlayURL(POLLS_PATH)}
                title={t("polls.page.copyUrl")}
              />
            </Field>
          </Section>
        </div>

        {polls ? (
          <PollsTabs polls={polls} />
        ) : (
          <div className={toolsStyles.loading}>
            <Spinner size={20} />
          </div>
        )}
      </Page>
    </PlatformsContext>
  );
}

/**
 * The tabs, each a page of sections. Their settings save as they change
 * through one autosave, while main keeps pushing what runs.
 */
function PollsTabs({ polls }: { polls: PollsPush }) {
  const t = useT();
  const panelId = useId();
  const [tab, setTab] = useState<PollsTab>("poll");
  const [gifts, setGifts] = useState<CustomGift[]>([]);
  const [settings, setSettings] = useAutosave(polls.data.settings, (value) =>
    window.api.emit(APP_EVENTS.SET_POLLS_SETTINGS, { settings: value }),
  );
  const update: Updater<PollsSettings> = (recipe) =>
    setSettings((s) => produce<PollsSettings, PollsSettings>(s, recipe));

  useIpcRequest(APP_EVENTS.GET_GIFTS);
  useIpcListener(APP_EVENTS_RESPONSE.GET_GIFTS, (res) => {
    if (res) setGifts(res.data);
  });

  const props = { polls, settings, update, gifts };

  return (
    <>
      <Tabs
        className={styles.tabs}
        label={t("polls.page.title")}
        panelId={panelId}
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: "poll",
            label: marked(t("polls.page.tabPoll"), pollRunning(polls)),
          },
          {
            value: "giveaway",
            label: marked(t("polls.page.tabGiveaway"), giveawayRunning(polls)),
          },
          {
            value: "wheel",
            label: marked(t("polls.page.tabWheel"), wheelShown(polls)),
          },
          { value: "look", label: t("polls.page.tabLook") },
        ]}
      />
      <div {...tabPanel(panelId, tab)}>
        {tab === "poll" && <PollTab {...props} />}
        {tab === "giveaway" && <GiveawayTab {...props} />}
        {tab === "wheel" && <WheelTab {...props} />}
        {tab === "look" && <LookTab {...props} />}
      </div>
    </>
  );
}

// A tab's name, with a Rose dot while what it runs runs
function marked(label: string, running: boolean) {
  return (
    <>
      {label}
      {running && <Running />}
    </>
  );
}

function Running() {
  const t = useT();
  return (
    <>
      <span className={cx(homeStyles.dot, homeStyles.dot_live)} />
      <span className={styles.hidden}>{t("polls.page.tabRunning")}</span>
    </>
  );
}
