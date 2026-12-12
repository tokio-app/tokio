import { StudioElementOf } from "@/common/schemas";
import { samplePlatform } from "@/common/util";
import {
  Btn,
  Check,
  Field,
  PlayButton,
  Slider,
  TestState,
  testProps,
} from "@/components";
import { usePlatforms } from "@/context/platforms";
import { AlertTestRequest } from "@/hooks/useAlertTest";
import { SoundCut } from "@/pages/Alerts/SoundCut";
import { useT } from "@/ui/i18n";
import { messageTriggers } from "./helper";
import styles from "./studioeditor.module.css";

type Sound = StudioElementOf<"sound">;

type Props = {
  element: Sound;
  onChange: (element: Sound) => void;
  // Opens the sound picker
  onPick: () => void;
  // The preview loading or playing, and what plays or stops one
  testing: TestState;
  onTest: (req: AlertTestRequest) => void;
};

/**
 * A sound element's sound or message, picked as an alert's: a sound's cut,
 * whether it loops, and the volume. Play previews it here, whatever the
 * canvas's sound, as the alerts' Sound tab does.
 */
export function SoundFields({
  element,
  onChange,
  onPick,
  testing,
  onTest,
}: Props) {
  const t = useT();
  const platforms = usePlatforms();
  const { id, sound, tts, volume } = element;
  const label = t("studio.fields.volume", { volume: String(volume) });
  // A message filled with a sample of its first event, as an alert's test
  const [trigger] = messageTriggers(element);
  const test: AlertTestRequest | null = tts
    ? {
        id,
        tts,
        trigger: trigger.type,
        platform: samplePlatform(trigger, platforms),
        volume,
      }
    : sound && {
        id,
        file: sound.file,
        volume,
        start: sound.start,
        end: sound.end ?? undefined,
      };
  const play = (
    <PlayButton
      {...testProps(testing, id)}
      disabled={!test}
      onClick={() => test && onTest(test)}
    />
  );

  return (
    <>
      <Field label={t("studio.fields.sound")}>
        <div className={styles.sound_row}>
          <Btn className={styles.file} onClick={onPick}>
            <span className={styles.file_name}>
              {tts
                ? t("common.quotedMessage", { message: tts.message })
                : (sound?.name ?? t("studio.fields.pickSound"))}
            </span>
          </Btn>
          {/* A sound's goes with its cut */}
          {tts && play}
        </div>
      </Field>
      {/* A message wins, as in alerts: it isn't cut and doesn't loop */}
      {sound && !tts && (
        <>
          <SoundCut
            sound={sound}
            playing={testing?.id === id && !testing.loading}
            play={play}
            onChange={(cut) =>
              onChange({ ...element, sound: { ...sound, ...cut } })
            }
          />
          <Check
            label={t("studio.fields.loop")}
            checked={element.loop}
            onChange={(e) => onChange({ ...element, loop: e.target.checked })}
          />
        </>
      )}
      {(sound || tts) && (
        <Field label={label}>
          <Slider
            aria-label={label}
            min={0}
            max={100}
            value={volume}
            onChange={(value) => onChange({ ...element, volume: value })}
          />
        </Field>
      )}
    </>
  );
}
