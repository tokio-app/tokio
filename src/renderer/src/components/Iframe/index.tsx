import {
  PREVIEW_HOLD,
  PREVIEW_MUTE,
  PREVIEW_PLAY,
  PREVIEW_READY,
  PREVIEW_UNMUTE,
} from "@/common/util";
import { useResting } from "@/context/resting";
import { useT } from "@/ui/i18n";
import {
  Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Spinner } from "../Elements";
import styles from "./iframe.module.css";

interface IframeProps {
  source: string;
  name: string;
  ref?: Ref<HTMLIFrameElement>;
  // Without the app's background behind it, for an overlay drawn over
  // others in Overlay Studio: main skips it for ?transparent
  transparent?: boolean;
  // Stops the overlay where it is, once it has played a few seconds
  // (src/main/helper/previewHold.ts)
  still?: boolean;
  // Whether its own sound is heard. Left out, it always is
  // (src/main/helper/previewSound.ts)
  sound?: boolean;
  onLoad?: () => void;
}

export const Iframe = ({
  source,
  name,
  ref,
  transparent,
  still = false,
  sound,
  onLoad,
}: IframeProps) => {
  const t = useT();
  // Not in the page meanwhile: a frame hidden with CSS keeps its timers going
  const resting = useResting();
  const [loading, setLoading] = useState(true);
  if (resting && !loading) setLoading(true);
  const frame = useRef<HTMLIFrameElement>(null);
  // Each rest ends with a new frame
  useImperativeHandle(ref, () => frame.current!, [resting]);

  const tell = (message: string) =>
    frame.current?.contentWindow?.postMessage(message, "*");
  const onAsked = useEffectEvent(tell);
  // It opens muted, or its first sound would be out before it's told
  const mutes = sound !== undefined;
  useEffect(() => {
    if (mutes) onAsked(sound ? PREVIEW_UNMUTE : PREVIEW_MUTE);
  }, [mutes, sound]);
  useEffect(() => onAsked(still ? PREVIEW_HOLD : PREVIEW_PLAY), [still]);

  const loaded = () => {
    setLoading(false);
    // Each new page plays, muted if it may be, until it's told
    if (sound) tell(PREVIEW_UNMUTE);
    if (still) tell(PREVIEW_HOLD);
    onLoad?.();
  };

  // Main's script in the page posts this once the overlay's own scripts have
  // run. Its load also waits for pictures from other hosts, which can hang.
  const onReady = useEffectEvent(loaded);
  useEffect(() => {
    const ready = (e: MessageEvent) => {
      if (e.data === PREVIEW_READY && e.source === frame.current?.contentWindow)
        onReady();
    };
    window.addEventListener("message", ready);
    return () => window.removeEventListener("message", ready);
  }, []);

  const iframeSrc = useMemo(() => {
    const normalizedPath = source.replace(/\\/g, "/");

    const pathWithSlash = normalizedPath.startsWith("/")
      ? normalizedPath
      : `/${normalizedPath}`;

    // encodeURI leaves # and ? alone, which would cut the path short
    const encoded = encodeURI(pathWithSlash).replace(
      /[#?]/g,
      encodeURIComponent,
    );
    const asks = [transparent && "transparent", mutes && "muted"]
      .filter(Boolean)
      .join("&");
    return `local-resource://${encoded}${asks && `?${asks}`}`;
  }, [source, transparent, mutes]);

  return (
    <>
      {loading && (
        <div className={styles.loading_container}>
          <Spinner size={24} />
        </div>
      )}
      {!resting && (
        <iframe
          ref={frame}
          src={iframeSrc}
          title={t("components.iframe.title", { name })}
          name={`TOKIO_APP-${name}`}
          // Off-screen previews don't load or run until scrolled to.
          loading="lazy"
          // Previews ignore the pointer, Tab skips them too
          tabIndex={-1}
          onLoad={loaded}
          className={styles.iframe_component}
          style={{
            visibility: loading ? "hidden" : "visible",
          }}
          sandbox="allow-scripts allow-same-origin"
        />
      )}
    </>
  );
};
