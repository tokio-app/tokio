import type { MessageKey } from "../i18n";

// engine is the id of the TTS engine (provider) that speaks the voice. id is
// the engine's own id for it when its names can repeat or change (ElevenLabs),
// and the engine gets it instead of the name, which is only shown. The voice
// list gives every voice one, empty for the other engines, so a pick replaces
// the last voice's: profile saves deep-merge (updateFile). Read id || name.
export type VoiceData = {
  engine: string;
  name: string;
  lang: string;
  id?: string;
};

// What an engine clones a voice from: up to `samples` samples, best
// `minSeconds` to `maxSeconds` long in all, where a recording stops. An
// engine that takes one gets them joined into one WAV, cut at maxSeconds.
export type CloneLimits = {
  samples: number;
  minSeconds: number;
  maxSeconds: number;
};

// keyLabel is set when the engine takes a key, e.g. TikTok's session ID: the
// key of its name, translated where it's shown. cloning is set when it can
// clone a voice from samples.
export type VoiceEngine = {
  id: string;
  label: string;
  keyLabel?: MessageKey;
  cloning?: CloneLimits;
};

// An audio file or a recording to clone a voice from: its file name, which
// names its format, and its bytes
export type VoiceSample = { name: string; data: Uint8Array };

export interface Folders {
  appFolder: string;
  settingsFolder: string;
  logsFolder: string;
  overlaysFolder: string;
  profilesFolder: string;
  extraFolder: string;
  soundsFolder: string;
  mediaFolder: string;
  // Each game's own folder sits in games/
  minecraftFolder: string;
  fansFolder: string;
  historyFolder: string;
  // Each profile's past giveaway winners, under the profile's file name
  winnersFolder: string;
}

export interface Files {
  logs: {
    connector: string;
    tts: string;
    system: string;
    server: string;
    alerts: string;
    music: string;
    overlays: string;
    games: string;
    translation: string;
  };
  gifts: string;
  customGifts: string;
}
