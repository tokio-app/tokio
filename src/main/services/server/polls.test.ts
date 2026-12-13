import BOARD from "@/common/polls/board.ts?script";
import STYLES from "@/common/polls/overlay.css?raw";
import { POLLS_MESSAGE, type PollsBoardView } from "@/common/types/polls";
import { POLLS_PATH } from "@/common/util";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerService } from "./index";

const VIEW: PollsBoardView = {
  look: {
    anchor: "bottom",
    size: 1,
    font: "",
    card: "#18181b",
    text: "#f1f5f9",
    muted: "#f1f5f99e",
    accent: "#f43f5e",
    track: "#00000055",
    fill: "#f1f5f93d",
  },
  cards: [
    {
      kind: "poll",
      id: "p1",
      title: "Which game next?",
      rows: [
        {
          chip: "1",
          gift: null,
          label: "Minecraft",
          count: "3",
          percent: 75,
          lead: true,
        },
        {
          chip: "2",
          gift: null,
          label: "Roblox",
          count: "1",
          percent: 25,
          lead: false,
        },
      ],
      help: "Type the number to vote",
      total: "4 votes",
      remaining: 30_000,
      ended: false,
    },
  ],
};

describe("polls overlay page", () => {
  let server: ServerService;
  const url = (path: string) => `http://127.0.0.1:${server.getPort()}${path}`;

  beforeEach(async () => {
    server = new ServerService(0);
    await server.start();
  });

  afterEach(() => {
    server.stop();
  });

  it("serves the page with the font, its look and the board inlined", async () => {
    for (const path of ["/polls/", "/polls"]) {
      const res = await fetch(url(path));

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/^text\/html/);
      const html = await res.text();
      expect(html.match(/url\(data:font\/woff2;base64,/g)).toHaveLength(1);
      expect(html).toContain(STYLES);
      expect(html).toContain(BOARD);
      expect(html).not.toMatch(/__ARCHIVO__|__STYLES__|__BOARD__/);
      // Only its own two scripts end: the board can't close one early
      expect(html.match(/<\/script/gi)).toHaveLength(2);
    }
  });

  it("inlines the board as a plain script, with no imports", () => {
    expect(BOARD).toContain("var TokioBoard");
    expect(BOARD).not.toMatch(/^\s*(import|export)\b/m);
  });

  describe("page", () => {
    let dom: JSDOM;
    const document = () => dom.window.document;
    const send = (data: unknown) =>
      server.sendToClient(POLLS_PATH, { type: POLLS_MESSAGE, data });

    beforeEach(async () => {
      const page = url("/polls/");
      dom = new JSDOM(await (await fetch(page)).text(), {
        url: page,
        runScripts: "dangerously",
      });
      await vi.waitFor(() => expect(send(null)).toBe(true));
    });

    // Before the server stops, or the page keeps reconnecting
    afterEach(() => {
      dom.window.close();
    });

    it("draws the cards main sends, and clears them on null", async () => {
      send(VIEW);

      await vi.waitFor(() =>
        expect(document().querySelector(".polls-card")).not.toBeNull(),
      );
      const board = document().getElementById("board")!;
      expect(board.classList.contains("polls-bottom")).toBe(true);
      expect(document().querySelector(".polls-title")!.textContent).toBe(
        "Which game next?",
      );
      expect(
        [...document().querySelectorAll(".polls-label")].map(
          (l) => l.textContent,
        ),
      ).toEqual(["Minecraft", "Roblox"]);
      expect(document().querySelector(".polls-time")!.textContent).toBe("0:30");

      send(null);
      await vi.waitFor(() => expect(board.children).toHaveLength(0));
    });

    it("ignores the LIVE events every client gets", async () => {
      send(VIEW);
      await vi.waitFor(() =>
        expect(document().querySelector(".polls-card")).not.toBeNull(),
      );

      server.sendToClient(POLLS_PATH, { type: "chat", data: {} });
      server.sendToClient(POLLS_PATH, { type: "tokio:timer", data: null });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(document().querySelector(".polls-card")).not.toBeNull();
    });
  });
});
