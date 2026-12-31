import type {
  StudioAlign,
  StudioAnimation,
  StudioCameraQuality,
  StudioCrop,
  StudioEntrance,
  StudioExit,
  StudioIdle,
  StudioListSource,
  StudioMotion,
  StudioShape,
  StudioSource,
  StudioViewport,
  StudioWhen,
} from "../schemas/studio";

// What every resolved element has. Its box is in px of the canvas, and z goes
// back to front in its layer: 0 is the back.
type StudioElementViewBase = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  // Degrees clockwise, around its center
  rotation: number;
  // Mirrored left to right, and top to bottom, before it turns
  flip_x: boolean;
  flip_y: boolean;
  z: number;
  opacity: number;
  // Its drop shadow or glow, in px of the canvas, null without one; and its
  // blur, 0 for none
  shadow: { color: string; blur: number; x: number; y: number } | null;
  blur: number;
  when: StudioWhen;
  seconds: number;
  // The most events waiting their turn on stream, 0 for no limit
  queue_length: number;
  entrance: StudioEntrance;
  exit: StudioExit;
  animation: StudioAnimation;
  idle: StudioIdle;
};

// A picture's part it keeps, null for all of it, and its corners' rounding,
// a % of the shorter side of what shows
type StudioPictureView = { crop: StudioCrop | null; rounding: number };

// A color's fade into another, at an angle in CSS's degrees; null without one
export type StudioGradientView = { color: string; angle: number } | null;

// A list's row: the viewer's picture ("" for none: their initial shows) and
// name, a chat's message after the name, and on the right a gift's picture
// and the value (a gifter's coins, a gift's count), "" where it has none
export type StudioListRow = {
  picture: string;
  name: string;
  text: string;
  icon: string;
  value: string;
};

// A row before its value is written in a language (listRow): a gifter's
// coins or a gift's count, null for none
export type StudioListEntry = Omit<StudioListRow, "value"> & {
  value: number | null;
};

/**
 * One element as the stage draws it (studioView), everything resolved. A
 * `src: null` draws nothing on stream but keeps the element's place.
 */
export type StudioElementView = StudioElementViewBase &
  (
    | {
        kind: "text";
        // Filled: live numbers and the trigger's values
        text: string;
        font: string;
        size: number;
        color: string;
        align: StudioAlign;
        bold: boolean;
        halo: boolean;
        gradient: StudioGradientView;
        // Around its letters, null without one
        outline: { color: string; width: number } | null;
        // % of its size
        letter_spacing: number;
        line_height: number;
        italic: boolean;
        caps: boolean;
      }
    | ({
        kind: "media";
        src: string | null;
        video: boolean;
        // A video's part that plays, in seconds (a null end plays to its
        // end), whether it plays again from its start, and its volume, 0 to
        // 100
        start: number;
        end: number | null;
        loop: boolean;
        volume: number;
      } & StudioPictureView)
    // src is a library sound's, null for a message or no sound; its part,
    // loop and volume as a media element's video's. speech is a message's
    // speed and pitch, null for a library sound: its audio comes in a react.
    | {
        kind: "sound";
        src: string | null;
        start: number;
        end: number | null;
        loop: boolean;
        volume: number;
        speech: { speed: number; pitch: number } | null;
      }
    // src is the camera's stream, null when there's none to load (the
    // editor's, with the overlay server off)
    | ({ kind: "camera"; src: string | null } & StudioPictureView)
    | ({ kind: "gift"; src: string | null } & StudioPictureView)
    | ({ kind: "emote"; src: string | null } & StudioPictureView)
    // color null without a fill, and gradient with it; border null without
    // one; sides are a polygon's, points a star's and radius a rectangle's
    // or a bubble's
    | {
        kind: "shape";
        shape: StudioShape;
        sides: number;
        points: number;
        color: string | null;
        gradient: StudioGradientView;
        radius: number;
        border: { color: string; width: number } | null;
      }
    // src is "" without a picture, which shows the name's initial
    | ({ kind: "viewer"; src: string; name: string } & StudioPictureView)
    // fill is how far its number has come to its goal, 0 to 1; rounding a
    // % of its shorter side; gradient spans the whole track
    | {
        kind: "bar";
        fill: number;
        color: string;
        gradient: StudioGradientView;
        track: string;
        rounding: number;
        vertical: boolean;
      }
    // rows top to bottom, at most its rows: chat's newest last, the other
    // sources' newest or biggest first
    | {
        kind: "list";
        source: StudioListSource;
        rows: StudioListRow[];
        font: string;
        size: number;
        color: string;
        value_color: string;
        pictures: boolean;
        gap: number;
      }
    | ({
        kind: "overlay";
        source: StudioSource | null;
        // Where the stream frames it, null when it can't load (an installed
        // overlay that isn't served, no source)
        src: string | null;
        // A name for it, for the editor
        label: string;
        // The least room its page gets, which its box scales (embedZoom),
        // null for a page as big as its box
        viewport: StudioViewport | null;
      } & StudioPictureView)
  );

// A group's elements, or an element on its own, as the stage draws them,
// over the layers with a lower z
export type StudioLayerView = {
  id: string;
  z: number;
  // A group's, over its elements' own; 1 for an element on its own
  opacity: number;
  // How a group moves as a whole, around its elements; null for an element
  // on its own, which moves itself
  group: StudioMotion | null;
  elements: StudioElementView[];
};

// A studio overlay's canvas and the layers it shows, as its page draws them:
// one per group or standalone element
export type StudioView = {
  width: number;
  height: number;
  // Whether its page plays the overlay's sound (sound_view)
  sound: boolean;
  layers: StudioLayerView[];
};

// The live numbers a text can show, 0 while not LIVE
export type StudioNumbers = {
  likes: number;
  viewers: number;
  followers: number;
  shares: number;
  // TikTok's alone: each platform's currency is counted apart
  coins: number;
  kicks: number;
  bits: number;
  // The Super Chats' US dollars, null until the exchange rates load
  superchats: number | null;
  gifts: number;
  // Gifted subs: Twitch's, YouTube's gifted memberships and Kick's
  giftsubs: number;
  // Seconds since the LIVE started
  uptime: number;
};

// The studio page's messages, private to it like tokio:timer: they're not
// part of TokioPayload
export const STUDIO_MESSAGE = "tokio:studio";
export const STUDIO_REACT_MESSAGE = "tokio:studio:react";
// The LIVE ended: the page drops what waits its turn. It has no data.
export const STUDIO_CLEAR_MESSAGE = "tokio:studio:clear";
// From the page: whether it plays the message of a pop-up
export const STUDIO_TURN_MESSAGE = "tokio:studio:turn";
export type StudioTurnAnswer = {
  // The sound element's, and its turn's id
  element: string;
  turn: string;
  // "waits" until the pop-up is next in line, said again while it waits
  taken: boolean | "waits";
};

// tokio:studio: the overlay to draw, null when it was removed, and its
// second view (both_views), which a page with ?view= on its canvas draws
// instead, else null
export type StudioMessage = {
  view: StudioView | null;
  other: StudioView | null;
};

// An alert's image or video as its overlay page shows it (alert.html): the
// file's path on the overlay server, how long it shows, and a video's volume
// and cut
export type AlertMediaShow = {
  src: string;
  kind: "image" | "video";
  duration: number;
  volume: number;
  start: number;
  end: number | null;
};

// tokio:studio:react: an element's or a group's trigger fired. The text (a
// text's) and the picture and name (a viewer's) replace what it shows; a
// group's has none. speech is a sound element's spoken message, its audio
// file's bytes in base64. An embedded alert's has the seconds its alert's
// media shows, which it stays for, and on a Test that media, to show in it.
// like marks one a Like set off, which the stage drops when many wait.
// message is a sound element's, with nothing to play yet: main has a message
// to make for its turn, and each page answers whether it takes the turn.
export type StudioReact = {
  // An element's id or a group's: ids are unique across both
  element: string;
  text?: string;
  picture?: string;
  name?: string;
  speech?: string;
  seconds?: number;
  media?: AlertMediaShow;
  like?: boolean;
  message?: boolean;
  turn?: StudioTurn;
};

/**
 * What one event sets off in a group, or among the elements outside groups,
 * which comes in and leaves as one: the stage plays the next event's once
 * all of it has left.
 */
export type StudioTurn = {
  // The event's, apart for each group
  id: string;
  // What comes in for it, by id, with the seconds each waits first
  items: Record<string, number>;
  // The seconds this react waited, which main counted
  delay: number;
  // A Test's, which takes the place of the Test before it
  test?: boolean;
};

// A camera main wants the window to capture, while pages show it: its id
// and name as the window listed them ("" for the default camera), at the
// largest quality a page asks for. The id names its frames.
export type CameraCapture = {
  id: string;
  device: string;
  label: string;
  quality: StudioCameraQuality;
};

// Why the window couldn't capture a camera: the system's privacy settings
// refused it, it isn't connected (or was unplugged), another app holds it,
// or anything else
export const CAMERA_FAILURES = [
  "blocked",
  "missing",
  "busy",
  "failed",
] as const;
export type CameraFailure = (typeof CAMERA_FAILURES)[number];

// The colors the encoder says its frames have, as WebCodecs names them
// (VideoColorSpaceInit), null where it doesn't say
export type CameraColors = {
  primaries: string | null;
  transfer: string | null;
  matrix: string | null;
  fullRange: boolean | null;
};

// What a page needs to play a capture's H.264: the codec string, the
// frames' size, the encoder's decoder description (an
// AVCDecoderConfigurationRecord, the MP4 avcC box's contents) and its
// colors, which the H.264 itself doesn't carry
export type CameraConfig = {
  codec: string;
  width: number;
  height: number;
  description: Uint8Array;
  colors: CameraColors | null;
};

// One encoded chunk of a capture's video (WebCodecs' EncodedVideoChunk),
// from the window to main. A keyframe carries its config.
export type CameraChunk = {
  id: string;
  key: boolean;
  // Microseconds, as the encoder gave it
  timestamp: number;
  frame: Uint8Array;
  config?: CameraConfig;
};
