import type { RobloxAccount } from "@/common/schemas";
import type { RobloxStatus } from "@/common/types";
import { ROBLOX_API_URL, ROBLOX_PLACE_IDS } from "@/common/util";
import Logger from "@/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FRESH_MS,
  HELLO_MS,
  PUBLISH_GAP_MS,
  RobloxConnection,
  WATCH_MS,
} from "./roblox";
import {
  cutBytes,
  ROBLOX_NAME_MAX_BYTES,
  robloxRun,
  robloxValue,
} from "./roblox-steps";

const RUNNER = ROBLOX_PLACE_IDS.runner.prod;
const TOKEN = "t".repeat(43);
const ANA: RobloxAccount = { id: "123", name: "ana", key: TOKEN };

type Call = { method: string; path: string; auth?: string; body?: string };
type Route = (call: Call) => Response | Promise<Response>;

const json = (status: number, body?: unknown, headers?: HeadersInit) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers,
  });

// Tokio's relay, as API.md has it: each route answers what the test says
const relay = () => {
  const calls: Call[] = [];
  const routes = new Map<string, Route>([
    ["GET /roblox/heartbeat", () => json(404, { error: "not_in_game" })],
    ["GET /roblox/places", () => json(200, { places: [] })],
    ["POST /roblox/publish", () => json(204)],
    ["DELETE /roblox/pair", () => json(204)],
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? "GET",
        path: url.replace(ROBLOX_API_URL, ""),
        auth: new Headers(init.headers).get("authorization") ?? undefined,
        body: typeof init.body === "string" ? init.body : undefined,
      };
      calls.push(call);
      const route = routes.get(`${call.method} ${call.path}`);
      return route ? route(call) : json(404, { error: "not_found" });
    }),
  );
  return {
    calls,
    on: (route: string, answer: Route) => routes.set(route, answer),
    // The heartbeat as the kit writes it
    inGame: (place = RUNNER, results: unknown[] = [], v = 1) =>
      routes.set("GET /roblox/heartbeat", () =>
        json(200, { v, place, results }),
      ),
    left: () =>
      routes.set("GET /roblox/heartbeat", () =>
        json(404, { error: "not_in_game" }),
      ),
    reads: () => calls.filter((c) => c.path === "/roblox/heartbeat").length,
    published: () =>
      calls
        .filter((c) => c.path === "/roblox/publish")
        .map((c) => JSON.parse(c.body ?? "")),
  };
};

const store = (account: RobloxAccount = ANA, saved = true) => {
  const fake = {
    account,
    getRobloxAccount: () => fake.account,
    updateRobloxAccount: vi.fn(async (next: RobloxAccount) => {
      fake.account = next;
      return saved;
    }),
  };
  return fake;
};

const flush = () => vi.advanceTimersByTimeAsync(0);

const connect = (account?: RobloxAccount, saved?: boolean) => {
  const roblox = new RobloxConnection();
  const statuses: RobloxStatus[] = [];
  roblox.onStatus((status) => statuses.push(status));
  const kept = store(account, saved);
  roblox.setStore(kept);
  return { roblox, statuses, store: kept };
};

const run = (id: string, text = "hi") => ({
  id,
  action: "a1",
  steps: [{ type: "message" as const, text }],
});

describe("RobloxConnection", () => {
  let r: ReturnType<typeof relay>;

  beforeEach(() => {
    vi.useFakeTimers();
    r = relay();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("status", () => {
    it("is off until enabled, unpaired without a player, and never waits for the network", async () => {
      const { roblox } = connect({ id: "", name: "", key: "" });
      expect(roblox.status.state).toBe("off");

      roblox.setEnabled(true);

      expect(roblox.status).toEqual({ state: "unpaired", games: {} });
      roblox.setLive(true);
      await flush();
      expect(r.reads()).toBe(0);
    });

    it("follows the heartbeat: waiting, in a game, back to waiting", async () => {
      const { roblox, statuses } = connect();
      roblox.setEnabled(true);
      expect(roblox.status).toEqual({
        state: "waiting",
        paired: { name: "ana" },
        games: {},
      });

      r.inGame();
      roblox.setLive(true);
      await flush();
      expect(roblox.status).toEqual({
        state: "connected",
        place: "runner",
        paired: { name: "ana" },
        games: {},
      });

      r.inGame(RUNNER + 1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(roblox.status.place).toBeNull();

      r.left();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(roblox.status.state).toBe("waiting");
      expect(statuses.map((s) => s.state)).toEqual([
        "off",
        "waiting",
        "connected",
        "connected",
        "waiting",
      ]);
    });

    it("pushes a status only when it changed", async () => {
      const { roblox, statuses } = connect();
      roblox.setEnabled(true);
      r.inGame();
      roblox.setLive(true);
      await flush();
      const before = statuses.length;

      await vi.advanceTimersByTimeAsync(30_000);

      expect(r.reads()).toBe(4);
      expect(statuses).toHaveLength(before);
    });

    it("keeps the last state through passing failures, waiting after three in a row", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      r.inGame();
      roblox.setLive(true);
      await flush();

      r.on("GET /roblox/heartbeat", () => json(502, { error: "upstream" }));
      await vi.advanceTimersByTimeAsync(10_000);
      r.on("GET /roblox/heartbeat", () => {
        throw new DOMException("timed out", "TimeoutError");
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(roblox.status.state).toBe("connected");

      await vi.advanceTimersByTimeAsync(10_000);
      expect(roblox.status).toEqual(
        expect.objectContaining({
          state: "waiting",
          error: "Tokio can't reach Roblox.",
        }),
      );

      r.inGame();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(roblox.status.state).toBe("connected");
      expect(roblox.status.error).toBeUndefined();
    });

    it("says to update Tokio when the game speaks a newer protocol", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      r.inGame(RUNNER, [], 2);
      roblox.setLive(true);
      await flush();

      expect(roblox.status).toEqual(
        expect.objectContaining({
          state: "error",
          error: "Update Tokio to play this game.",
        }),
      );
    });

    it("forgets a pairing the relay no longer knows, warning once", async () => {
      const { roblox, store } = connect();
      const unpaired = vi.fn();
      roblox.onUnpaired(unpaired);
      roblox.setEnabled(true);
      r.on("GET /roblox/heartbeat", () => json(401, { error: "unauthorized" }));

      roblox.setLive(true);
      await vi.advanceTimersByTimeAsync(30_000);

      expect(roblox.status).toEqual({ state: "unpaired", games: {} });
      expect(store.account).toEqual({ id: "", name: "", key: "" });
      expect(unpaired).toHaveBeenCalledOnce();
      expect(r.reads()).toBe(1);
    });

    it("lists each game's models, tools and events", async () => {
      const events = [
        { id: "wall", label: { en: "Wall", es: "Muro" }, text: true },
        { id: "slow", label: { en: "Slow", es: "Lento" }, text: false },
        { id: "old", label: { en: "Old", es: "Viejo" } },
      ];
      r.on("GET /roblox/places", () =>
        json(200, {
          places: [
            {
              placeId: RUNNER,
              v: 1,
              kit: "0.1.0",
              name: "Runner",
              models: ["Wall"],
              tools: ["Boost"],
              events,
            },
            { placeId: RUNNER + 1, models: ["Other"] },
            "junk",
          ],
        }),
      );
      const { roblox } = connect();

      roblox.setEnabled(true);
      await flush();

      expect(roblox.status.games).toEqual({
        runner: { models: ["Wall"], tools: ["Boost"], events },
      });
      expect(
        r.calls.find((c) => c.path === "/roblox/places")?.auth,
      ).toBeUndefined();
    });
  });

  describe("polling", () => {
    it("reads only during a LIVE session", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(r.reads()).toBe(0);

      roblox.setLive(true);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(r.reads()).toBe(3);

      roblox.setLive(false);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(r.reads()).toBe(3);
    });

    it("reads for five minutes after the page asks", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);

      roblox.watch();
      await vi.advanceTimersByTimeAsync(WATCH_MS);
      const during = r.reads();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(during).toBe(WATCH_MS / 10_000 + 1);
      expect(r.reads()).toBe(during);
    });

    it("reads again before a run when the player wasn't in the game", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      roblox.setLive(true);
      await flush();
      expect(roblox.status.state).toBe("waiting");

      // Joined just now, between two reads
      r.inGame();
      await roblox.settled("runner");
      expect(r.reads()).toBe(1);

      await vi.advanceTimersByTimeAsync(FRESH_MS + 1);
      await roblox.settled("runner");
      expect(r.reads()).toBe(2);
      expect(roblox.status.state).toBe("connected");

      await roblox.settled("runner");
      expect(r.reads()).toBe(2);
    });

    it("drops a read that was in flight when the pairing changed", async () => {
      let answer: (res: Response) => void = () => {};
      r.on(
        "GET /roblox/heartbeat",
        () => new Promise<Response>((resolve) => (answer = resolve)),
      );
      const { roblox } = connect();
      roblox.setEnabled(true);
      roblox.setLive(true);
      await flush();

      roblox.setEnabled(false);
      answer(json(200, { v: 1, place: RUNNER, results: [] }));
      await flush();

      expect(roblox.status.state).toBe("off");
    });
  });

  describe("hello", () => {
    it("says hello when it finds the player, after a quiet minute, and when they come back", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      r.inGame();
      roblox.setLive(true);
      await flush();
      const hello = { v: 1, gen: roblox.gen, hello: true };
      expect(r.published()).toEqual([hello]);

      await vi.advanceTimersByTimeAsync(HELLO_MS - 10_000);
      expect(r.published()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(r.published()).toEqual([hello, hello]);

      r.left();
      await vi.advanceTimersByTimeAsync(10_000);
      r.inGame();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(r.published()).toEqual([hello, hello, hello]);
    });

    it("says none while other messages go out, or while it isn't reading", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      r.inGame();
      roblox.setLive(true);
      await flush();
      await vi.advanceTimersByTimeAsync(30_000);
      await roblox.publish([run("1")], roblox.gen);
      const hellos = () => r.published().map((m) => m.hello === true);

      await vi.advanceTimersByTimeAsync(30_000);
      expect(hellos()).toEqual([true, false]);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(hellos()).toEqual([true, false, true]);

      roblox.setLive(false);
      await vi.advanceTimersByTimeAsync(5 * HELLO_MS);
      expect(hellos()).toHaveLength(3);
    });
  });

  describe("publish", () => {
    it("sends each message with its gen, at most one a second", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      const gen = roblox.gen;

      const first = roblox.publish([run("1")], gen);
      const second = roblox.publish([run("2")], gen);
      await flush();
      expect(await first).toEqual({ ok: true });
      expect(r.published()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS - 1);
      expect(r.published()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await second).toEqual({ ok: true });
      expect(r.published()).toEqual([
        { v: 1, gen, runs: [run("1")] },
        { v: 1, gen, runs: [run("2")] },
      ]);
      expect(r.calls.at(-1)?.auth).toBe(`Bearer ${TOKEN}`);
    });

    it("packs the runs waiting behind a message into it, within 1 KiB, never across a gen", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      const gen = roblox.gen;

      const first = roblox.publish([run("1")], gen);
      const waiting = [
        roblox.publish([run("2")], gen),
        roblox.publish([run("3")], gen),
        // A Test takes the gen it goes out with
        roblox.publish([{ ...run("4"), action: "test:4" }]),
      ];
      // 932 bytes alone, over 1 KiB with the three before it
      const big = Array.from({ length: 7 }, (_, i) =>
        run(`big-${i}`, "x".repeat(60)),
      );
      const later = roblox.publish(big, gen);
      await flush();
      expect(await first).toEqual({ ok: true });

      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS);
      for (const sent of waiting) expect(await sent).toEqual({ ok: true });
      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS);
      expect(await later).toEqual({ ok: true });

      expect(r.published()).toEqual([
        { v: 1, gen, runs: [run("1")] },
        {
          v: 1,
          gen,
          runs: [run("2"), run("3"), { ...run("4"), action: "test:4" }],
        },
        { v: 1, gen, runs: big },
      ]);
      for (const body of r.calls
        .filter((c) => c.path === "/roblox/publish")
        .map((c) => c.body ?? "")) {
        expect(Buffer.byteLength(body)).toBeLessThanOrEqual(1024);
      }
    });

    it("sends nothing while off or unpaired", async () => {
      const { roblox } = connect({ id: "", name: "", key: "" });
      roblox.setEnabled(true);

      expect(await roblox.publish([run("1")], roblox.gen)).toEqual({
        ok: false,
        reason: "unusable",
      });
      expect(r.published()).toEqual([]);
    });

    it("fails a refused message alone, and a relay that failed", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);

      r.on("POST /roblox/publish", () => json(413, { error: "too_large" }));
      expect(await roblox.publish([run("1")], roblox.gen)).toEqual({
        ok: false,
        reason: "rejected",
        key: "main.roblox.rejected",
      });
      r.on("POST /roblox/publish", () => json(502, { error: "upstream" }));
      const failed = roblox.publish([run("2")], roblox.gen);
      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS);
      expect(await failed).toEqual({
        ok: false,
        reason: "failed",
        key: "main.roblox.unreachable",
      });
    });

    it("waits out a 429's retry-after, then sends it again", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      let limited = true;
      r.on("POST /roblox/publish", () => {
        if (!limited) return json(204);
        limited = false;
        return json(429, { error: "rate_limited" }, { "retry-after": "5" });
      });

      const sent = roblox.publish([run("1")], roblox.gen);
      await vi.advanceTimersByTimeAsync(4999);
      expect(r.published()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(await sent).toEqual({ ok: true });
      expect(r.published()).toHaveLength(2);
    });

    it("stops: a 429 wait cut short, older runs dropped, the stop first, a Test kept", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);
      const gen = roblox.gen;
      let limited = true;
      r.on("POST /roblox/publish", () => {
        if (!limited) return json(204);
        limited = false;
        return json(429, { error: "rate_limited" }, { "retry-after": "30" });
      });

      const waiting = roblox.publish([run("1")], gen);
      const queued = roblox.publish([run("2")], gen);
      const test = roblox.publish([{ ...run("3"), action: "test:3" }]);
      await flush();
      roblox.stop();
      const stopGen = roblox.gen;

      expect(await waiting).toEqual({ ok: false, reason: "stopped" });
      expect(await queued).toEqual({ ok: false, reason: "stopped" });
      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS * 2);
      expect(await test).toEqual({ ok: true });
      expect(stopGen).toBeGreaterThan(gen);
      expect(r.published()).toEqual([
        { v: 1, gen, runs: [run("1")] },
        { v: 1, gen: stopGen, stop: true },
        { v: 1, gen: stopGen, runs: [{ ...run("3"), action: "test:3" }] },
      ]);
    });

    it("sends no stop while off", async () => {
      const { roblox } = connect();

      roblox.stop();
      await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS);

      expect(r.published()).toEqual([]);
    });

    it("unpairs on a 401", async () => {
      const { roblox } = connect();
      const unpaired = vi.fn();
      roblox.onUnpaired(unpaired);
      roblox.setEnabled(true);
      r.on("POST /roblox/publish", () => json(401, { error: "unauthorized" }));

      expect(await roblox.publish([run("1")], roblox.gen)).toEqual({
        ok: false,
        reason: "unusable",
      });
      expect(roblox.status.state).toBe("unpaired");
      expect(unpaired).toHaveBeenCalledOnce();
    });
  });

  describe("results", () => {
    it("hands the heartbeat's results on", async () => {
      const results = vi.fn();
      const { roblox } = connect();
      roblox.onResults(results);
      roblox.setEnabled(true);
      r.inGame(RUNNER, [
        {
          id: "k-1",
          steps: [
            { ok: true },
            { ok: false, code: "unknown_model", params: { name: "Wall" } },
          ],
        },
      ]);

      roblox.setLive(true);
      await flush();

      expect(results).toHaveBeenCalledExactlyOnceWith([
        {
          id: "k-1",
          steps: [
            { ok: true },
            { ok: false, code: "unknown_model", params: { name: "Wall" } },
          ],
        },
      ]);
    });

    it("reads faster while a Test waits", async () => {
      const { roblox } = connect();
      roblox.setEnabled(true);

      const done = roblox.expectResults();
      await vi.advanceTimersByTimeAsync(10_000);
      // Every 750 ms
      expect(r.reads()).toBe(13);
      done();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(r.reads()).toBe(13);
    });
  });

  describe("pairing", () => {
    const unpaired = { id: "", name: "", key: "" };

    it("pairs with the code's player and saves the token", async () => {
      r.on("POST /roblox/pair", () => json(200, { userId: 42, name: "bea" }));
      const { roblox, store } = connect(unpaired);
      roblox.setEnabled(true);

      expect(await roblox.pair(" abc234 ")).toEqual({ ok: true, name: "bea" });

      const call = r.calls.find((c) => c.path === "/roblox/pair");
      expect(call?.body).toBe(JSON.stringify({ code: "ABC234" }));
      const token = call?.auth?.replace("Bearer ", "") ?? "";
      expect(token).toMatch(/^[\w-]{43}$/);
      expect(store.account).toEqual({ id: "42", name: "bea", key: token });
      expect(roblox.status).toEqual(
        expect.objectContaining({ state: "waiting", paired: { name: "bea" } }),
      );
    });

    it("refuses a wrong code, trying every code with one token", async () => {
      r.on("POST /roblox/pair", () => json(404, { error: "code_not_found" }));
      const { roblox, store } = connect(unpaired);

      expect(await roblox.pair("ABC234")).toEqual({
        ok: false,
        key: "main.roblox.wrongCode",
      });
      await roblox.pair("ABC235");
      // Not a code the game makes: never sent
      expect(await roblox.pair("ABCO10")).toEqual({
        ok: false,
        key: "main.roblox.wrongCode",
      });

      const tries = r.calls.filter((c) => c.path === "/roblox/pair");
      expect(tries).toHaveLength(2);
      expect(tries[0].auth).toBe(tries[1].auth);
      expect(store.updateRobloxAccount).not.toHaveBeenCalled();
    });

    it("says when there were too many tries", async () => {
      r.on("POST /roblox/pair", () => json(429, { error: "rate_limited" }));
      const { roblox } = connect(unpaired);

      expect(await roblox.pair("ABC234")).toEqual({
        ok: false,
        key: "main.roblox.tooManyTries",
      });
    });

    it("re-pairs with the same token, which the relay moves to the new player", async () => {
      r.on("POST /roblox/pair", () => json(200, { userId: 42, name: "bea" }));
      const { roblox, store } = connect();

      await roblox.pair("ABC234");

      expect(r.calls).toEqual([
        expect.objectContaining({
          method: "POST",
          path: "/roblox/pair",
          auth: `Bearer ${TOKEN}`,
        }),
      ]);
      expect(store.account).toEqual({ id: "42", name: "bea", key: TOKEN });
    });

    it("keeps the old pairing when a re-pair's code is wrong", async () => {
      r.on("POST /roblox/pair", () => json(404, { error: "code_not_found" }));
      const { roblox, store } = connect();

      expect(await roblox.pair("ABC234")).toEqual({
        ok: false,
        key: "main.roblox.wrongCode",
      });
      expect(store.account).toEqual(ANA);
      expect(store.updateRobloxAccount).not.toHaveBeenCalled();
      expect(r.calls.map((c) => c.method)).toEqual(["POST"]);
    });

    it("undoes the new pairing when the store can't be saved", async () => {
      r.on("POST /roblox/pair", () => json(200, { userId: 42, name: "bea" }));
      const { roblox, store } = connect(unpaired, false);

      expect(await roblox.pair("ABC234")).toEqual({
        ok: false,
        key: "main.roblox.unreachable",
        saveFailed: true,
      });

      const [pair, unpair] = r.calls.filter((c) => c.path === "/roblox/pair");
      expect(unpair).toEqual(
        expect.objectContaining({ method: "DELETE", auth: pair.auth }),
      );
      expect(store.account).toEqual(unpaired);
      expect(roblox.status.state).toBe("off");
      expect(roblox.status.paired).toBeUndefined();
    });

    it("unpairs on the relay and here", async () => {
      const { roblox, store } = connect();
      roblox.setEnabled(true);

      expect(await roblox.unpair()).toEqual({ ok: true, saved: true });

      expect(r.calls.filter((c) => c.path === "/roblox/pair")).toEqual([
        expect.objectContaining({ method: "DELETE", auth: `Bearer ${TOKEN}` }),
      ]);
      expect(store.account).toEqual(unpaired);
      expect(roblox.status.state).toBe("unpaired");
    });

    it("keeps the pairing when the relay can't be reached to unpair", async () => {
      r.on("DELETE /roblox/pair", () => {
        throw new TypeError("fetch failed");
      });
      const { roblox, store } = connect();

      expect(await roblox.unpair()).toEqual({ ok: false, saved: true });
      expect(store.account).toEqual(ANA);
    });
  });

  it("never logs the token, the player's name or a code", async () => {
    const lines: string[] = [];
    for (const level of ["error", "warn", "info", "debug"] as const) {
      vi.spyOn(Logger, level).mockImplementation((line: string) => {
        lines.push(line);
      });
    }
    r.on("POST /roblox/pair", () => json(200, { userId: 42, name: "bea" }));
    const { roblox } = connect();
    roblox.onStatus(() => {});
    roblox.setEnabled(true);
    r.inGame();
    roblox.setLive(true);
    await flush();
    r.on("POST /roblox/publish", () => json(502, { error: "upstream" }));
    const failed = roblox.publish([run("1")], roblox.gen);
    await vi.advanceTimersByTimeAsync(PUBLISH_GAP_MS); // behind the hello
    await failed;
    r.on("GET /roblox/heartbeat", () => json(500, { error: "internal" }));
    await vi.advanceTimersByTimeAsync(30_000);
    await roblox.pair("ABC234");
    const token = r.calls.at(-1)?.auth?.replace("Bearer ", "") ?? "";
    await roblox.unpair();

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      for (const secret of [TOKEN, token, "ana", "bea", "ABC234"]) {
        expect(line).not.toContain(secret);
      }
    }
  });
});

describe("robloxRun", () => {
  const fill = (text: string) => text.replace("{username}", "Ana");

  it("turns the steps into the kit's, timing the spawns' gaps", () => {
    expect(
      robloxRun(
        [
          { type: "spawn", mob: "Wall", amount: 5, name: "{username}" },
          {
            type: "give",
            item: "Boost",
            amount: 50,
            enchanted: false,
            replace: false,
          },
          { type: "message", text: "Thanks {username}" },
          { type: "event", event: "wall", text: "" },
          { type: "effect", effect: "tiny", seconds: 5 },
          { type: "command", command: "say hi" },
        ],
        fill,
      ),
    ).toEqual({
      steps: [
        { type: "spawn", model: "Wall", amount: 5, name: "Ana" },
        { type: "give", tool: "Boost", amount: 10 },
        { type: "message", text: "Thanks Ana" },
        { type: "event", event: "wall", text: "" },
        { type: "effect", effect: "tiny", seconds: 5 },
      ],
      ms: 4 * 250,
    });
  });

  it("caps each text in bytes at a code point boundary", () => {
    const name = "a".repeat(ROBLOX_NAME_MAX_BYTES - 2) + "😀";
    const [spawn] = robloxRun(
      [{ type: "spawn", mob: "Wall", amount: 1, name }],
      (text) => text,
    ).steps;

    expect(spawn).toEqual(
      expect.objectContaining({ name: "a".repeat(ROBLOX_NAME_MAX_BYTES - 2) }),
    );
  });
});

describe("robloxValue", () => {
  it("drops control characters and lone surrogates", () => {
    expect(robloxValue("a\nb\u0000c\ud800d")).toBe("a bcd");
  });

  it("cuts in bytes, never inside a character", () => {
    expect(cutBytes("ñandú", 3)).toBe("ña");
    expect(cutBytes("😀😀", 7)).toBe("😀");
  });
});
