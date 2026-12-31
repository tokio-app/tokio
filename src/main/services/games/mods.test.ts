import { GameStatus } from "@/common/types";
import { MOD_PROTOCOL } from "@/common/util";
import { setLanguage } from "@/helper/i18n";
import Logger from "@/logger";
import { once } from "node:events";
import { createServer, Server, Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { ModConnection } from "./mods";

type Request = {
  id: number;
  action: string;
  amount?: number;
  waiting?: number;
  counts?: string;
  who?: string;
  cause?: string;
};
type Reply = Record<string, unknown>;

const connections: ModConnection[] = [];
const sockets: WebSocket[] = [];
const servers: Server[] = [];

afterEach(async () => {
  vi.useRealTimers();
  setLanguage("en");
  for (const socket of sockets.splice(0)) socket.terminate();
  await Promise.all(
    connections.splice(0).map((c) => c.setEnabled("playrooms", false)),
  );
  for (const server of servers.splice(0)) server.close();
});

async function listen() {
  const connection = new ModConnection(0);
  connections.push(connection);
  const statuses: GameStatus[] = [];
  connection.onStatus((_game, status) => statuses.push(status));
  expect(await connection.setEnabled("playrooms", true)).toBe(true);
  return { connection, statuses };
}

/**
 * Plays the game's mod: records each request and answers it with `reply`
 * (null holds the answer).
 */
async function mod(port: number) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/playrooms`,
    [MOD_PROTOCOL],
    { headers: { "User-Agent": "TokioPlayrooms/0.1.0" } },
  );
  sockets.push(socket);
  const fake = {
    socket,
    requests: [] as Request[],
    reply: (request: Request): Reply | null => ({ id: request.id, ok: true }),
  };
  socket.on("message", (data: Buffer) => {
    const request: Request = JSON.parse(data.toString("utf8"));
    fake.requests.push(request);
    const answer = fake.reply(request);
    if (answer) socket.send(JSON.stringify(answer));
  });
  await once(socket, "open");
  return fake;
}

// The handshake's answer to a client Tokio refuses
async function refused(
  url: string,
  options: ConstructorParameters<typeof WebSocket>[2] = {},
  protocols: string[] = [MOD_PROTOCOL],
) {
  const socket = new WebSocket(url, protocols, options);
  sockets.push(socket);
  socket.on("error", () => {});
  const [, response] = await once(socket, "unexpected-response");
  return response.statusCode;
}

async function connected(connection: ModConnection) {
  await vi.waitFor(() =>
    expect(connection.status("playrooms").state).toBe("connected"),
  );
}

const tcpOf = (socket: WebSocket) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ws keeps its TCP socket private
  (socket as unknown as { _socket: Socket })._socket;

describe("ModConnection", () => {
  it("opens nothing until a game is turned on", () => {
    const connection = new ModConnection(0);
    expect(connection.status("playrooms")).toEqual({ state: "off" });
  });

  it("goes from off to waiting, connected, waiting and off, logging the mod's version", async () => {
    const debug = vi.spyOn(Logger, "debug");
    const { connection, statuses } = await listen();
    connection.setLogFile("games.log");
    const { socket } = await mod(connection.port);
    await connected(connection);
    socket.close();
    await vi.waitFor(() =>
      expect(connection.status("playrooms").state).toBe("waiting"),
    );
    await connection.setEnabled("playrooms", false);

    expect(statuses.map((s) => s.state)).toEqual([
      "waiting",
      "connected",
      "waiting",
      "off",
    ]);
    expect(debug).toHaveBeenCalledWith(
      "<Games> Playrooms's Tokio mod connected (TokioPlayrooms/0.1.0).",
      "games.log",
    );
  });

  it("refuses an Origin, an unknown path, a game turned off and a client without the subprotocol", async () => {
    const { connection } = await listen();
    const url = `ws://127.0.0.1:${connection.port}`;

    expect(
      await refused(`${url}/playrooms`, { origin: "https://example.com" }),
    ).toBe(403);
    expect(await refused(`${url}/minecraft`)).toBe(404);
    expect(await refused(`${url}/`)).toBe(404);
    expect(await refused(`${url}/playrooms`, {}, [])).toBe(400);
    expect(await refused(`${url}/playrooms`, {}, ["tokio.mod.v2"])).toBe(400);
    expect(connection.status("playrooms").state).toBe("waiting");
  });

  it("sends each request with its own id, the amount and how many more wait only for actions that take one", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);

    expect(
      await connection.send("playrooms", { action: "rain_balls", amount: 10 }),
    ).toEqual({ command: "Rain balls ×10", ok: true, message: "" });
    expect(
      await connection.send("playrooms", {
        action: "sunrise",
        amount: 5,
        waiting: 5,
      }),
    ).toEqual({ command: "Sunrise", ok: true, message: "" });
    // One Tokio doesn't list still goes, for the mod to answer
    await connection.send("playrooms", { action: "fly", amount: 1 });
    expect(
      await connection.send("playrooms", {
        action: "rain_balls",
        amount: 1,
        waiting: 300,
      }),
    ).toMatchObject({ command: "Rain balls" });

    const numbers = fake.requests.map(({ id, action, amount, waiting }) => ({
      id,
      action,
      amount,
      waiting,
    }));
    expect(numbers).toEqual([
      { id: 1, action: "rain_balls", amount: 10 },
      { id: 2, action: "sunrise" },
      { id: 3, action: "fly" },
      { id: 4, action: "rain_balls", amount: 1, waiting: 300 },
    ]);
  });

  it("tells the mod to stop, quietly when there's none or it doesn't know how", async () => {
    const { connection } = await listen();
    connection.stop("playrooms");
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = ({ id }) => ({ id, ok: false, code: "unknown_action" });

    connection.stop("playrooms");
    await vi.waitFor(() =>
      expect(fake.requests).toEqual([{ id: 1, action: "stop" }]),
    );
  });

  it("sends each action's name, what the step does and what it counts, in the app's language", async () => {
    setLanguage("es-419");
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);

    await connection.send("playrooms", { action: "rain_balls", amount: 10 });
    // One Tokio doesn't list has no name
    await connection.send("playrooms", { action: "fly", amount: 1 });

    expect(fake.requests).toEqual([
      {
        id: 1,
        action: "rain_balls",
        amount: 10,
        counts: "Pelotas",
        name: "Lluvia de pelotas",
        text: "Lluvia de pelotas ×10",
      },
      { id: 2, action: "fly" },
    ]);
  });

  it("sends who and what in plain letters, trimmed and cut, and leaves empty ones out", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);

    await connection.send(
      "playrooms",
      { action: "robots", amount: 2 },
      { who: `  ${"a".repeat(60)} `, cause: ` ${"🌹".repeat(70)}` },
    );
    await connection.send(
      "playrooms",
      { action: "sunrise", amount: 1 },
      { who: "   ", cause: "Follow" },
    );
    await connection.send("playrooms", { action: "sunrise", amount: 1 });
    await connection.send(
      "playrooms",
      { action: "sunrise", amount: 1 },
      { who: "𝓐𝓷𝓪 🌹 Ñandú" },
    );
    // A line break, and the mark that writes what follows backwards
    await connection.send(
      "playrooms",
      { action: "sunrise", amount: 1 },
      { who: "\u202eAna\n\tLeo\u0000 👩‍🚀" },
    );

    const viewers = fake.requests.map(({ who, cause }) => ({ who, cause }));
    expect(viewers).toEqual([
      // Cut by characters, never inside one
      { who: "a".repeat(50), cause: "🌹".repeat(60) },
      { cause: "Follow" },
      {},
      { who: "Ana 🌹 Ñandú" },
      { who: "Ana Leo 👩‍🚀" },
    ]);
  });

  it("matches replies by id, in any order", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    const held: Request[] = [];
    fake.reply = (request) => (held.push(request), null);

    const first = connection.send("playrooms", {
      action: "sunrise",
      amount: 1,
    });
    const second = connection.send("playrooms", {
      action: "blackout",
      amount: 1,
    });
    await vi.waitFor(() => expect(held).toHaveLength(2));
    fake.socket.send(JSON.stringify({ id: 2, ok: true }));
    fake.socket.send(JSON.stringify({ id: 1, ok: false, code: "not_in_game" }));

    expect(await second).toMatchObject({ command: "Blackout", ok: true });
    expect(await first).toMatchObject({ command: "Sunrise", ok: false });
  });

  it("turns each code into its text in the app's language, an unknown one into failed's", async () => {
    setLanguage("es-419");
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    const codes: Record<string, string> = {
      not_in_game: "Todavía no estás en una partida.",
      unknown_action: "Actualiza el mod de Tokio para usar esto.",
      bad_amount: "El mod de Tokio rechazó la cantidad.",
      failed:
        "El juego no pudo hacerlo. Puede que una actualización del juego necesite un mod de Tokio nuevo.",
      not_now: "El juego no puede hacer eso ahora.",
      busy: "El juego está ocupado. Vuelve a intentarlo en un momento.",
    };
    const keys: Record<string, string> = {
      not_in_game: "main.mods.notInGame",
      unknown_action: "main.mods.unknownAction",
      bad_amount: "main.mods.badAmount",
      failed: "main.mods.failed",
      not_now: "main.mods.notNow",
      busy: "main.mods.busy",
    };

    for (const code of [...Object.keys(codes), "melted", "constructor"]) {
      fake.reply = ({ id }) => ({ id, ok: false, code, detail: "Boom" });
      const known = code in keys && code !== "constructor" ? code : "failed";
      expect(
        await connection.send("playrooms", { action: "sunrise", amount: 1 }),
        code,
      ).toEqual({
        command: "Amanecer",
        ok: false,
        message: codes[known],
        key: keys[known],
        // A run sends it again
        ...(known === "busy" && { busy: true }),
        detail: "Boom",
      });
    }
    // No code is failed too, and no detail stays out
    fake.reply = ({ id }) => ({ id, ok: false });
    expect(
      await connection.send("playrooms", { action: "sunrise", amount: 1 }),
    ).toEqual({
      command: "Amanecer",
      ok: false,
      message: codes.failed,
      key: "main.mods.failed",
    });
  });

  it("leaves the viewer out of a failure's detail", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = ({ id, who }) => ({
      id,
      ok: false,
      code: "not_now",
      detail: `${who}: no robots`,
    });

    expect(
      await connection.send(
        "playrooms",
        { action: "robot_strike", amount: 1 },
        { who: "Mia Cat" },
      ),
    ).toMatchObject({ detail: "…: no robots" });
  });

  it("ignores malformed and unknown frames", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = ({ id }) => {
      fake.socket.send("not json");
      fake.socket.send(JSON.stringify({ id: 99, ok: true }));
      fake.socket.send(JSON.stringify({ id: String(id), ok: true }));
      fake.socket.send(JSON.stringify({ id }));
      return { id, ok: true };
    };

    expect(
      (await connection.send("playrooms", { action: "sunrise", amount: 1 })).ok,
    ).toBe(true);
    expect(connection.status("playrooms").state).toBe("connected");
  });

  it("fails a request the mod doesn't answer in time, and ignores a late answer", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    let late: Request | undefined;
    fake.reply = (request) => ((late = request), null);

    // Only the first request runs out of time, however slow the machine is
    vi.useFakeTimers();
    const unanswered = connection.send("playrooms", {
      action: "sunrise",
      amount: 1,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    expect(await unanswered).toEqual({
      command: "Sunrise",
      ok: false,
      message: "The game didn't answer.",
      key: "main.mods.noAnswer",
    });
    await vi.waitFor(() => expect(late).toBeDefined());
    fake.socket.send(JSON.stringify({ id: late?.id, ok: true }));
    fake.reply = ({ id }) => ({ id, ok: true });
    expect(
      (await connection.send("playrooms", { action: "blackout", amount: 1 }))
        .ok,
    ).toBe(true);
  });

  it("waits 10 seconds for an answer by default", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = () => null;
    vi.useFakeTimers();

    let done = false;
    const result = connection
      .send("playrooms", { action: "sunrise", amount: 1 })
      .then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ key: "main.mods.noAnswer" });
  });

  it("fails pending requests when the mod leaves, and refuses requests with no mod", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = () => null;

    const pending = connection.send("playrooms", {
      action: "sunrise",
      amount: 1,
    });
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    fake.socket.terminate();

    expect(await pending).toEqual({
      command: "Sunrise",
      ok: false,
      message: "The game disconnected.",
      key: "main.mods.disconnected",
      dropped: true,
    });
    expect(
      await connection.send("playrooms", { action: "sunrise", amount: 1 }),
    ).toEqual({
      command: "Sunrise",
      ok: false,
      message: "The game isn't connected.",
      key: "main.mods.notConnected",
    });
  });

  it("replaces the mod with a new connection, telling the old one why", async () => {
    const { connection, statuses } = await listen();
    const first = await mod(connection.port);
    await connected(connection);
    first.reply = () => null;
    const pending = connection.send("playrooms", {
      action: "sunrise",
      amount: 1,
    });
    await vi.waitFor(() => expect(first.requests).toHaveLength(1));
    const closed = once(first.socket, "close");

    const second = await mod(connection.port);
    const [code, reason] = await closed;
    expect(code).toBe(4000);
    expect(String(reason)).toBe("Another copy of the game connected to Tokio.");
    expect(await pending).toMatchObject({ ok: false, dropped: true });
    expect(
      (await connection.send("playrooms", { action: "sunrise", amount: 1 })).ok,
    ).toBe(true);
    // Ids start again on the new socket
    expect(second.requests).toMatchObject([{ id: 1, action: "sunrise" }]);
    expect(statuses.map((s) => s.state)).toEqual(["waiting", "connected"]);
  });

  it("drops the mod when the game is turned off, telling it why, and frees the port at once", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    fake.reply = () => null;
    const port = connection.port;
    const pending = connection.send("playrooms", {
      action: "sunrise",
      amount: 1,
    });
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    const closed = once(fake.socket, "close");

    expect(await connection.setEnabled("playrooms", false)).toBe(true);
    const [code, reason] = await closed;
    expect(code).toBe(1001);
    expect(String(reason)).toBe("Playrooms was turned off in Tokio.");
    expect(await pending).toMatchObject({ ok: false, dropped: true });
    expect(connection.status("playrooms")).toEqual({ state: "off" });
    const server = createServer().listen(port);
    servers.push(server);
    await once(server, "listening");
  });

  it("turns off at once when the mod never answers the close", async () => {
    const { connection } = await listen();
    const fake = await mod(connection.port);
    await connected(connection);
    // Reads nothing more, so it never answers the close frame
    tcpOf(fake.socket).pause();
    const port = connection.port;

    expect(await connection.setEnabled("playrooms", false)).toBe(true);
    const server = createServer().listen(port);
    servers.push(server);
    await once(server, "listening");
  });

  it("reports a port that's in use, and listens once it's free", async () => {
    // No host, like the mods' port: on macOS a catch-all listen can share a
    // port with a 127.0.0.1 one.
    const server = createServer().listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected a TCP server");
    const { port } = address;
    const connection = new ModConnection(port);
    connections.push(connection);
    const causes: (string | undefined)[] = [];
    connection.onStatus((_game, _status, cause) => causes.push(cause));

    expect(await connection.setEnabled("playrooms", true)).toBe(false);
    expect(connection.status("playrooms")).toEqual({
      state: "error",
      error: `Port ${port} is in use.`,
    });
    expect(causes[0]).toContain("EADDRINUSE");

    server.close();
    await once(server, "close");
    expect(await connection.setEnabled("playrooms", true)).toBe(true);
    expect(connection.status("playrooms")).toEqual({ state: "waiting" });
  });
});
