import react from "@vitejs/plugin-react";
import { readFileSync } from "fs";
import { resolve } from "path";
import { defineConfig } from "vitest/config";
import { inlineScript } from "./electron.vite.config";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

// CI's Macs run the suite several times slower than any other machine, and
// now and then a test there outlasted 15 s that takes 1 s here
const slowMac = !!process.env.CI && process.platform === "darwin";

// Each project has its own aliases: both map "@", and a merged map would keep
// the main process's "@" ahead of the renderer's "@/ui".
export default defineConfig({
  test: {
    restoreMocks: true,
    unstubGlobals: true,
    // The slowest tests, like the ones that render the whole app, outlast the 5s default on a busy
    // machine. A test's own limit only makes sense above this one
    testTimeout: slowMac ? 60_000 : 15_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.d.ts", "src/music/vite.config.ts"],
      reporter: ["text-summary", "html"],
    },
    projects: [
      {
        extends: true,
        // The served pages' ?script imports, as main builds them
        plugins: [inlineScript()],
        resolve: {
          // Same aliases as the main process in electron.vite.config.ts
          alias: {
            "@test": resolve("test/main"),
            "@/common": resolve("src/common"),
            "@": resolve("src/main"),
          },
        },
        test: {
          name: "main",
          environment: "node",
          include: [
            "src/main/**/*.test.ts",
            "src/common/**/*.test.ts",
            "src/preload/**/*.test.ts",
            "scripts/**/*.test.js",
          ],
          setupFiles: ["test/setup.ts"],
        },
      },
      {
        extends: true,
        plugins: [react()],
        resolve: {
          // Same aliases as the renderer in electron.vite.config.ts
          alias: {
            "@test": resolve("test/renderer"),
            "@renderer": resolve("src/renderer/src"),
            "@/common": resolve("src/common"),
            "@/ui": resolve("src/ui"),
            "@": resolve("src/renderer/src"),
          },
        },
        define: {
          __APP_VERSION__: JSON.stringify(version),
        },
        test: {
          name: "renderer",
          environment: "jsdom",
          // One jsdom per worker instead of per file, which cost about 40%
          // of the renderer's time. Each file still gets its own realm: see
          // test/renderer/setup.ts for structuredClone.
          pool: "vmThreads",
          include: ["src/{renderer,ui,music}/**/*.test.{ts,tsx}"],
          setupFiles: ["test/renderer/setup.ts"],
        },
      },
    ],
  },
});
