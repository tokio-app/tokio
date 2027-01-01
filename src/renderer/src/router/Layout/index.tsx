import Logo from "@/assets/logo.png";
import { EntityMetadata } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { NotificationBell, ProfileDropdown, UpdateButton } from "@/components";
import { RestingContext } from "@/context/resting";
import {
  closeSettings,
  useAudio,
  useCameraCapture,
  useIpcListener,
  useIpcRequest,
  useNotifications,
  useUpdateStatus,
  useWindowRest,
} from "@/hooks";
import { forgetFile } from "@/pages/StudioEditor/clipboard";
import { useT } from "@/ui/i18n";
import { TitleBar } from "@/ui/TitleBar";
import { Link, Outlet, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  LuFlaskConical,
  LuGamepad2,
  LuInfo,
  LuListMusic,
  LuMessageSquareWarning,
  LuPartyPopper,
  LuPencilRuler,
  LuPictureInPicture2,
  LuRadio,
  LuSettings,
  LuSpeech,
} from "react-icons/lu";
import styles from "./layout.module.css";

// Lucide only, so the rail's strokes match
const NAV_ITEMS = [
  { to: "/", label: "nav.home", icon: LuRadio },
  { to: "/overlays", label: "nav.overlays", icon: LuPictureInPicture2 },
  { to: "/studio", label: "nav.studio", icon: LuPencilRuler },
  { to: "/tts", label: "nav.tts", icon: LuSpeech },
  { to: "/alerts", label: "nav.alerts", icon: LuPartyPopper },
  { to: "/music", label: "nav.music", icon: LuListMusic },
  { to: "/games", label: "nav.games", icon: LuGamepad2 },
  // Pinned to the bottom of the sidebar from here on
  {
    // A window of its own, so a button
    opens: APP_EVENTS.OPEN_REPORT,
    label: "nav.report",
    icon: LuMessageSquareWarning,
    bottom: true,
  },
  { to: "/tools", label: "nav.tools", icon: LuFlaskConical },
  // Shows the license notices, keep it in the sidebar
  { to: "/about", label: "nav.about", icon: LuInfo },
  { to: "/settings", label: "nav.settings", icon: LuSettings },
] as const;

export function Layout() {
  const t = useT();
  const { resumeContext } = useAudio();
  const notifications = useNotifications();
  const updateStatus = useUpdateStatus();
  // Overlay Studio's cameras, captured here while pages show them
  useCameraCapture();
  const resting = useWindowRest();

  // Connecting or connected, which locks the profile
  const [isConnected, setIsConnected] = useState(false);
  const [live, setLive] = useState(false);
  const [profiles, setProfiles] = useState<EntityMetadata[]>([]);
  const [activeProfile, setActiveProfile] = useState<EntityMetadata>({
    file: "",
    name: "",
  });
  const [namesHidden, setNamesHidden] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  useIpcRequest(APP_EVENTS.GET_SETTINGS);
  // Main pushes CONNECTED only as the connection changes, so ask after a
  // reload too
  useIpcRequest(APP_EVENTS.IS_CONNECTED);

  useIpcListener(APP_EVENTS_RESPONSE.GET_SETTINGS, (res) => {
    if (!res?.success) return;
    setProfiles(res.data!.profiles);
    setActiveProfile(res.data!.settings.activeProfile);
  });

  // A deleted file leaves Overlay Studio's clipboard, which outlives its
  // editor, so a paste can't bring it back
  useIpcListener(APP_EVENTS_RESPONSE.ALERT_FILE_REMOVED, (res) => {
    if (res) forgetFile(res.field, res.file);
  });

  useIpcListener(APP_EVENTS_RESPONSE.CONNECTED, (res) => {
    if (!res) return;
    setIsConnected(res.success);
    setLive(res.live);
  });

  useEffect(() => {
    resumeContext();
  }, [resumeContext]);

  // A page closed with the focus still in a field, by the mouse's Back
  // button, fires no blur
  const router = useRouter();
  useEffect(
    () => router.subscribe("onBeforeNavigate", closeSettings),
    [router],
  );

  // The sidebar's names cover the page's edge, so Escape hides them until the
  // pointer or focus moves to another link (WCAG 1.4.13)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNamesHidden(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className={styles.container}>
      {/* Past the title bar's and the sidebar's stops */}
      <a
        href="#content"
        className={styles.skip}
        onClick={(e) => {
          // The router owns the hash
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        {t("layout.skipToContent")}
      </a>
      <TitleBar target="main" logo={Logo} live={live}>
        <ProfileDropdown
          disabled={isConnected}
          profiles={profiles}
          active={activeProfile}
          onProfileSelected={(file) => {
            // Changes still waiting go to the profile they were made on.
            closeSettings();
            window.api.emit(APP_EVENTS.SET_PROFILE, { file });
          }}
        />
        <UpdateButton titleBar status={updateStatus} connected={isConnected} />
        <NotificationBell
          history={notifications.history}
          unread={notifications.unread}
          unreadError={notifications.unreadError}
          onSeen={notifications.markSeen}
          onClear={notifications.clear}
        />
      </TitleBar>

      <div className={styles.main_area}>
        <nav
          className={styles.sidebar}
          data-names={namesHidden ? "hidden" : undefined}
        >
          {NAV_ITEMS.map((item) => {
            const props = {
              className: `${styles.sidebar_item} ${
                "bottom" in item ? styles.sidebar_item_bottom : ""
              }`,
              onMouseEnter: () => setNamesHidden(false),
              onFocus: () => setNamesHidden(false),
            };
            const name = (
              <span className={styles.sidebar_name}>{t(item.label)}</span>
            );
            return "to" in item ? (
              <Link
                key={item.label}
                to={item.to}
                activeProps={{ className: styles.sidebar_item_active }}
                {...props}
              >
                {/* The tour's pieces (components/Tour), by their page */}
                <item.icon size={20} data-tour={item.to} />
                {name}
              </Link>
            ) : (
              <button
                key={item.label}
                onClick={() => window.api.emit(item.opens)}
                {...props}
              >
                <item.icon size={20} />
                {name}
              </button>
            );
          })}
        </nav>

        {/* Focusable for the skip link, and for a dialog that closes after
            its opener left */}
        <main
          ref={mainRef}
          id="content"
          className={styles.content}
          tabIndex={-1}
        >
          <RestingContext value={resting}>
            <Outlet />
          </RestingContext>
        </main>
      </div>
    </div>
  );
}
