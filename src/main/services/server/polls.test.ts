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
    track: "#f1f5f91a",
    fill: "#f1f5f93d",
    border: "#f43f5e",
    borderWidth: 0,
    radius: 1,
    bar: 1,
    spacing: "normal",
  },
  cards: [
    {
      kind: "poll",
      id: "p1",
      title: "Which game next?",
      rows: [
        {
          key: 0,
          chip: "1",
          gifts: [],
          label: "Minecraft",
          percent: 75,
          share: "75%",
          votes: "",
          color: null,
          lead: true,
        },
        {
          key: 1,
          chip: "2",
          gifts: [],
          label: "Roblox",
          percent: 25,
          share: "25%",
          votes: "",
          color: null,
          lead: false,
        },
      ],
      help: "Type the number to vote",
      giftChips: false,
      gifts: [],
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
      // Archivo, and its letters for names in Polish, Turkish or Czech
      expect(html.match(/url\(data:font\/woff2;base64,/g)).toHaveLength(2);
      expect(html).toContain(STYLES);
      expect(html).toContain(BOARD);
      expect(html).not.toMatch(/__(FONTS|STYLES|PAGE|PAGE_VERSION|BOARD)__/);
      // Only its own three scripts end: the board can't close one early
      expect(html.match(/<\/script/gi)).toHaveLength(3);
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
