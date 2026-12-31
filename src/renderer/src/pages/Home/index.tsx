import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  MusicInfo,
  Platform,
  PlatformStatus,
  PLATFORMS,
} from "@/common/types";
import {
  defaultProfile,
  defaultStoreData,
  FAKE_LIVE,
  isPlatform,
} from "@/common/util";
import { Modal } from "@/components";
import {
  useClose,
  useImmerState,
  useIpcListener,
  useIpcRequest,
  useServerSwitch,
} from "@/hooks";
import { Profile } from "@/common/schemas";
import { useT } from "@/ui/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./home.module.css";
import {
  feedKinds,
  HomeTab,
  LiveGifters,
  livePlatforms,
  NO_SESSION,
  Views,
} from "./helper";
import { ActivitySection } from "./sections/ActivitySection";
import { DashboardSection } from "./sections/DashboardSection";
import { FeaturesSection } from "./sections/FeaturesSection";
import { FeedModal } from "./sections/FeedModal";
import { LiveSection } from "./sections/LiveSection";
import { PausedSection } from "./sections/PausedSection";

export function Home() {
  const t = useT();
  const [username, setUsername] = useState(defaultProfile.connector.username);
  const usernameField = useRef<HTMLInputElement>(null);
  const [channels, setChannels] = useState(defaultProfile.channels);
  // The names the profile's file holds, null until one loads
  const saved = useRef<{
    file?: string;
    username: string;
    channels: Profile["channels"];
  } | null>(null);
  // The field being typed in when another profile loaded, which keeps a name
  // meant for the last one
  const foreign = useRef<Platform | null>(null);
  const typed = useRef({ username, channels });
  const [profile, setProfile] = useState(defaultProfile);
  const [features, updateFeatures, setFeatures] = useImmerState(
    defaultStoreData.settings.activeFeatures,
  );
  const [server, setServer] = useState({ enabled: false, overlays: 0 });
  // As in Settings: on asks first, and main answers with the settings
  const serverSwitch = useServerSwitch((enabled) =>
    setServer((s) => ({ ...s, enabled })),
  );
  const [feed, setFeed] = useState(defaultStoreData.settings.activityFeed);
  const [editingFeed, setEditingFeed] = useState(false);
  const [musicConnected, setMusicConnected] = useState(false);
  // Until settings load, so the hint doesn't flash
  const [needsKey, setNeedsKey] = useState(false);
  const [platforms, setPlatforms] = useState(defaultProfile.platforms);
  const [twitchLogin, setTwitchLogin] = useState("");
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<
    Partial<Record<Platform, PlatformStatus>>
  >({});
  const [reconnecting, setReconnecting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [likes, setLikes] = useState(0);
  const [views, setViews] = useState<Views>({
    current: 0,
    total: 0,
    platformViewers: {},
  });
  const [session, setSession] = useState(NO_SESSION);
  const [gifters, setGifters] = useState<LiveGifters>({
    byPlatform: {},
    subsByPlatform: {},
  });
  const [songs, setSongs] = useState<MusicInfo[]>([]);
  const [paused, setPaused] = useState(false);
  // The tab picked over the connection and the numbers, null for the first
  const [picked, setPicked] = useState<HomeTab | null>(null);

  useIpcRequest(APP_EVENTS.GET_PROFILE);
  useIpcRequest(APP_EVENTS.GET_SETTINGS);
  useIpcRequest(APP_EVENTS.IS_CONNECTED);
  useIpcRequest(APP_EVENTS.IS_MUSIC_CONNECTED);
  useIpcRequest(APP_EVENTS.GET_LIVE_SESSION);
  useIpcRequest(APP_EVENTS.GET_LIVE_GIFTERS);
  useIpcRequest(APP_EVENTS.GET_SONGS);
  // Asked too, since a reload mid-pause would miss the push
  useIpcRequest(APP_EVENTS.GET_CONTROLS);

  useIpcListener(APP_EVENTS_RESPONSE.CONTROLS, (res) => {
    if (res) setPaused(res.paused);
  });

  // Names pushed while the streamer types one keep what they typed
  const typing = () => {
    const focused = document.activeElement;
    if (focused === usernameField.current) return "tiktok";
    const channel =
      focused instanceof HTMLElement ? focused.dataset.channel : undefined;
    return isPlatform(channel) ? channel : null;
  };
  const takeNames = (name: string, held: Profile["channels"]) => {
    const field = typing();
    const now = typed.current;
    const next = {
      username: field === "tiktok" ? now.username : name,
      channels:
        field && field !== "tiktok"
          ? { ...held, [field]: now.channels[field] ?? "" }
          : held,
    };
    // Not after the render: leaving before it would save the last names
    typed.current = next;
    setUsername(next.username);
    setChannels(next.channels);
    if (field !== foreign.current) foreign.current = null;
    if (saved.current) {
      saved.current = { ...saved.current, username: name, channels: held };
    }
  };

  useEffect(() => {
    typed.current = { username, channels };
  });

  // Leaving Home, or the profile, saves the names typed without a Connect. A
  // field that was only emptied keeps the saved one, as Connect takes none.
  const saveTyped = useCallback(() => {
    if (!saved.current) return;
    const { file, ...held } = saved.current;
    const { username, channels } = typed.current;
    const changed = (platform: Platform, now = "", before = "") =>
      platform !== foreign.current && now.trim() !== "" && now !== before;
    const renamed = changed("tiktok", username, held.username);
    const others = PLATFORMS.filter((p) =>
      changed(p, channels[p], held.channels[p]),
    );
    if (!renamed && others.length === 0) return;
    const names = {
      ...(renamed && { username }),
      ...(others.length > 0 && {
        channels: Object.fromEntries(others.map((p) => [p, channels[p]])),
      }),
    };
    saved.current = {
      file,
      username: names.username ?? held.username,
      channels: { ...held.channels, ...names.channels },
    };
    window.api.emit(APP_EVENTS.SET_CHANNELS, { file, ...names });
  }, []);
  useClose(saveTyped);

  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, (res) => {
    if (!res?.success) return;
    const { connector, channels, platforms } = res.profile!;
    setProfile(res.profile!);
    setPlatforms(platforms);
    if (saved.current && saved.current.file !== res.file) {
      foreign.current = typing();
    }
    saved.current = { file: res.file, username: connector.username, channels };
    takeNames(connector.username, channels);
  });

  // Names saved without connecting, as the first-start dialog saves them:
  // what main holds, also when it refused them
  useIpcListener(APP_EVENTS_RESPONSE.SET_CHANNELS, (res) => {
    if (res) takeNames(res.username, res.channels);
  });

  useIpcListener(APP_EVENTS_RESPONSE.GET_SETTINGS, (res) => {
    if (!res?.success) return;
    const settings = res.data!.settings;
    setFeatures(settings.activeFeatures);
    setFeed(settings.activityFeed);
    setNeedsKey(!FAKE_LIVE && !settings.activeConnProvider.key);
    // yarn dev:live's made-up Twitch is on the channel main names
    setTwitchLogin(
      settings.accounts.twitch.login || (FAKE_LIVE ? "tokio.demo" : ""),
    );
    setServer({
      enabled: settings.server.enabled,
      overlays: settings.overlays.length,
    });
  });

  useIpcListener(APP_EVENTS_RESPONSE.CONNECTED, (res) => {
    if (!res) return;
    setConnected(res.live);
    setStatus(res.platforms ?? {});
    setReconnecting(res.reconnecting ?? false);
    setWaiting(res.waiting ?? false);
    // A connect still in progress keeps its spinner, a look for the LIVE
    // leaves Disconnect to press
    setLoading(res.success && !res.live && !res.waiting);
    setLikes(res.stats.likes);
    setViews({
      current: res.stats.viewers,
      total: res.stats.views,
      platformViewers: res.stats.platformViewers,
    });
  });

  // What main holds, also when it refused the change
  useIpcListener(APP_EVENTS_RESPONSE.SET_PLATFORMS, (res) => {
    if (res) setPlatforms(res.platforms);
  });

  useIpcListener(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT, (res) => {
    if (res?.success) setTwitchLogin(res.login);
  });

  useIpcListener(APP_EVENTS_RESPONSE.VIEWS, (res) => {
    if (res?.data) {
      setViews({
        current: res.data.viewers,
        total: res.data.views,
        platformViewers: res.data.platformViewers,
      });
    }
  });

  useIpcListener(APP_EVENTS_RESPONSE.LIKES, (res) => {
    if (res?.likes) setLikes(res.likes);
  });

  // Also when the player window closes
  useIpcListener(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, (res) => {
    setMusicConnected(res?.success ?? false);
  });

  useIpcListener(APP_EVENTS_RESPONSE.LIVE_SESSION, (res) => {
    if (res) setSession(res.data);
  });

  useIpcListener(APP_EVENTS_RESPONSE.LIVE_GIFTERS, (res) => {
    if (res) setGifters(res);
  });

  useIpcListener(APP_EVENTS_RESPONSE.SONGS, (res) => {
    if (res) setSongs(res.data);
  });

  // The profile's platforms in the LIVE: All adds them up once there are two.
  // One removed mid-LIVE keeps its numbers in the session but has no tab.
  const live = connected
    ? livePlatforms(status, session).filter((p) => platforms.includes(p))
    : [];
  const tabs: HomeTab[] = live.length > 1 ? [...platforms, "all"] : platforms;
  // The one picked while it's there, else the first platform's
  const tab = picked !== null && tabs.includes(picked) ? picked : tabs[0];

  // The queue keeps its songs while the player is gone
  const song = musicConnected ? songs.find((s) => s.playing) : undefined;

  return (
    <>
      {serverSwitch.asking && (
        <Modal
          title={t("settings.server.confirmTitle")}
          description={t("settings.server.confirmDescription")}
          confirmText={t("settings.server.enable")}
          onClose={serverSwitch.cancel}
          onConfirm={serverSwitch.confirm}
        />
      )}

      {editingFeed && (
        <FeedModal
          feed={feed}
          platforms={platforms}
          onClose={() => setEditingFeed(false)}
          onSave={(saved) => {
            // Main answers with the feed's events, without the hidden ones
            window.api.emit(APP_EVENTS.SET_ACTIVITY_FEED, { feed: saved });
            setFeed(saved);
            setEditingFeed(false);
          }}
        />
      )}

      {/* Out of Layout's padding: the board scrolls on its own, the rail
          runs down the window's right edge */}
      <div className={styles.home}>
        <div className={styles.board}>
          <div className={styles.board_inner}>
            {paused && (
              <PausedSection
                onResume={() =>
                  window.api.emit(APP_EVENTS.CONTROL, {
                    action: "pause",
                    paused: false,
                  })
                }
              />
            )}

            <DashboardSection
              username={username}
              usernameRef={usernameField}
              connected={connected}
              reconnecting={reconnecting}
              waiting={waiting}
              loading={loading}
              needsKey={needsKey}
              startedAt={session.startedAt}
              platforms={platforms}
              status={status}
              twitchLogin={twitchLogin}
              tabs={tabs}
              tab={tab}
              onTab={setPicked}
              live={live}
              views={views}
              onPlatformsChange={(picked) => {
                setPlatforms(picked);
                window.api.emit(APP_EVENTS.SET_PLATFORMS, {
                  platforms: picked,
                });
              }}
              channels={channels}
              onUsernameChange={setUsername}
              onChannelChange={(platform, channel) =>
                setChannels((c) => ({ ...c, [platform]: channel }))
              }
              onConnect={(only) => {
                // A row's Connect shows its own spinner
                if (!only) setLoading(true);
                // Main saves these, so leaving Home doesn't
                if (saved.current) {
                  saved.current = {
                    ...saved.current,
                    channels,
                    ...((only ?? platforms).includes("tiktok") && { username }),
                  };
                }
                window.api.emit(APP_EVENTS.CONNECT, {
                  username,
                  channels,
                  ...(only && { platforms: only }),
                });
              }}
              onDisconnect={(platform) => {
                if (platform) {
                  window.api.emit(APP_EVENTS.DISCONNECT, { platform });
                  return;
                }
                setLoading(true);
                window.api.emit(APP_EVENTS.DISCONNECT);
              }}
            />

            {/* A platform's numbers while it's in the LIVE */}
            {(tab === "all" || live.includes(tab)) && (
              <LiveSection
                tab={tab}
                platforms={live}
                session={session}
                views={views}
                likes={likes}
                gifters={gifters}
              />
            )}

            <FeaturesSection
              features={features}
              profile={profile}
              musicConnected={musicConnected}
              server={server}
              onServerChange={serverSwitch.toggle}
              onChange={(feature, enabled) => {
                window.api.emit(APP_EVENTS.ACTIVE_FEATURES, {
                  [feature]: enabled,
                });
                updateFeatures((f) => {
                  f[feature] = enabled;
                });
              }}
            />
          </div>
        </div>

        <ActivitySection
          connected={connected}
          activity={session.activity}
          feedOff={
            !platforms.some((p) =>
              feedKinds([p]).some(({ kind }) => feed[p][kind]),
            )
          }
          showPlatform={platforms.length > 1}
          onFeedSettings={() => setEditingFeed(true)}
          song={song}
        />
      </div>
    </>
  );
}
