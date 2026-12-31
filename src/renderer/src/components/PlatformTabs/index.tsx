import { Platform, PLATFORMS } from "@/common/types";
import { PLATFORM_LABELS } from "@/common/util";
import { usePlatforms } from "@/context/platforms";
import { PLATFORM_ICONS } from "@/helper";
import { ReactNode, useId, useState } from "react";
import { tabPanel, Tabs } from "../Elements";

/** A platform's tab, by its icon and name, for `Tabs`. */
export const platformTab = (value: Platform) => {
  const Icon = PLATFORM_ICONS[value];
  return { value, icon: <Icon aria-hidden />, label: PLATFORM_LABELS[value] };
};

/**
 * A tab per platform of the profile's, in PLATFORMS' order, then what
 * `panel` draws for the one picked, in a box with `className`. One platform
 * alone needs no tabs.
 */
export function PlatformTabs({
  label,
  panel,
  className,
  tabsClassName,
}: {
  label: string;
  panel: (platform: Platform) => ReactNode;
  className?: string;
  tabsClassName?: string;
}) {
  const id = useId();
  const profilePlatforms = usePlatforms();
  const tabs = PLATFORMS.filter((p) => profilePlatforms.includes(p));
  // Page state, not saved
  const [picked, setPicked] = useState<Platform>();
  const tab = (picked && tabs.includes(picked) ? picked : tabs[0]) ?? "tiktok";
  const several = tabs.length > 1;

  return (
    <>
      {several && (
        <Tabs
          className={tabsClassName}
          label={label}
          tabs={tabs.map(platformTab)}
          value={tab}
          onChange={setPicked}
          panelId={id}
        />
      )}
      <div
        key={tab}
        {...(several ? tabPanel(id, tab) : {})}
        className={className}
      >
        {panel(tab)}
      </div>
    </>
  );
}
