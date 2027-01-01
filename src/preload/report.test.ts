import { REPORT_LOGS } from "@/common/util";
import { contextBridge, ipcRenderer } from "@test/electron";
import { expect, it } from "vitest";

const isBridge = (value: unknown): value is { logs: () => Promise<unknown> } =>
  typeof value === "object" &&
  value !== null &&
  "logs" in value &&
  typeof value.logs === "function";

it("gives the website's page Tokio's logs, and nothing else", async () => {
  ipcRenderer.invoke.mockResolvedValue("a line");

  await import("./report");

  const [[key, bridge], ...others] = contextBridge.exposeInMainWorld.mock.calls;
  expect([key, others]).toEqual(["tokio", []]);
  if (!isBridge(bridge)) throw new Error("The logs weren't exposed.");
  expect(Object.keys(bridge)).toEqual(["logs"]);
  await expect(bridge.logs()).resolves.toBe("a line");
  expect(ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(REPORT_LOGS);
});
