import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  Fan,
  Platform,
  PLATFORMS,
} from "@/common/types";
import { PLATFORM_LABELS, platformOf, viewerMatcher } from "@/common/util";
import {
  BackButton,
  EmptyState,
  Page,
  SearchToggle,
  Section,
  Spinner,
  tabPanel,
  Tabs,
  Toggle,
} from "@/components";
import { cx, formatDate, PLATFORM_ICONS } from "@/helper";
import { useIpcListener, useProfilePlatforms } from "@/hooks";
import { useLanguage, useT } from "@/ui/i18n";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ReactNode, useCallback, useId, useRef, useState } from "react";
import styles from "./fans.module.css";

type FansTab = Platform | "all";

// A row's height, until it's measured: the scrollbar goes by it
const ROW_HEIGHT = 57.5;

// Its half pixel too, which the virtualizer's own measure rounds away. jsdom
// gives an offsetHeight alone.
const rowHeight = (row: Element) =>
  row.getBoundingClientRect().height ||
  (row instanceof HTMLElement ? row.offsetHeight : 0);

// Draws the rows in view alone: a profile keeps thousands of fans. Apart from
// the page, so a scroll doesn't filter and sort them all again.
function FanList({
  fans,
  className,
  row,
}: {
  fans: Fan[];
  className: string;
  row: (fan: Fan) => ReactNode;
}) {
  const t = useT();
  const listRef = useRef<HTMLUListElement>(null);
  // Measured heights follow their fan through a new list
  const getItemKey = useCallback(
    (index: number) => `${platformOf(fans[index])}:${fans[index].userId}`,
    [fans],
  );
  const virtualizer = useVirtualizer({
    count: fans.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT,
    measureElement: rowHeight,
    getItemKey,
    overscan: 5,
  });

  return (
    <ul ref={listRef} className={className} aria-label={t("fans.title")}>
      {/* As tall as every row, which the drawn ones don't make it */}
      <li aria-hidden style={{ height: virtualizer.getTotalSize() }} />
      {virtualizer.getVirtualItems().map((item) => (
        <li
          key={item.key}
          ref={virtualizer.measureElement}
          data-index={item.index}
          className={styles.fan}
          // Not a transform, which blurs the text at half a pixel
          style={{ top: item.start }}
          aria-setsize={fans.length}
          aria-posinset={item.index + 1}
        >
          {row(fans[item.index])}
        </li>
      ))}
    </ul>
  );
}

export function Fans() {
  const t = useT();
  const panelId = useId();
  const language = useLanguage();
  // Each platform's in main's order: TikTok's by level, the others' by
  // months, then the most recently seen
  const [fans, setFans] = useState<Fan[]>();
  const platforms = useProfilePlatforms();
  const [picked, setPicked] = useState<FansTab>();
  const [search, setSearch] = useState("");
  const [superfansOnly, setSuperfansOnly] = useState(false);
  // Badges that didn't load. A few files serve every fan, so one is enough.
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());

  // The fans come after the profile (useProfilePlatforms asks for it), and
  // again on each switch. A failed reply still asks, so the list never
  // waits on the profile.
  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, () => {
    window.api.emit(APP_EVENTS.GET_FANS);
  });

  useIpcListener(APP_EVENTS_RESPONSE.FANS, (res) => {
    if (res) setFans(res.data);
  });

  // The profile's platforms and any a saved fan is on, then All with two or
  // more. The picked one is kept while it's there.
  const tabPlatforms = PLATFORMS.filter(
    (p) => platforms.includes(p) || fans?.some((fan) => platformOf(fan) === p),
  );
  const tabs: FansTab[] =
    tabPlatforms.length > 1 ? [...tabPlatforms, "all"] : tabPlatforms;
  const tab = picked && tabs.includes(picked) ? picked : tabs[0];
  const tiktok = tab === "tiktok";

  const query = search.trim();
  // An empty search names everyone
  const named = viewerMatcher(query);
  const onTab =
    tab === "all"
      ? // Nothing ranked across platforms: the most recently seen first
        fans?.toSorted((a, b) => b.seenAt - a.seenAt)
      : fans?.filter((fan) => platformOf(fan) === tab);
  // No search or Super Fans switch while the tab has no one to filter
  const filters = !!onTab?.length;
  const shown = onTab?.filter(
    (fan) => (!tiktok || !superfansOnly || fan.superfan) && named(fan),
  );

  const empty = () => {
    if (filters && query) return t("fans.noMatch", { query });
    if (tab === "all") return t("fans.emptyAll");
    if (tab === "youtube") return t("fans.emptyMembers");
    if (tab !== "tiktok") return t("fans.emptySubscribers");
    return filters && superfansOnly ? t("fans.noSuperfans") : t("fans.empty");
  };

  // A TikTok fan's level, with its badge on their own tab
  const level = (fan: Fan) => (
    <>
      {tiktok && fan.fanBadge && !broken.has(fan.fanBadge) && (
        <img
          className={styles.badge}
          src={fan.fanBadge}
          alt=""
          onError={() => setBroken((all) => new Set(all).add(fan.fanBadge))}
        />
      )}
      <span className={styles.number} aria-hidden>
        {fan.fanLevel}
      </span>
      <span className={styles.hidden}>
        {t("fans.level", { level: String(fan.fanLevel) })}
      </span>
    </>
  );

  // Another platform's months, the number in bold, else what they are there
  const months = (fan: Fan) => {
    if (fan.months === undefined) {
      return (
        <span className={styles.kind}>
          {t(platformOf(fan) === "youtube" ? "fans.member" : "fans.subscriber")}
        </span>
      );
    }
    const text = t("fans.months", { count: fan.months });
    const count = String(fan.months);
    const at = text.indexOf(count);
    return (
      <span className={styles.months}>
        {text.slice(0, at)}
        <span className={styles.number}>{count}</span>
        {text.slice(at + count.length)}
      </span>
    );
  };

  const row = (fan: Fan) => {
    const platform = platformOf(fan);
    const Icon = PLATFORM_ICONS[platform];
    return (
      <>
        {/* TikTok's and All's lead with a slot for the badge or the
            platform's icon, so the numbers line up */}
        <span
          className={cx(
            styles.lead,
            (tiktok || tab === "all") && styles.slotted,
          )}
        >
          {tab === "all" && (
            <Icon className={styles.icon} title={PLATFORM_LABELS[platform]} />
          )}
          {platform === "tiktok" ? level(fan) : months(fan)}
        </span>
        {/* The handle when TikTok sent no nickname, as Home's feed does */}
        <span className={styles.who}>
          <span className={styles.headline}>
            <span className={styles.name}>{fan.username || fan.handle}</span>
            {/* Every other platform's fan is a subscriber */}
            {platform === "tiktok" && fan.superfan && (
              <span className={styles.superfan}>{t("fans.superfan")}</span>
            )}
          </span>
          <span className={styles.handle}>{`@${fan.handle}`}</span>
        </span>
        <span className={styles.seen}>
          {t("fans.seen", {
            date: formatDate(fan.seenAt, language, "short"),
          })}
        </span>
      </>
    );
  };

  let content;
  if (!shown) {
    content = (
      <div className={styles.loading}>
        <Spinner size={20} />
      </div>
    );
  } else if (shown.length === 0) {
    content = <EmptyState>{empty()}</EmptyState>;
  } else {
    content = (
      <FanList
        fans={shown}
        className={cx(
          styles.list,
          tab === "all" ? styles.all : !tiktok && styles.wide,
        )}
        row={row}
      />
    );
  }

  const several = tabs.length > 1;
  // TikTok's alone: in the header with one platform, else by the tabs
  const only = (
    <Toggle
      className={styles.only}
      label={t("fans.superfansOnly")}
      checked={superfansOnly}
      onChange={(e) => setSuperfansOnly(e.target.checked)}
    />
  );

  return (
    <Page>
      <div className={styles.fans}>
        <Section
          icon={<BackButton to="/tools" title={t("tools.back")} />}
          title={t("fans.title")}
          description={t("fans.description")}
          actions={
            filters && (
              <>
                <SearchToggle
                  placeholder={t("fans.search")}
                  value={search}
                  onChange={setSearch}
                />
                {!several && tiktok && only}
              </>
            )
          }
        >
          {several && (
            // The switch at the row's end, as Home's + beside its tabs
            <div className={styles.tab_row}>
              <Tabs
                className={styles.tabs}
                label={t("fans.platform")}
                tabs={tabs.map((value) => {
                  if (value === "all") return { value, label: t("fans.all") };
                  const Icon = PLATFORM_ICONS[value];
                  return {
                    value,
                    icon: <Icon aria-hidden />,
                    label: PLATFORM_LABELS[value],
                  };
                })}
                value={tab}
                onChange={setPicked}
                panelId={panelId}
              />
              {filters && tiktok && only}
            </div>
          )}
          {several ? (
            <div {...tabPanel(panelId, tab)} className={styles.panel}>
              {content}
            </div>
          ) : (
            content
          )}
        </Section>
      </div>
    </Page>
  );
}
