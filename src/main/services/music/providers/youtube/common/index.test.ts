import { songRenderer } from "@test/fixtures";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import config from "../config";
import {
  getHighResThumbnailUrl,
  KeepPlayingJSCode,
  NextJSCode,
  parseDurationToSeconds,
  parseSongRenderer,
  PlayerStateJSCode,
  PlayJSCode,
} from "./index";

// A song row of a search result, as YouTube Music's API sends it
const renderer = songRenderer;

describe("parseSongRenderer", () => {
  it("reads the video, title, duration and thumbnail", () => {
    expect(parseSongRenderer(renderer())).toEqual({
      album: "Unknown",
      track: "dQw4w9WgXcQ",
      title: "Song - Artist",
      thumbnail: "https://lh3.googleusercontent.com/abc=w480-h480-l90-rj",
      duration: 205_000,
    });
  });

  it("takes the duration from the run that looks like a time", () => {
    const song = parseSongRenderer(
      renderer({
        columns: [["Song"], ["Artist", " • ", "1:02:03", " • ", "Album"]],
      }),
    );

    expect(song?.duration).toBe(3_723_000);
  });

  it("doesn't take an album named like a number for the duration", () => {
    const song = parseSongRenderer(
      renderer({
        columns: [
          ["Blank Space"],
          ["Taylor Swift", " • ", "1989", " • ", "3:52"],
        ],
      }),
    );

    expect(song?.duration).toBe(232_000);
  });

  it("gives a duration of 0 without a time", () => {
    const song = parseSongRenderer(
      renderer({ columns: [["Song"], ["Artist", " • ", "Album"]] }),
    );

    expect(song?.duration).toBe(0);
  });

  it("fills missing titles with Unknown", () => {
    expect(parseSongRenderer(renderer({ columns: [] }))?.title).toBe(
      "Unknown - Unknown",
    );
    expect(parseSongRenderer(renderer({ columns: [["Song"]] }))?.title).toBe(
      "Song - Unknown",
    );
  });

  it("returns null without a video id or a renderer", () => {
    expect(parseSongRenderer(renderer({ videoId: "" }))).toBeNull();
    expect(parseSongRenderer({ flexColumns: [] })).toBeNull();
    expect(parseSongRenderer(undefined)).toBeNull();
    expect(parseSongRenderer(null)).toBeNull();
  });
});

describe("parseDurationToSeconds", () => {
  it("reads seconds, minutes and hours", () => {
    expect(parseDurationToSeconds("45")).toBe(45);
    expect(parseDurationToSeconds("3:25")).toBe(205);
    expect(parseDurationToSeconds("1:02:03")).toBe(3723);
    expect(parseDurationToSeconds(" 3:25 ")).toBe(205);
  });

  it("returns 0 for empty or invalid input", () => {
    expect(parseDurationToSeconds(undefined)).toBe(0);
    expect(parseDurationToSeconds("")).toBe(0);
    expect(parseDurationToSeconds("Album")).toBe(0);
    expect(parseDurationToSeconds("3:")).toBe(0);
    expect(parseDurationToSeconds("1.5")).toBe(0);
  });
});

describe("getHighResThumbnailUrl", () => {
  it("replaces the size suffix", () => {
    expect(
      getHighResThumbnailUrl(
        "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj",
      ),
    ).toBe("https://lh3.googleusercontent.com/abc=w480-h480-l90-rj");
    expect(
      getHighResThumbnailUrl("https://lh3.googleusercontent.com/abc=w60-h60"),
    ).toBe("https://lh3.googleusercontent.com/abc=w480-h480-l90-rj");
  });

  it("keeps URLs without a size suffix", () => {
    const url = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";

    expect(getHighResThumbnailUrl(url)).toBe(url);
  });

  it("gives an empty string without a URL", () => {
    expect(getHighResThumbnailUrl(undefined)).toBe("");
  });
});

describe("KeepPlayingJSCode", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // A page whose "Continue watching?" dialog shows once the test says so
  const idlePage = () => {
    const yes = {
      click: vi.fn(),
      getClientRects: vi.fn((): unknown[] => []),
    };
    const context = {
      window: {},
      document: {
        querySelector: (selector: string) =>
          selector === "ytmusic-you-there-renderer button" ? yes : null,
      },
      setInterval,
    };
    const run = () => runInNewContext(KeepPlayingJSCode, context);
    const show = () => yes.getClientRects.mockReturnValue([{}]);
    return { yes, run, show };
  };

  it("answers YouTube's idle check within a second of it showing", () => {
    const { yes, run, show } = idlePage();
    run();

    vi.advanceTimersByTime(5000);
    expect(yes.click).not.toHaveBeenCalled();

    show();
    vi.advanceTimersByTime(1000);
    expect(yes.click).toHaveBeenCalledOnce();
  });

  it("watches once per page, however often it runs", () => {
    const { yes, run, show } = idlePage();
    run();
    run();
    show();

    vi.advanceTimersByTime(1000);

    expect(yes.click).toHaveBeenCalledOnce();
  });
});

// YouTube Music's page as the scripts see it: its app, which opens a song's
// page on "yt-navigate", and its player
const page = (playing = "", state = 1) => {
  const player = {
    id: playing,
    state,
    getVideoData: () => ({ video_id: player.id }),
    getPlayerState: () => player.state,
    playVideo: vi.fn(() => {
      player.state = 1;
    }),
    seekTo: vi.fn(),
  };
  const location = { search: "" };
  const app = { dispatchEvent: vi.fn<(event: CustomEvent) => void>() };
  const document = {
    querySelector: (selector: string) =>
      ({ "#movie_player": player, "ytmusic-app": app })[selector] ?? null,
  };
  const run = (code: string): Promise<boolean> =>
    runInNewContext(code, {
      document,
      location,
      CustomEvent,
      URLSearchParams,
      setTimeout,
    });
  // What a song's page does once opened
  const opens = (id: string, state: number, search = `?v=${id}`) =>
    app.dispatchEvent.mockImplementation(() => {
      Object.assign(player, { id, state });
      location.search = search;
    });
  return { player, app, run, opens };
};

describe("PlayJSCode", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens the song's page and answers once it plays", async () => {
    const id = String.raw`a"b\c`;
    const { app, run, opens } = page("other");
    opens(id, 3);

    const played = run(PlayJSCode(id));
    await vi.advanceTimersByTimeAsync(100);

    expect(await played).toBe(true);
    const [event] = app.dispatchEvent.mock.lastCall!;
    expect(event.type).toBe("yt-navigate");
    expect(event.bubbles && event.composed).toBe(true);
    expect(event.detail).toEqual({
      endpoint: { watchEndpoint: { videoId: id } },
    });
  });

  it("starts a song its page opened paused", async () => {
    const { player, run, opens } = page();
    opens("abc", -1);

    const played = run(PlayJSCode("abc"));
    await vi.advanceTimersByTimeAsync(200);

    expect(await played).toBe(true);
    expect(player.playVideo).toHaveBeenCalledOnce();
  });

  it("plays the same song again from its start", async () => {
    const { player, app, run } = page("abc", 2);

    expect(await run(PlayJSCode("abc"))).toBe(true);
    expect(player.seekTo).toHaveBeenCalledWith(0, true);
    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(app.dispatchEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["its page is open, like during an ad", "?v=abc", true],
    ["its page never opens", "", false],
  ])(
    "answers after 5 s without the player when %s",
    async (_case, search, answer) => {
      const { run, opens } = page("other");
      opens("ad", 1, search);

      const played = run(PlayJSCode("abc"));
      await vi.advanceTimersByTimeAsync(4_900);
      let done = false;
      played.then(() => (done = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(100);

      expect(await played).toBe(answer);
    },
  );
});

describe("PlayerStateJSCode", () => {
  it("reads the song's own time and length, not the next song's", () => {
    const player = {
      getVideoData: () => ({ video_id: "abc" }),
      getPlayerState: () => 3,
      getCurrentTime: () => 44.5,
      // The next song's once YouTube loads it ahead
      getDuration: () => 199,
      getPlayerResponse: () => ({
        streamingData: {
          adaptiveFormats: [
            { mimeType: 'video/mp4; codecs="avc1"', approxDurationMs: "45181" },
            {
              mimeType: 'audio/webm; codecs="opus"',
              approxDurationMs: "45160",
            },
          ],
        },
      }),
    };
    const document = {
      querySelector: (selector: string) =>
        selector === "#movie_player" ? player : null,
    };

    const status = runInNewContext(PlayerStateJSCode, { document });

    expect({ ...status }).toMatchObject({
      track: "abc",
      time: 44_500,
      duration: 45_160,
      playing: true,
    });
  });

  it("answers null before the player exists", () => {
    const document = { querySelector: () => null };

    expect(runInNewContext(PlayerStateJSCode, { document })).toBeNull();
  });

  describe("cover", () => {
    // The player bar's picture as the minimized window has it: the page's
    // own address, which isn't an image
    const bar = {
      querySelector: (selector: string) =>
        selector.includes("img")
          ? { src: "https://music.youtube.com/" }
          : { textContent: "Blinding Lights" },
    };
    const status = (thumbnails?: { url: string; width: number }[]) => {
      const player = {
        getVideoData: () => ({ video_id: "abc" }),
        getPlayerState: () => 1,
        getCurrentTime: () => 0,
        getDuration: () => 200,
        getPlayerResponse: () => ({
          videoDetails: thumbnails && { thumbnail: { thumbnails } },
        }),
      };
      const document = {
        querySelector: (selector: string) =>
          selector === "#movie_player" ? player : bar,
      };
      return runInNewContext(PlayerStateJSCode, { document });
    };

    it("takes the song's largest picture, not the player bar's", () => {
      expect(
        status([
          {
            url: "https://lh3.googleusercontent.com/art=w60-h60-l90-rj",
            width: 60,
          },
          {
            url: "https://lh3.googleusercontent.com/art=w544-h544-l90-rj",
            width: 544,
          },
        ]).thumbnail,
      ).toBe("https://lh3.googleusercontent.com/art=w480-h480-l90-rj");
    });

    it("falls back to the video's still without pictures", () => {
      expect(status().thumbnail).toBe(
        "https://i.ytimg.com/vi/abc/hqdefault.jpg",
      );
    });
  });
});

describe("NextJSCode", () => {
  // The page's elements, by selector, as the script asks for them
  const press = (elements: Record<string, unknown>) =>
    runInNewContext(NextJSCode, {
      document: { querySelector: (sel: string) => elements[sel] ?? null },
    });

  it("presses the player bar's Next, and nothing else", () => {
    const click = vi.fn();
    const nextVideo = vi.fn();

    expect(
      press({
        [config.NEXT_BUTTON]: { click },
        "#movie_player": { nextVideo },
      }),
    ).toBe(true);

    expect(click).toHaveBeenCalledOnce();
    expect(nextVideo).not.toHaveBeenCalled();
  });

  it("asks the player for its next video without the button", () => {
    const nextVideo = vi.fn();

    expect(press({ "#movie_player": { nextVideo } })).toBe(true);

    expect(nextVideo).toHaveBeenCalledOnce();
  });

  it("answers false with neither", () => {
    expect(press({})).toBe(false);
    // A player that hasn't loaded yet
    expect(press({ "#movie_player": {} })).toBe(false);
  });
});
