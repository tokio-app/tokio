import { MESSAGES, translate } from "@/common/i18n";
import { CommandResult, GameStatus } from "@/common/types";
import { MINECRAFT_JAVA_PROTOCOL } from "@/common/util";
import { setLanguage } from "@/helper/i18n";
import {
  Cipheriv,
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  Decipheriv,
} from "node:crypto";
import { once } from "node:events";
import { createServer, Server, Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { MAX_IN_FLIGHT, MAX_WAITING, MinecraftConnection } from "./minecraft";

const SPKI_PREFIX = Buffer.from(
  "3076301006072a8648ce3d020106052b81040022036200",
  "hex",
);
const WSENCRYPT = "com.microsoft.minecraft.wsencrypt";

type Request = {
  requestId: string;
  commandLine: string;
  version: number;
  binary: boolean;
};
type Body = Record<string, unknown>;

const connections: MinecraftConnection[] = [];
const sockets: WebSocket[] = [];
const servers: Server[] = [];

afterEach(async () => {
  vi.useRealTimers();
  for (const socket of sockets.splice(0)) socket.terminate();
  await Promise.all(connections.splice(0).map((c) => c.setEnabled(false)));
  for (const server of servers.splice(0)) server.close();
});

async function listen(options?: { handshakeMs?: number }) {
  const connection = new MinecraftConnection(0, options);
  connections.push(connection);
  const statuses: GameStatus[] = [];
  connection.onStatus((status) => statuses.push(status));
  expect(await connection.setEnabled(true)).toBe(true);
  return { connection, statuses };
}

/**
 * Plays the game: answers the encryption request with its three frames, then
 * answers each command with `reply` (null holds the answer). With
 * `protocols`, it offers those instead, like the Java mod. With `lateMs`,
 * it answers the encryption request that late.
 */
async function game(
  port: number,
  {
    encrypt = true,
    // The game offers wsencrypt when it requires encryption
    protocols = encrypt ? [WSENCRYPT] : [],
    lateMs = 0,
  }: { encrypt?: boolean; protocols?: string[]; lateMs?: number } = {},
) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}//`, protocols);
  sockets.push(socket);
  let cipher: Cipheriv | undefined;
  let decipher: Decipheriv | undefined;
  const requests: Request[] = [];

  const fake = {
    socket,
    requests,
    handshakes: 0,
    reply: (request: Request): Body | null => ({
      statusCode: 0,
      statusMessage: `Ran ${request.commandLine}`,
    }),
    send(frame: object, plain = false) {
      const json = JSON.stringify(frame);
      socket.send(cipher && !plain ? cipher.update(json, "utf8") : json);
    },
    respond(request: Request, body: Body, purpose = "commandResponse") {
      fake.send({
        header: { messagePurpose: purpose, requestId: request.requestId },
        body,
      });
    },
  };

  socket.on("message", (data: Buffer, isBinary) => {
    const plain = isBinary && decipher ? decipher.update(data) : data;
    const { header, body } = JSON.parse(plain.toString("utf8"));
    const handshake = /^enableencryption "(.+)" "(.+)" cfb$/.exec(
      body.commandLine,
    );
    if (handshake) {
      fake.handshakes++;
      const answer = () =>
        answerHandshake(header.requestId, handshake[1], handshake[2]);
      if (encrypt && lateMs) setTimeout(answer, lateMs);
      else if (encrypt) answer();
      return;
    }
    const request = {
      requestId: header.requestId,
      commandLine: body.commandLine,
      version: body.version,
      binary: isBinary,
    };
    requests.push(request);
    const answer = fake.reply(request);
    if (answer) fake.respond(request, answer);
  });

  function answerHandshake(requestId: string, theirs: string, salt: string) {
    const ecdh = createECDH("secp384r1");
    const publicKey = Buffer.concat([SPKI_PREFIX, ecdh.generateKeys()]);
    const secret = ecdh.computeSecret(
      Buffer.from(theirs, "base64").subarray(SPKI_PREFIX.length),
    );
    const key = createHash("sha256")
      .update(Buffer.from(salt, "base64"))
      .update(secret)
      .digest();
    const header = { requestId, version: 17104896 };
    const body = { publicKey: publicKey.toString("base64") };

    // Corked, the three frames leave in one TCP chunk, as the game sends them
    const tcp = tcpOf(socket);
    tcp.cork();
    fake.send({ header: { ...header, messagePurpose: "ws:encrypt" }, body });
    fake.send({
      header: { ...header, messagePurpose: "commandResponse" },
      body,
    });
    cipher = createCipheriv("aes-256-cfb", key, key.subarray(0, 16));
    decipher = createDecipheriv("aes-256-cfb", key, key.subarray(0, 16));
    fake.send({
      header: { ...header, messagePurpose: "commandResponse" },
      body: { statusCode: 0 },
    });
    tcp.uncork();
  }

  await once(socket, "open");
  return fake;
}

const tcpOf = (socket: WebSocket) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ws keeps its TCP socket private
  (socket as unknown as { _socket: Socket })._socket;

// A port nothing listens on
async function freePort() {
  const server = createServer().listen(0);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected a TCP server");
  server.close();
  await once(server, "close");
  return address.port;
}

async function connected(connection: MinecraftConnection) {
  await vi.waitFor(() => expect(connection.status.state).toBe("connected"));
}

describe("MinecraftConnection", () => {
  it("goes from off to waiting, connected, waiting and off", async () => {
    const { connection, statuses } = await listen();
    expect(await connection.setEnabled(true)).toBe(true);
    const { socket } = await game(connection.port);
    await connected(connection);
    socket.close();
    await vi.waitFor(() => expect(connection.status.state).toBe("waiting"));
    await connection.setEnabled(false);

    expect(statuses.map((s) => s.state)).toEqual([
      "waiting",
      "connected",
      "waiting",
      "off",
    ]);
  });

  it("sets up encryption on the game's frames that come together, then runs commands encrypted", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    expect(fake.socket.protocol).toBe(WSENCRYPT);
    expect(connection.status).toEqual({
      state: "connected",
      edition: "bedrock",
    });

    // A missed third frame would desync the stream and garble this answer
    expect(await connection.send("execute as @p at @s run say hi")).toEqual({
      command: "execute as @p at @s run say hi",
      ok: true,
      message: "Ran execute as @p at @s run say hi",
    });
    expect(fake.requests).toEqual([
      expect.objectContaining({ version: 42, binary: true }),
    ]);
  });

  it("runs commands as plain text when the game doesn't answer the encryption request", async () => {
    const { connection } = await listen({ handshakeMs: 20 });
    const fake = await game(connection.port, { encrypt: false });
    await connected(connection);

    expect((await connection.send("time set day")).ok).toBe(true);
    expect(fake.requests[0].binary).toBe(false);
  });

  it("keeps running commands when the game answers the encryption request late", async () => {
    const { connection } = await listen({ handshakeMs: 20 });
    // Far later than connected()'s 50 ms polls, so say one always goes first
    const fake = await game(connection.port, { lateMs: 300 });
    await connected(connection);
    expect(await connection.send("say one")).toMatchObject({ ok: true });

    // Past the late answer, the stream is encrypted
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(await connection.send("say two")).toMatchObject({
      ok: true,
      message: "Ran say two",
    });
    expect(
      fake.requests.map(({ commandLine, binary }) => [commandLine, binary]),
    ).toEqual([
      ["say one", false],
      ["say two", true],
    ]);
  });

  it("connects Java Edition at once, with no handshake, and runs commands as plain text", async () => {
    const { connection, statuses } = await listen();
    const fake = await game(connection.port, {
      protocols: [MINECRAFT_JAVA_PROTOCOL],
    });
    expect(fake.socket.protocol).toBe(MINECRAFT_JAVA_PROTOCOL);
    await connected(connection);
    expect(connection.status).toEqual({ state: "connected", edition: "java" });

    expect(await connection.send("give @s minecraft:diamond 1")).toEqual({
      command: "give @s minecraft:diamond 1",
      ok: true,
      message: "Ran give @s minecraft:diamond 1",
    });
    expect(fake.handshakes).toBe(0);
    expect(fake.requests).toEqual([
      expect.objectContaining({ version: 42, binary: false }),
    ]);
    expect(statuses).toEqual([
      { state: "waiting" },
      { state: "connected", edition: "java" },
    ]);
  });

  it("picks Java Edition's protocol when offered with others", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port, {
      protocols: [WSENCRYPT, MINECRAFT_JAVA_PROTOCOL],
    });
    expect(fake.socket.protocol).toBe(MINECRAFT_JAVA_PROTOCOL);
    await vi.waitFor(() =>
      expect(connection.status).toEqual({
        state: "connected",
        edition: "java",
      }),
    );
  });

  it("maps the game's answers", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    const answers: Record<string, Body | null> = {
      bad: { statusCode: -2147483648, statusMessage: "Syntax error" },
      say: { statusCode: 0, message: "hi" },
      execute: { statusCode: 0 },
    };
    fake.reply = (request) => {
      if (request.commandLine !== "busy") return answers[request.commandLine];
      // The in-flight limit's error comes as plain text, even when encrypted
      fake.send(
        {
          header: { messagePurpose: "error", requestId: request.requestId },
          body: { statusCode: -2147418109, statusMessage: "Too many commands" },
        },
        true,
      );
      return null;
    };

    const results = await Promise.all(
      ["bad", "say", "execute", "busy"].map((c) => connection.send(c)),
    );
    expect(results).toEqual<CommandResult[]>([
      { command: "bad", ok: false, message: "Syntax error" },
      { command: "say", ok: true, message: "hi" },
      { command: "execute", ok: true, message: "" },
      { command: "busy", ok: false, message: "Too many commands" },
    ]);
  });

  it("keeps 50 commands in flight, sends the rest in order, and refuses past MAX_WAITING", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    fake.reply = () => null;

    const commands = Array.from(
      { length: MAX_IN_FLIGHT + MAX_WAITING },
      (_, i) => `say ${i}`,
    );
    const results = commands.map((c) => connection.send(c));
    expect(await connection.send("say late")).toEqual({
      command: "say late",
      ok: false,
      message: "Too many commands are waiting.",
      key: "main.minecraft.tooManyWaiting",
    });
    await vi.waitFor(() => expect(fake.requests).toHaveLength(MAX_IN_FLIGHT));

    fake.reply = (request) => ({
      statusCode: 0,
      statusMessage: request.commandLine,
    });
    for (const request of fake.requests.slice()) {
      fake.respond(request, {
        statusCode: 0,
        statusMessage: request.commandLine,
      });
    }
    const done = await Promise.all(results);
    expect(done.every((r) => r.ok)).toBe(true);
    expect(fake.requests.map((r) => r.commandLine)).toEqual(commands);
  });

  it("fails a command the game doesn't answer, and frees its place", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    fake.reply = () => null;

    // Only the first command runs out of time, however slow the machine is
    vi.useFakeTimers();
    const lost = connection.send("say lost");
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    expect(await lost).toEqual({
      command: "say lost",
      ok: false,
      message: "Minecraft didn't answer.",
      key: "main.minecraft.noAnswer",
    });
    fake.reply = () => ({ statusCode: 0 });
    expect((await connection.send("say next")).ok).toBe(true);
  });

  it("fails sent and waiting commands when the game leaves", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    fake.reply = () => null;

    const results = Array.from({ length: 55 }, (_, i) =>
      connection.send(`say ${i}`),
    );
    await vi.waitFor(() => expect(fake.requests).toHaveLength(50));
    fake.socket.close();

    for (const result of await Promise.all(results)) {
      expect(result).toMatchObject({
        ok: false,
        message: "Minecraft disconnected.",
        dropped: true,
      });
    }
    expect(connection.status.state).toBe("waiting");
  });

  it("fails dropped commands in the app's language", async () => {
    setLanguage("es-419");
    const { connection } = await listen();
    const fake = await game(connection.port, {
      protocols: [MINECRAFT_JAVA_PROTOCOL],
    });
    await connected(connection);
    fake.reply = () => null;
    const result = connection.send("say hi");
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    fake.socket.close();
    expect(await result).toEqual({
      command: "say hi",
      ok: false,
      message: "Minecraft se desconectó.",
      key: "main.minecraft.disconnected",
      dropped: true,
    });
  });

  it("refuses commands with no game", async () => {
    const { connection } = await listen();
    expect(await connection.send("say hi")).toEqual({
      command: "say hi",
      ok: false,
      message: "Minecraft isn't connected.",
      key: "main.minecraft.notConnected",
    });
  });

  it("replaces the game with a new connection, telling the old one why", async () => {
    const { connection } = await listen();
    const first = await game(connection.port);
    await connected(connection);
    first.reply = () => null;
    const pending = connection.send("say lost");
    await vi.waitFor(() => expect(first.requests).toHaveLength(1));
    const closed = once(first.socket, "close");

    const second = await game(connection.port);
    const [code, reason] = await closed;
    expect(code).toBe(4000);
    expect(String(reason)).toBe("Another game connected to Tokio.");
    expect(await pending).toMatchObject({
      ok: false,
      message: "Minecraft disconnected.",
      dropped: true,
    });
    await connected(connection);
    expect((await connection.send("say hi")).ok).toBe(true);
    expect(second.requests).toHaveLength(1);
  });

  it("waits for the handshake of a Bedrock game that took over", async () => {
    const { connection } = await listen();
    await game(connection.port);
    await connected(connection);
    const second = await game(connection.port);
    expect(connection.status.state).toBe("waiting");

    // Sent during the handshake, it goes once the new game is ready
    const result = connection.send("say hi");
    await connection.settled();
    expect(connection.status).toEqual({
      state: "connected",
      edition: "bedrock",
    });
    expect((await result).ok).toBe(true);
    expect(second.requests).toEqual([
      expect.objectContaining({ commandLine: "say hi", binary: true }),
    ]);
  });

  it("settles after handshakeMs when the game doesn't answer the encryption request", async () => {
    const { connection } = await listen({ handshakeMs: 30 });
    await game(connection.port, { encrypt: false });
    expect(connection.status.state).toBe("waiting");
    await connection.settled();
    expect(connection.status).toEqual({
      state: "connected",
      edition: "bedrock",
    });
  });

  it("goes from one edition to the other when Java replaces Bedrock", async () => {
    const { connection, statuses } = await listen();
    await game(connection.port);
    await connected(connection);
    await game(connection.port, { protocols: [MINECRAFT_JAVA_PROTOCOL] });
    await vi.waitFor(() => expect(connection.status.edition).toBe("java"));

    expect(statuses).toEqual([
      { state: "waiting" },
      { state: "connected", edition: "bedrock" },
      { state: "connected", edition: "java" },
    ]);
  });

  it("drops a command for the other edition's game", async () => {
    const { connection } = await listen();
    const java = await game(connection.port, {
      protocols: [MINECRAFT_JAVA_PROTOCOL],
    });
    await connected(connection);

    expect(await connection.send("summon cow ~ ~ ~", "bedrock")).toEqual({
      command: "summon cow ~ ~ ~",
      ok: false,
      message: "Minecraft isn't connected.",
      key: "main.minecraft.notConnected",
      dropped: true,
    });
    expect((await connection.send("say hi", "java")).ok).toBe(true);
    expect(java.requests).toEqual([
      expect.objectContaining({ commandLine: "say hi" }),
    ]);
  });

  it("refuses connections that carry an Origin, as browsers send", async () => {
    const { connection } = await listen();
    const socket = new WebSocket(`ws://127.0.0.1:${connection.port}//`, {
      origin: "https://example.com",
    });
    sockets.push(socket);
    const [, response] = await once(socket, "unexpected-response");
    expect(response.statusCode).toBe(401);
    socket.on("error", () => {});
    expect(connection.status.state).toBe("waiting");
  });

  it("closes a socket that answers the handshake with a bad key", async () => {
    const { connection, statuses } = await listen();
    const socket = new WebSocket(`ws://127.0.0.1:${connection.port}//`, [
      WSENCRYPT,
    ]);
    sockets.push(socket);
    socket.on("message", (data: Buffer) => {
      const { header } = JSON.parse(data.toString("utf8"));
      socket.send(
        JSON.stringify({
          header: {
            requestId: header.requestId,
            messagePurpose: "commandResponse",
          },
          body: { publicKey: "AAAA" },
        }),
      );
    });

    await once(socket, "close");
    expect(connection.status).toEqual({ state: "waiting" });
    expect(statuses).toEqual([{ state: "waiting" }]);
  });

  it("ignores a frame that isn't JSON", async () => {
    const { connection, statuses } = await listen();
    const fake = await game(connection.port);
    await connected(connection);

    fake.socket.send("not json");

    expect((await connection.send("say hi")).ok).toBe(true);
    expect(statuses).toEqual([
      { state: "waiting" },
      { state: "connected", edition: "bedrock" },
    ]);
  });

  it("reports a port that's in use", async () => {
    // No host, like the game's port: on macOS a catch-all listen can share a
    // port with a 127.0.0.1 one.
    const server = createServer().listen(0);
    servers.push(server);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected a TCP server");
    const { port } = address;

    const connection = new MinecraftConnection(port);
    connections.push(connection);
    expect(await connection.setEnabled(true)).toBe(false);
    expect(connection.status).toEqual({
      state: "error",
      error: `Port ${port} is in use.`,
    });
  });

  it("drops the game and its commands when turned off, telling the game why", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port);
    await connected(connection);
    fake.reply = () => null;
    const port = connection.port;

    const result = connection.send("say hi");
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    const closed = once(fake.socket, "close");
    expect(await connection.setEnabled(false)).toBe(true);

    const [code, reason] = await closed;
    expect(code).toBe(1001);
    expect(String(reason)).toBe("Minecraft was turned off in Tokio.");
    expect(await result).toMatchObject({
      ok: false,
      message: "Minecraft disconnected.",
      dropped: true,
    });
    expect(connection.status).toEqual({ state: "off" });
    // The port is free again
    const server = createServer().listen(port);
    servers.push(server);
    await once(server, "listening");
  });

  it("closes with a reason within WebSocket's 123 bytes in every language", () => {
    for (const language of Object.keys(MESSAGES)) {
      for (const key of [
        "main.minecraft.replaced",
        "main.minecraft.turnedOff",
      ] as const) {
        const bytes = Buffer.byteLength(translate(language, key));
        expect(bytes, `${language} ${key}`).toBeLessThanOrEqual(123);
      }
    }
  });

  it("turns off at once when the game never answers the close", async () => {
    const { connection } = await listen();
    const fake = await game(connection.port, {
      protocols: [MINECRAFT_JAVA_PROTOCOL],
    });
    await connected(connection);
    // Reads nothing more, so it never answers the close frame
    tcpOf(fake.socket).pause();
    const port = connection.port;

    expect(await connection.setEnabled(false)).toBe(true);
    const server = createServer().listen(port);
    servers.push(server);
    await once(server, "listening");
  });

  it("listens again on its port when turned off and on", async () => {
    const port = await freePort();
    const connection = new MinecraftConnection(port);
    connections.push(connection);
    expect(await connection.setEnabled(true)).toBe(true);
    const fake = await game(port, { protocols: [MINECRAFT_JAVA_PROTOCOL] });
    await connected(connection);
    tcpOf(fake.socket).pause();

    expect(await connection.setEnabled(false)).toBe(true);
    expect(await connection.setEnabled(true)).toBe(true);
    expect(connection.status).toEqual({ state: "waiting" });
    await game(port, { protocols: [MINECRAFT_JAVA_PROTOCOL] });
    await connected(connection);
  });
});
