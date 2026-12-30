import {
  Alert,
  AlertSound,
  AlertTts,
  Profile,
  SavedEmote,
} from "@/common/schemas";
import { translate } from "@/common/i18n";
import { CustomGift } from "@/common/types";
import { EmoteOption } from "@/components";

// A new TTS message starts with the TTS page's voice, speed and pitch.
export function ttsDefaultsOf(tts: Profile["tts"]): Omit<AlertTts, "message"> {
  return {
    voice: tts.voice,
    speed: tts.filters.speed,
    pitch: tts.filters.pitch,
  };
}

// TikTok doesn't name emotes, they're numbered in the order they appeared.
export function emoteOptions(
  emotes: SavedEmote[],
  language: string,
): EmoteOption[] {
  return emotes.map((emote, index) => ({
    value: emote.id,
    label: translate(language, "alerts.emote", { number: index + 1 }),
    img: emote.image,
  }));
}

// TikTok's gifts and the ones seen in LIVEs that it doesn't list, cheapest
// first. A gift TikTok lists later keeps TikTok's details.
export function giftOptions(
  gifts: CustomGift[],
  custom: CustomGift[],
): CustomGift[] {
  const listed = new Set(gifts.map((gift) => gift.value));
  return [...gifts, ...custom.filter((gift) => !listed.has(gift.value))].sort(
    (a, b) => a.coins - b.coins || a.label.localeCompare(b.label),
  );
}

/**
 * A sound picked for an alert, played whole. The alert's own sound again
 * keeps its cut.
 */
export function soundClip(
  sound: AlertSound,
  current: Alert["sound"],
): NonNullable<Alert["sound"]> {
  if (current?.file === sound.file) return { ...current, name: sound.name };
  return { ...sound, start: 0, end: null };
}

/**
 * Whether main's reply to a browse or download for `id` still applies: one
 * was asked for it, and no newer request was applied, so a late reply can't
 * replace a newer pick. Records it as applied.
 */
export function accepts(
  asked: Set<string>,
  applied: Map<string, number>,
  { id, request }: { id: string; request: number },
) {
  if (!asked.has(id) || request <= (applied.get(id) ?? 0)) return false;
  applied.set(id, request);
  return true;
}

/**
 * The sound's loudness in `bars` slices, each its loudest sample over every
 * channel, 1 for the loudest slice.
 */
export function waveform(
  buffer: Pick<AudioBuffer, "length" | "numberOfChannels" | "getChannelData">,
  bars: number,
): number[] {
  const peaks = new Array<number>(bars).fill(0);
  const size = buffer.length / bars;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let bar = 0; bar < bars; bar++) {
      const from = Math.floor(bar * size);
      const to = Math.max(from + 1, Math.floor((bar + 1) * size));
      for (let i = from; i < to && i < samples.length; i++) {
        peaks[bar] = Math.max(peaks[bar], Math.abs(samples[i]));
      }
    }
  }
  const loudest = Math.max(...peaks);
  return loudest > 0 ? peaks.map((peak) => peak / loudest) : peaks;
}

/** The groups the alerts are in, each once, in the list's order. */
export const alertGroups = (items: Alert[]) => [
  ...new Set(items.map((alert) => alert.group).filter(Boolean)),
];

/**
 * A group's name as typed, or as one of `groups` has it when it only differs
 * by case, so "gifts" joins "Gifts".
 */
export const groupNamed = (typed: string, groups: string[]) => {
  const name = typed.trim();
  return groups.find((g) => g.toLowerCase() === name.toLowerCase()) ?? name;
};
