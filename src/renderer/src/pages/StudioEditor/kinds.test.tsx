// Overlay Studio's editor: cameras, videos, sounds, shapes, lists, web
// pages and goal bars
import {
  STUDIO_TEXT_MAX_LENGTH,
  StudioElement,
  StudioElementOf,
  TriggerSchema,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  StudioReact,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  alertSound,
  profileReply,
  settingsReply,
  studioOverlay,
  voice,
} from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { inList } from "@test/queries";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ID,
  elementOf,
  group,
  text,
  holding,
  scene,
  studio,
  open,
  lastSave,
  saved,
  savedElement,
  page,
  row,
  rowOf,
  drawn,
  field,
  undo,
} from "@test/studio";

// Every react the stages play, which still play them
const reacts = vi.hoisted(() => [] as StudioReact[]);
vi.mock("@/common/studio/stage", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/common/studio/stage")>();
  return {
    ...real,
    createStage: (...args: Parameters<typeof real.createStage>) => {
      const stage = real.createStage(...args);
      return {
        ...stage,
        react: (r: StudioReact) => {
          reacts.push(r);
          stage.react(r);
        },
      };
    },
  };
});

describe("StudioEditor", () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("camera elements", () => {
    const device = (deviceId: string, label: string): MediaDeviceInfo => ({
      kind: "videoinput",
      deviceId,
      label,
      groupId: "",
      toJSON: () => ({}),
    });
    const listed = (...devices: MediaDeviceInfo[]) =>
      vi
        .spyOn(navigator.mediaDevices, "enumerateDevices")
        .mockResolvedValue(devices);
    const cameraField = () => page().getByRole("group", { name: "Camera" });

    it("picks one of this computer's cameras, or the default one", async () => {
      listed(device("cam-a", "Front"), device("cam-b", "Desk"));
      const element = elementOf("camera");
      const { user } = await open(scene(element));
      await user.click(row(/^Camera/));

      // The default camera, by the kind's name
      await user.click(within(cameraField()).getByText("Default camera"));
      expect(inList(cameraField(), "Front")).not.toBeNull();
      await user.click(inList(cameraField(), "Desk")!);
      await waitFor(() =>
        expect(savedElement()).toMatchObject({
          camera: { id: "cam-b", label: "Desk" },
        }),
      );
      expect(row(/^Desk/)).toBeVisible();
      // Main's echo, so the next pick is a change to save
      await studio(lastSave()!);

      await user.click(within(cameraField()).getByText("Desk"));
      await user.click(inList(cameraField(), "Default camera")!);
      await waitFor(() =>
        expect(savedElement()).toMatchObject({ camera: null }),
      );
    });

    it("lists a camera plugged in while it's open", async () => {
      const enumerate = listed();
      const { user } = await open(scene(elementOf("camera")));
      await user.click(row(/^Camera/));

      enumerate.mockResolvedValue([device("cam-a", "Front")]);
      await act(async () => {
        navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
      });
      await user.click(within(cameraField()).getByText("Default camera"));

      expect(inList(cameraField(), "Front")).not.toBeNull();
    });

    it("shows a saved camera by its name, or as not connected", async () => {
      listed(device("cam-b", "Desk"));
      // Saved where the ids differ, as in a dev build
      const desk = elementOf("camera", {
        label: "Desk cam",
        camera: { id: "old-id", label: "Desk" },
      });
      const gone = elementOf("camera", {
        label: "Gone cam",
        camera: { id: "gone", label: "Old cam" },
      });
      const { user } = await open(scene(desk, gone));

      await user.click(row(/^Desk cam/));
      expect(await within(cameraField()).findByText("Desk")).toBeVisible();

      await user.click(row(/^Gone cam/));
      expect(
        within(cameraField()).getByText("Old cam (not connected)"),
      ).toBeVisible();
    });

    it("saves its quality", async () => {
      const element = elementOf("camera");
      const { user } = await open(scene(element));
      await user.click(row(/^Camera/));

      const quality = page().getByRole("group", { name: "Quality" });
      await user.click(within(quality).getByText("720p"));
      await user.click(inList(quality, "1080p")!);

      await waitFor(() =>
        expect(savedElement()).toMatchObject({ quality: "1080p" }),
      );
    });

    it("shows the camera straight from this window, with no stream", async () => {
      listed(device("cam-b", "Desk"));
      const stream = { getTracks: () => [], getVideoTracks: () => [] };
      const opened = vi
        .spyOn(navigator.mediaDevices, "getUserMedia")
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        .mockResolvedValue(stream as unknown as MediaStream);
      const element = elementOf("camera", {
        camera: { id: "cam-b", label: "Desk" },
      });
      await open(scene(element));
      const video = () => drawn(element.id).querySelector("video")!;

      // Its src names the camera and its quality, with no key or server
      expect(video().dataset.src).toBe(
        "/studio/camera/?device=cam-b&label=Desk&quality=720p",
      );
      await waitFor(() => expect(video().srcObject).toBe(stream));
      expect(opened).toHaveBeenCalledWith({
        audio: false,
        video: expect.objectContaining({
          deviceId: { exact: "cam-b" },
          width: { ideal: 1280 },
        }),
      });
    });

    it("shows the camera with the overlay server off", async () => {
      const stream = { getTracks: () => [], getVideoTracks: () => [] };
      vi.spyOn(navigator.mediaDevices, "getUserMedia")
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        .mockResolvedValue(stream as unknown as MediaStream);
      const element = elementOf("camera");
      const { user } = await open(scene(element));
      await user.click(row(/^Camera/));

      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((store) => {
          store.settings.server.enabled = false;
        }),
      );

      await waitFor(() =>
        expect(drawn(element.id).querySelector("video")?.srcObject).toBe(
          stream,
        ),
      );
      expect(
        within(cameraField()).queryByText(/overlay server/),
      ).not.toBeInTheDocument();
    });

    it("shows a webcam in its row, not a live picture", async () => {
      await open(scene(elementOf("camera")));

      const thumb = rowOf(/^Camera/).getByText(
        (_, el) => !!el?.matches("[class*=thumb]"),
      );
      expect(thumb.querySelector("svg")).not.toBeNull();
      expect(thumb.querySelector("img")).toBeNull();
    });
  });

  describe("videos", () => {
    const clip = (patch: Partial<StudioElementOf<"media">> = {}) =>
      elementOf("media", {
        label: "Clip",
        file: "clip.webm",
        name: "clip.webm",
        ...patch,
      });
    // The settings' hidden player, which reads the video's length
    const reader = () =>
      page()
        .getByRole("heading", { name: "Image or video" })
        // The title's row, then the settings
        .parentElement!.nextElementSibling!.querySelector("video");
    const measure = (seconds: number) => {
      const video = reader()!;
      Object.defineProperty(video, "duration", {
        value: seconds,
        configurable: true,
      });
      fireEvent.loadedMetadata(video);
    };
    const cut = () => within(page().getByRole("group", { name: "Cut" }));
    const sound = () => page().getByRole("button", { name: "Canvas sound" });

    it("cuts a video with the alerts' track once its length is read, the canvas showing each frame", async () => {
      const shown = clip();
      const { user } = await open(holding(shown));
      await user.click(row(/^Clip/));
      const player = () => drawn(shown.id).querySelector("video")!;
      expect(page().queryByRole("group", { name: "Cut" })).toBeNull();

      measure(10);
      await user.clear(cut().getByRole("spinbutton", { name: "Start" }));
      await user.type(cut().getByRole("spinbutton", { name: "Start" }), "2");
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ start: 2, end: null }),
      );
      expect(player().currentTime).toBe(2);

      await studio(lastSave()!);
      await user.clear(cut().getByRole("spinbutton", { name: "End" }));
      await user.type(cut().getByRole("spinbutton", { name: "End" }), "5");
      // Held on the end's frame, then the cut plays again from its start
      expect(player().currentTime).toBe(5);
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ start: 2, end: 5 }),
      );
      await waitFor(() => expect(player().currentTime).toBe(2), {
        timeout: 2000,
      });

      // The whole video again: main holds the cut first, or the autosave
      // would see nothing new to send
      await studio(lastSave()!);
      await user.click(cut().getByRole("button", { name: "Reset the cut" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ start: 0, end: null }),
      );
      expect(
        cut().getByRole("button", { name: "Reset the cut" }),
      ).toBeDisabled();
    });

    it("sets a video's volume and loop, and one without loop stays until it ends", async () => {
      const shown = clip({ when: "event", start: 1 });
      const { user } = await open(holding(shown));
      await user.click(row(/^Clip/));
      const seconds = () => field("Seconds on screen");
      const again = () => page().queryByRole("button", { name: "Play again" });
      expect(seconds().getByRole("spinbutton")).toBeVisible();
      // It plays again on its own while it loops
      expect(again()).toBeNull();

      fireEvent.change(page().getByRole("slider", { name: "Volume (100%)" }), {
        target: { value: "40" },
      });
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ volume: 40 }),
      );

      await studio(lastSave()!);
      await user.click(page().getByRole("checkbox", { name: "Loop" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ loop: false }),
      );
      expect(seconds().queryByRole("spinbutton")).toBeNull();
      expect(seconds().getByText("Until the video ends")).toBeVisible();

      // Stopped at its end on the canvas, Play again starts its cut over
      const player = drawn(shown.id).querySelector("video")!;
      player.currentTime = 4;
      await user.click(again()!);
      expect(player.currentTime).toBe(1);
    });

    it("starts another file uncut, with its volume and loop", async () => {
      const shown = clip({ start: 2, end: 5, volume: 40, loop: false });
      const { user } = await open(holding(shown));
      await user.click(row(/^Clip/));
      await user.click(page().getByRole("button", { name: "clip.webm" }));
      await user.click(screen.getByRole("button", { name: "Browse file..." }));
      const [{ request }] = sent(APP_EVENTS.IMPORT_MEDIA);

      await send(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
        success: true,
        id: shown.id,
        request,
        media: { name: "Party", file: "party.webm" },
      });

      expect((await saved()).items[0]).toMatchObject({
        file: "party.webm",
        start: 0,
        end: null,
        volume: 40,
        loop: false,
      });
    });

    it("gives an image none of a video's fields", async () => {
      const { user } = await open(
        holding(clip({ file: "pic.png", name: "pic.png" })),
      );
      await user.click(row(/^Clip/));

      expect(page().queryByRole("checkbox", { name: "Loop" })).toBeNull();
      expect(page().queryByRole("slider", { name: /^Volume/ })).toBeNull();
      expect(reader()).toBeNull();
    });

    it("plays the canvas's videos with their sound only while Canvas sound is on", async () => {
      const shown = clip();
      const { user } = await open(holding(shown, text()));
      const player = () => drawn(shown.id).querySelector("video")!;
      expect(sound()).toHaveAttribute("aria-pressed", "false");
      expect(player().muted).toBe(true);

      await user.click(sound());
      expect(sound()).toHaveAttribute("aria-pressed", "true");
      expect(player().muted).toBe(false);

      await user.click(sound());
      expect(player().muted).toBe(true);
    });

    it("has no Canvas sound without a video on the canvas", async () => {
      await open(holding(text(), clip({ file: "pic.png", name: "pic.png" })));

      expect(sound()).toBeDisabled();
    });
  });

  describe("sounds", () => {
    const boom = { ...alertSound("Boom"), start: 0, end: null };
    const tts = (message: string) => ({
      voice: voice("Aria"),
      message,
      speed: 1.5,
      pitch: 0.8,
    });
    const beep = (patch: Partial<StudioElementOf<"sound">> = {}) =>
      elementOf("sound", { label: "Beep", ...patch });
    const library = () =>
      send(APP_EVENTS_RESPONSE.GET_SOUNDS, {
        success: true,
        data: [alertSound("Boom"), alertSound("Bell")],
      });
    const dialog = () => within(screen.getByRole("dialog"));
    const testButton = () =>
      page().getByRole("button", {
        name: "Test the elements and groups that react to events",
      });

    it("plays on an event, with no entrance, exit, effects or box", async () => {
      const shown = beep();
      const { user } = await open(holding(shown));
      await user.click(row(/^Beep/));

      expect(
        page().getByRole("radio", { name: "Plays on an event" }),
      ).toBeChecked();
      expect(page().getByRole("radio", { name: "Always plays" })).toBeVisible();
      expect(field("When").getAllByRole("radio")).toHaveLength(2);
      expect(page().queryByRole("group", { name: "Entrance" })).toBeNull();
      expect(page().queryByRole("group", { name: "Shadow" })).toBeNull();
      expect(page().queryByRole("group", { name: "Flip" })).toBeNull();
      // Its sounds play on their own rules, never queued
      expect(
        page().queryByRole("group", { name: /^Max queue length/ }),
      ).toBeNull();
      expect(
        field("Seconds playing").getByText("Until the sound ends"),
      ).toBeVisible();
      expect(
        page().getByRole("button", { name: "Pick a sound" }),
      ).toBeVisible();
      // The canvas draws its placeholder, which moves like any element
      expect(drawn(shown.id)).toHaveClass("studio-sound");
      expect(rowOf(/^Beep/).getByText("Plays on Follow")).toBeVisible();
    });

    it("picks a library sound as an alert does, then loops it for its seconds at its volume", async () => {
      const shown = beep({ sound: { ...boom, start: 1, end: 2 } });
      const { user } = await open(holding(shown));
      await user.click(row(/^Beep/));

      // Its own file again keeps its cut
      await user.click(page().getByRole("button", { name: "Boom" }));
      await library();
      await user.click(dialog().getByRole("button", { name: "Boom" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(lastSave()).toBeUndefined();

      // Another plays whole
      await user.click(page().getByRole("button", { name: "Boom" }));
      await library();
      await user.click(dialog().getByRole("button", { name: "Bell" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({
          sound: { name: "Bell", file: "bell.mp3", start: 0, end: null },
        }),
      );
      await studio(lastSave()!);

      await user.click(page().getByRole("checkbox", { name: "Loop" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ loop: true }),
      );
      expect(field("Seconds playing").getByRole("spinbutton")).toBeVisible();
      await studio(lastSave()!);
      fireEvent.change(page().getByRole("slider", { name: "Volume (100%)" }), {
        target: { value: "40" },
      });
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ volume: 40 }),
      );
    });

    it("takes a downloaded or browsed sound only while it waits for one", async () => {
      const shown = beep();
      const { user } = await open(holding(shown));
      await user.click(row(/^Beep/));
      await user.click(page().getByRole("button", { name: "Pick a sound" }));
      await library();
      await user.click(screen.getByRole("button", { name: "Browse file..." }));
      const [{ request }] = sent(APP_EVENTS.IMPORT_SOUND);

      await send(APP_EVENTS_RESPONSE.SET_ALERT_SOUND, {
        success: true,
        id: "other",
        request,
        sound: alertSound("Bell"),
      });
      await send(APP_EVENTS_RESPONSE.SET_ALERT_SOUND, {
        success: true,
        id: shown.id,
        request,
        sound: alertSound("Horn"),
      });

      expect((await saved()).items[0]).toMatchObject({
        sound: { name: "Horn", file: "horn.mp3", start: 0, end: null },
      });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("speaks a message only on its own event, never a goal", async () => {
      const shown = beep({ when: "always", sound: boom });
      const { user } = await open(holding(shown));
      await user.click(row(/^Beep/));
      await user.click(page().getByRole("button", { name: "Boom" }));
      await library();
      await user.click(screen.getByRole("tab", { name: "Text-to-speech" }));
      // Past Studio's cap, main would refuse every save of the overlay
      expect(
        screen.getByPlaceholderText("Type what to say..."),
      ).toHaveAttribute("maxLength", String(STUDIO_TEXT_MAX_LENGTH));
      await user.type(
        screen.getByPlaceholderText("Type what to say..."),
        "Thanks",
      );
      await user.click(
        screen.getByRole("button", { name: "Use text-to-speech" }),
      );

      expect((await saved()).items[0]).toMatchObject({
        when: "event",
        sound: null,
        tts: { message: "Thanks" },
      });
      expect(page().getByRole("button", { name: "“Thanks”" })).toBeVisible();
      expect(page().queryByRole("radio", { name: "Always plays" })).toBeNull();
      expect(page().queryByRole("checkbox", { name: "Loop" })).toBeNull();
      const trigger = page().getByRole("group", { name: "Trigger" });
      await user.click(within(trigger).getByText("Follow"));
      expect(inList(trigger, "Gift")).not.toBeNull();
      expect(inList(trigger, "Goal reached")).toBeNull();
    });

    it("previews its sound's cut or its message here, whatever the canvas's sound", async () => {
      const cut = beep({ sound: { ...boom, start: 1, end: 2 }, volume: 40 });
      const says = beep({ label: "Hello", tts: tts("Hi {username}") });
      const { user } = await open(holding(cut, says));
      const play = () => page().getByRole("button", { name: "Play" });

      await user.click(row(/^Beep/));
      await user.click(play());
      expect(sent(APP_EVENTS.TEST_ALERT).at(-1)).toMatchObject({
        id: cut.id,
        file: "boom.mp3",
        start: 1,
        end: 2,
        volume: 40,
      });

      await user.click(row(/^Hello/));
      await user.click(play());
      expect(sent(APP_EVENTS.TEST_ALERT).at(-1)).toMatchObject({
        id: says.id,
        tts: tts("Hi {username}"),
        trigger: TOKIO_EVENTS.FOLLOW,
        platform: "tiktok",
        volume: 100,
      });
    });

    it("has Canvas sound with a sound to play", async () => {
      const sound = () => page().getByRole("button", { name: "Canvas sound" });
      await open(holding(beep()));
      expect(sound()).toBeDisabled();

      await studio(holding(beep({ sound: boom })));
      expect(sound()).toBeEnabled();
    });

    it("tests a sound, and a message once main spoke it and its delay passed", async () => {
      const says = beep({ label: "Hi", delay: 1, tts: tts("Hi {username}") });
      const plays = beep({ sound: boom });
      const always = beep({ label: "Music", when: "always", sound: boom });
      await open(holding(says, plays, always));
      reacts.length = 0;

      vi.useFakeTimers();
      try {
        fireEvent.click(testButton());
        expect(reacts).toEqual([{ element: plays.id }]);
        const [asked] = sent(APP_EVENTS.TEST_ALERT);
        expect(asked).toMatchObject({
          id: `studio-test:${says.id}`,
          tts: tts("Hi {username}"),
          trigger: TOKIO_EVENTS.FOLLOW,
          platform: "tiktok",
          // Main sends it on stream too, and doesn't make it again
          studio: { overlay: ID, element: says.id },
        });
        expect(sent(APP_EVENTS.TEST_STUDIO_OVERLAY)).toEqual([
          { id: ID, spoken: [says.id] },
        ]);

        // A reply for the field's preview, then the message's
        const spoken = {
          success: true,
          request: asked.request,
          data: new Uint8Array([104, 105]),
          volume: 100,
        };
        await send(APP_EVENTS_RESPONSE.TEST_ALERT, { ...spoken, id: says.id });
        await send(APP_EVENTS_RESPONSE.TEST_ALERT, { ...spoken, id: asked.id });
        expect(reacts).toHaveLength(1);
        await act(async () => vi.advanceTimersByTime(1000));
        expect(reacts.at(-1)).toEqual({ element: says.id, speech: "aGk=" });

        // Another Test: the last one's reply plays nothing
        fireEvent.click(testButton());
        await send(APP_EVENTS_RESPONSE.TEST_ALERT, { ...spoken, id: asked.id });
        await act(async () => vi.advanceTimersByTime(1000));
        expect(reacts.filter((r) => r.speech)).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("leaves a sound this view hides, or its group, to main on Test", async () => {
      const hidden = beep({ label: "Hi", hidden: true, tts: tts("Hi") });
      const grouped = beep({ label: "Yo", tts: tts("Yo") });
      const quiet = beep({ label: "Boom", hidden: true, sound: boom });
      const shown = beep({ label: "Bye", tts: tts("Bye") });
      await open(
        holding(
          hidden,
          quiet,
          group("Hidden", [grouped], { hidden: true }),
          shown,
        ),
      );
      reacts.length = 0;

      fireEvent.click(testButton());

      expect(reacts).toEqual([]);
      expect(sent(APP_EVENTS.TEST_ALERT).map((t) => t.id)).toEqual([
        `studio-test:${shown.id}`,
      ]);
      expect(sent(APP_EVENTS.TEST_STUDIO_OVERLAY)).toEqual([
        { id: ID, spoken: [shown.id] },
      ]);
    });

    it("tests one sound on its own whatever its When, a message through main", async () => {
      const says = beep({ label: "Hello", tts: tts("Hi {username}") });
      const always = beep({ label: "Music", when: "always", sound: boom });
      const { user } = await open(holding(says, always, beep()));
      const panelTest = () => page().getByRole("button", { name: "Test" });

      // Nothing to play yet
      await user.click(row(/^Beep/));
      expect(panelTest()).toBeDisabled();

      await user.click(row(/^Music/));
      reacts.length = 0;
      await user.click(panelTest());
      expect(reacts).toEqual([{ element: always.id }]);
      expect(sent(APP_EVENTS.TEST_STUDIO_OVERLAY).at(-1)).toMatchObject({
        item: always.id,
      });

      await user.click(row(/^Hello/));
      await user.click(panelTest());
      expect(sent(APP_EVENTS.TEST_ALERT).at(-1)).toMatchObject({
        id: `studio-test:${says.id}`,
        tts: tts("Hi {username}"),
      });
      expect(reacts).toHaveLength(1);
    });
  });

  describe("shapes", () => {
    const tiles = () => field("Shape");
    const picked = () => tiles().getByRole("radio", { checked: true });

    it("picks a shape from its tiles, each with the number it takes", async () => {
      const { user } = await open(holding(elementOf("shape")));
      await user.click(row(/^Rectangle/));
      expect(picked()).toHaveAccessibleName("Rectangle");
      expect(field("Corner radius").getByRole("spinbutton")).toBeVisible();

      await user.click(tiles().getByRole("radio", { name: "Star" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ shape: "star" }),
      );
      expect(page().queryByRole("group", { name: "Corner radius" })).toBeNull();

      await studio(lastSave()!);
      await user.clear(field("Points").getByRole("spinbutton"));
      await user.type(field("Points").getByRole("spinbutton"), "7");
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({
          shape: "star",
          points: 7,
        }),
      );

      await studio(lastSave()!);
      await user.click(tiles().getByRole("radio", { name: "Speech bubble" }));
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ shape: "bubble" }),
      );
      expect(field("Corner radius").getByRole("spinbutton")).toBeVisible();
      expect(page().queryByRole("group", { name: "Points" })).toBeNull();
    });

    it("draws a wide speech bubble's thumbnail tall enough to read", async () => {
      await open(
        holding(
          elementOf("shape", {
            shape: "bubble",
            width: 900,
            height: 100,
            border: true,
            border_width: 6,
          }),
        ),
      );
      const svg = row(/^Speech bubble/).querySelector("svg")!;

      expect(svg).toHaveAttribute("width", "18");
      expect(svg).toHaveAttribute("height", "10");
    });

    it("moves through the shapes with the arrow keys, and names and draws one in the list", async () => {
      const { user } = await open(holding(elementOf("shape")));
      await user.click(row(/^Rectangle/));
      await user.click(tiles().getByRole("radio", { name: "Star" }));

      await user.keyboard("{ArrowLeft}");
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ shape: "polygon" }),
      );
      expect(picked()).toHaveAccessibleName("Polygon");
      expect(field("Sides").getByRole("spinbutton")).toHaveValue(3);
      // Named by its shape, and drawn in miniature
      expect(row(/^Polygon/).querySelector("svg path")).toHaveAttribute(
        "d",
        expect.stringMatching(/^M[\d.]+ 0L/),
      );
    });
  });
  describe("lists", () => {
    it("shows this LIVE's top gifters with their coins, named by what it lists", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));

      await user.click(row(/^Top gifters this LIVE/));
      const rows = drawn(list.id).querySelectorAll(".studio-row");
      // Five sample rows by default, biggest first
      expect(rows).toHaveLength(5);
      expect(rows[0].querySelector(".studio-number")!.textContent).toBe(
        "12.4K",
      );
      expect(page().getByRole("group", { name: "Number color" })).toBeVisible();
    });

    it("picks whose top gifters it shows once the profile uses another platform", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));
      await user.click(row(/^Top gifters/));
      // TikTok's alone: nothing to pick
      expect(page().queryByRole("group", { name: "Platform" })).toBeNull();

      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.platforms = ["tiktok", "youtube"];
        }),
      );
      await user.click(field("Platform").getByText("TikTok"));
      const platform = page().getByRole("group", { name: "Platform" });
      // The profile's platforms, each ranking in its own currency
      expect(inList(platform, "TikTok")).toBeTruthy();
      expect(inList(platform, "Twitch")).toBeNull();
      expect(inList(platform, "Kick")).toBeNull();
      await user.click(inList(platform, "YouTube")!);

      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ platform: "youtube" }),
      );
      // YouTube's in US dollars
      expect(drawn(list.id).querySelector(".studio-number")!.textContent).toBe(
        "$124.00",
      );

      // A profile without YouTube keeps it shown, to change
      await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
      await user.click(field("Platform").getByText("YouTube"));
      const kept = page().getByRole("group", { name: "Platform" });
      expect(inList(kept, "TikTok")).toBeTruthy();
      expect(inList(kept, "Kick")).toBeNull();
    });

    it("tops Twitch's Bits and its gifted subs as two sources", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));
      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.platforms = ["twitch"];
        }),
      );
      await user.click(row(/^Top gifters/));

      // The saved TikTok top stays to change, named by its money
      await user.click(field("Shows").getByText("Top gifters this LIVE"));
      const shows = page().getByRole("group", { name: "Shows" });
      expect(inList(shows, "New followers")).toBeTruthy();
      expect(inList(shows, "Latest gifts")).toBeNull();
      await user.click(inList(shows, "Top gifted subs this LIVE")!);

      // TikTok gifts no subs: the list moves to Twitch's
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({
          source: "giftsubs",
          platform: "twitch",
        }),
      );
      expect(row(/^Top gifted subs this LIVE/)).toBeVisible();

      // Twitch's money top is its Bits
      await user.click(field("Shows").getByText("Top gifted subs this LIVE"));
      await user.click(
        inList(
          page().getByRole("group", { name: "Shows" }),
          "Top Bits this LIVE",
        )!,
      );
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({
          source: "gifters",
          platform: "twitch",
        }),
      );
      expect(row(/^Top Bits this LIVE/)).toBeVisible();
    });

    it("moves gifted subs to the profile's first platform that gifts them", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));
      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.platforms = ["tiktok", "kick", "twitch"];
        }),
      );
      await user.click(row(/^Top gifters/));

      await user.click(field("Shows").getByText("Top gifters this LIVE"));
      await user.click(
        inList(
          page().getByRole("group", { name: "Shows" }),
          "Top gifted subs this LIVE",
        )!,
      );

      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({
          source: "giftsubs",
          platform: "kick",
        }),
      );
    });

    it("lists another source, with its own rows and fields", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));
      await user.click(row(/^Top gifters/));

      const shows = field("Shows").getByText("Top gifters this LIVE");
      await user.click(shows);
      await user.click(
        inList(page().getByRole("group", { name: "Shows" }), "Chat")!,
      );

      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ source: "chat" }),
      );
      expect(row(/^Chat/)).toBeVisible();
      // Chat has no numbers to color
      expect(page().queryByRole("group", { name: "Number color" })).toBeNull();
      const messages = drawn(list.id).querySelectorAll(".studio-message");
      expect(messages[0].textContent).not.toBe("");
    });

    it("saves its rows, gap, size and pictures", async () => {
      const list = elementOf("list");
      const { user } = await open(holding(list));
      await user.click(row(/^Top gifters/));

      await user.clear(field("Rows").getByRole("spinbutton"));
      await user.type(field("Rows").getByRole("spinbutton"), "3");
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ rows: 3 }),
      );
      await studio(lastSave()!);
      expect(drawn(list.id).querySelectorAll(".studio-row")).toHaveLength(3);

      await user.clear(field("Space between rows").getByRole("spinbutton"));
      await user.type(field("Space between rows").getByRole("spinbutton"), "4");
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ rows: 3, gap: 4 }),
      );
      await studio(lastSave()!);

      await user.click(
        page().getByRole("checkbox", { name: "Viewers' pictures" }),
      );
      await waitFor(() =>
        expect(lastSave()?.items[0]).toMatchObject({ pictures: false }),
      );
    });
  });

  describe("web pages", () => {
    const urlField = () => field("Page URL").getByRole("textbox");
    const sound = () => page().getByRole("button", { name: "Canvas sound" });
    const checks = () => sent(APP_EVENTS.CHECK_WEB_PAGE);

    it("saves a typed URL once it's a web page's, in the browser's form", async () => {
      const source = { type: "url", url: "" } as const;
      const { user } = await open(
        scene(elementOf("overlay", { label: "Embed", source })),
      );
      await user.click(row(/^Embed/));
      expect(checks()).toEqual([]);

      // Not saved: no scheme, then Tokio's own port
      await user.type(urlField(), "example.com{Enter}");
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Use an http or https URL that isn't Tokio's own.",
      );
      expect(urlField()).toHaveAttribute("aria-invalid", "true");
      await user.clear(urlField());
      await user.type(urlField(), "http://localhost:37891/studio/x/");
      await user.tab();
      expect(screen.getByRole("alert")).toBeVisible();
      expect(lastSave()).toBeUndefined();

      await user.clear(urlField());
      expect(screen.queryByRole("alert")).toBeNull();
      await user.type(urlField(), "https://Example.com{Enter}");
      await waitFor(() =>
        expect(savedElement()).toMatchObject({
          source: { type: "url", url: "https://example.com/" },
          label: "Embed",
        }),
      );
      expect(urlField()).toHaveValue("https://example.com/");
      expect(checks()).toEqual([{ url: "https://example.com/" }]);
    });

    it("warns when the site refuses to be shown, from the reply for its URL only", async () => {
      const url = "https://example.com/";
      const element = elementOf("overlay", { source: { type: "url", url } });
      const { user } = await open(scene(element));
      await user.click(row(/^Web page: example\.com/));
      await waitFor(() => expect(checks()).toEqual([{ url }]));

      const refused = "This site doesn't let other pages show it.";
      await send(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE, {
        url: "https://other.example/",
        embeddable: false,
      });
      expect(screen.queryByText(refused)).toBeNull();
      await send(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE, { url, embeddable: null });
      expect(screen.queryByText(refused)).toBeNull();
      await send(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE, {
        url,
        embeddable: false,
      });
      expect(screen.getByText(refused)).toBeVisible();
      expect(urlField()).toHaveAccessibleDescription(refused);
    });

    it("previews the page live, heard only while Canvas sound is on", async () => {
      const url = "https://example.com/";
      const element = elementOf("overlay", { source: { type: "url", url } });
      const { user } = await open(scene(element));

      const view = await waitFor(() => {
        const found = drawn(element.id).querySelector("webview");
        expect(found).not.toBeNull();
        return found!;
      });
      expect(view).toHaveAttribute("src", url);
      expect(view).toHaveAttribute("tabindex", "-1");
      expect(view).toHaveAttribute("aria-hidden", "true");

      // Electron's, which takes no calls until its page is there
      const setAudioMuted = vi.fn();
      Object.assign(view, { setAudioMuted });
      fireEvent(view, new Event("dom-ready"));
      expect(setAudioMuted.mock.calls).toEqual([[true]]);
      await user.click(sound());
      expect(setAudioMuted).toHaveBeenLastCalledWith(false);
      // Hidden and shown again, it opens another page, which starts muted
      setAudioMuted.mockClear();
      fireEvent(view, new Event("dom-ready"));
      expect(setAudioMuted.mock.calls).toEqual([[false]]);
      await user.click(sound());
      expect(setAudioMuted).toHaveBeenLastCalledWith(true);

      // Another URL opens in a new one: main frames only what it opens with
      const other = "https://other.example/";
      await studio(
        scene(
          elementOf("overlay", {
            id: element.id,
            source: { type: "url", url: other },
          }),
        ),
      );
      const next = drawn(element.id).querySelector("webview");
      expect(next).toHaveAttribute("src", other);
      expect(next).not.toBe(view);
    });

    it("opens the page again when it goes into or out of a group", async () => {
      const url = "https://example.com/";
      const web = elementOf("overlay", { source: { type: "url", url } });
      await open(scene(web));
      const view = () => drawn(web.id).querySelector("webview");
      const alone = view();
      expect(alone).not.toBeNull();

      await studio(holding(group("g", [web])));
      const grouped = view();
      expect(grouped).toHaveAttribute("src", url);
      expect(grouped).not.toBe(alone);

      await studio(scene(web));
      expect(view()).toHaveAttribute("src", url);
      expect(view()).not.toBe(grouped);
    });

    it("has Canvas sound once it has a page", async () => {
      const page = (url: string) =>
        elementOf("overlay", { id: "web", source: { type: "url", url } });
      await open(scene(page("")));
      expect(sound()).toBeDisabled();

      await studio(scene(page("https://example.com/")));
      expect(sound()).toBeEnabled();
    });
  });
});

describe("a goal bar's fields", () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const roses = {
    name: "roses",
    trigger: TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] }),
  };
  const withBar = (bar: StudioElement, counters = [roses]) =>
    studioOverlay("Main", { id: ID, counters, items: [bar] });

  it("fills toward a LIVE number or a counter, shown as a text writes them", async () => {
    const { user } = await open(withBar(elementOf("bar")));
    await user.click(row(/^Goal bar/));

    const number = field("Number");
    await user.click(number.getByText("{likes}"));
    expect(inList(number.getByText("{likes}"), "{coins}")).not.toBeNull();
    expect(inList(number.getByText("{likes}"), "{uptime}")).toBeNull();
    await user.click(inList(number.getByText("{likes}"), "{roses}")!);
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ number: "roses" }),
    );

    await studio(lastSave()!);
    const goal = field("Goal").getByRole("spinbutton");
    await user.clear(goal);
    await user.type(goal, "250{Enter}");
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ goal: 250 }),
    );
  });

  it("shows no number for a counter since removed", async () => {
    const { user } = await open(
      withBar(elementOf("bar", { number: "roses" }), []),
    );
    await user.click(row(/^Goal bar/));

    expect(field("Number").queryByText(/^\{/)).toBeNull();
  });

  it("draws its sample fill on the canvas and in its row, and fades it into a gradient", async () => {
    const bar = elementOf("bar");
    const { user } = await open(withBar(bar));
    await user.click(row(/^Goal bar/));

    // The editor shows it partly full, whatever its number
    const fill = drawn(bar.id).querySelector<HTMLElement>(".studio-bar-fill")!;
    expect(fill.style.width).toBe("60%");
    expect(
      row(/^Goal bar/).querySelector<HTMLElement>("[class*=thumb_bar] > span")!
        .style.width,
    ).toBe("60%");

    await user.click(page().getByRole("checkbox", { name: "Gradient" }));
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ gradient: true }),
    );
    expect(drawn(bar.id).classList).toContain("studio-gradient");
  });

  it("turns its box around its center when it goes vertical, in one step", async () => {
    const bar = elementOf("bar", { x: 100, y: 500, width: 720, height: 56 });
    const { user } = await open(withBar(bar));
    await user.click(row(/^Goal bar/));

    await user.click(
      page().getByRole("checkbox", {
        name: "Vertical, filling from the bottom",
      }),
    );
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        vertical: true,
        x: 432,
        y: 168,
        width: 56,
        height: 720,
      }),
    );
    const fill = drawn(bar.id).querySelector<HTMLElement>(".studio-bar-fill")!;
    expect(fill.style.height).toBe("60%");

    // Back where it was, in one undo
    await studio(lastSave()!);
    await user.click(undo());
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        vertical: false,
        x: 100,
        y: 500,
        width: 720,
        height: 56,
      }),
    );
  });
});
