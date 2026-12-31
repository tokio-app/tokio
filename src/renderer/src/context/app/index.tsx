import Logo from "@/assets/logo.png";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { Tour } from "@/components/Tour";
import { Welcome } from "@/components/Welcome";
import { WhatsNew } from "@/components/WhatsNew";
import { queueAlert } from "@/helper/alerts";
import { forgetDecoded } from "@/helper/audio";
import { useAudio } from "@/hooks/useAudio";
import { flushSettings } from "@/hooks/useEditableSettings";
import { useIpcListener } from "@/hooks/useIpcListener";
import { useIpcRequest } from "@/hooks/useIpcRequest";
import styles from "@/router/Layout/layout.module.css";
import { useT } from "@/ui/i18n";
import { TitleBar } from "@/ui/TitleBar";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

// How far behind the LIVE alerts can run before the streamer hears of it
const LATE_SECONDS = 60;

// Starts the tour. Outside AppProvider, as pages are in their own tests, it
// does nothing.
const TourContext = createContext<() => void>(() => {});

/** Starts the tour, which About replays. */
export function useTour() {
  return useContext(TourContext);
}

/**
 * Renders the app once main has loaded, then asks main to show this window in
 * place of the splash window. Also plays the audio main sends for TTS and
 * alerts on any page.
 */
export function AppProvider({ children }: { children: React.ReactNode }) {
  // Null until main has loaded
  const [started, setStarted] = useState<boolean | null>(null);
  // The version the update replaced, while What's new is open
  const [updatedFrom, setUpdatedFrom] = useState<string>();
  const [touring, setTouring] = useState(false);
  const startTour = useCallback(() => setTouring(true), []);
  // The first-start dialog, which opens the tour as it closes
  const [welcome, setWelcome] = useState(false);
  const t = useT();

  const { getQueue, stopQueues } = useAudio();

  useIpcRequest(APP_EVENTS.LOAD_APP);

  useIpcListener(APP_EVENTS_RESPONSE.LOAD_APP, (res) => {
    setStarted(!!res?.success);
    // Only the first load's reply has them, so a later one leaves them open
    if (res?.updatedFrom !== undefined) setUpdatedFrom(res.updatedFrom);
    if (res?.welcome) setWelcome(true);
    else if (res?.newStore) setTouring(true);
  });

  useEffect(() => {
    if (started !== null) window.api.emit(APP_EVENTS.SHOW_WINDOW);
  }, [started]);

  useIpcListener(APP_EVENTS_RESPONSE.TTS_AUDIO, (res) => {
    if (!res) return;
    const queue = getQueue("tts_data");
    queue.setQueueOptions(res.queueOptions);
    queue.setFilters({ volume: res.filters.volume / 100 });
    // Main makes the next message once this one is done. onEnded doesn't run
    // when the queue is stopped, and main forgets the message then.
    const done = () => window.api.emit(APP_EVENTS.TTS_PLAYED, { id: res.id });
    // Per message, so a change of speed or pitch spares the queued ones
    queue
      .enqueue(res.data, {
        speed: res.filters.speed,
        pitch: res.filters.pitch,
        onEnded: done,
      })
      .then((queued) => {
        if (!queued) done();
      });
  });

  useIpcListener(APP_EVENTS_RESPONSE.TTS_CLEAR, () => stopQueues("tts_data"));

  useIpcListener(APP_EVENTS_RESPONSE.ALERT_AUDIO, (res) => {
    if (!res) return;
    const queue = getQueue(res.channel);
    // An AI's, which plays here and not through useAlertTest
    const test = res.channel === "alert-test";
    queue.setQueueOptions({ maxQueueLength: res.maxQueueLength, gapTime: 0.2 });
    // How long after its event it plays: what waits before it, and what its
    // message took to make
    const waited = res.at === undefined ? 0 : (Date.now() - res.at) / 1000;
    const seconds = Math.round(waited + queue.behind());
    const id = queue.busiest() ?? res.id;
    // The copies share one decode by cacheKey: the first one starts it at once
    const copies = Array.from({ length: res.repeat ?? 1 }, () =>
      queueAlert(
        queue,
        { ...res, test },
        {
          gain: res.volume / 100,
          key: res.id,
          cacheKey: res.key,
          start: res.start,
          end: res.end,
          ...res.filters,
        },
      ),
    );
    // Longer alerts than the LIVE leaves room for: they'd come later and later
    void Promise.all(copies).then(([queued]) => {
      if (!queued || test || seconds < LATE_SECONDS) return;
      const problem = "late";
      window.api.emit(APP_EVENTS.ALERT_PROBLEM, { problem, id, seconds });
    });
    // Messages are mostly said once, so they aren't kept decoded
    const { key } = res;
    if (key?.startsWith("tts:")) {
      void Promise.allSettled(copies).then(() => forgetDecoded(key));
    }
  });

  useIpcListener(APP_EVENTS_RESPONSE.ALERT_CLEAR, (res) => {
    if (res) getQueue(`alerts:${res.id}`).dropWaiting();
    else stopQueues("alerts");
  });

  // Before an MCP write. IPC keeps the order, so the saves reach main before
  // the answer.
  useIpcListener(APP_EVENTS_RESPONSE.FLUSH_SETTINGS, (res) => {
    if (!res) return;
    flushSettings();
    window.api.emit(APP_EVENTS.SETTINGS_FLUSHED, { id: res.id });
  });

  if (started === null) return null;
  // The pages can't load the profile, and would save its defaults over it
  if (!started) {
    return (
      <div className={styles.container}>
        <TitleBar target="main" logo={Logo} />
        <main className={styles.content}>
          <p>{t("app.startFailed")}</p>
        </main>
      </div>
    );
  }
  return (
    <TourContext.Provider value={startTour}>
      {children}
      {updatedFrom !== undefined && (
        <WhatsNew
          from={updatedFrom}
          onClose={() => setUpdatedFrom(undefined)}
        />
      )}
      {welcome && (
        <Welcome
          onClose={() => {
            setWelcome(false);
            setTouring(true);
          }}
        />
      )}
      {touring && <Tour onClose={() => setTouring(false)} />}
    </TourContext.Provider>
  );
}
