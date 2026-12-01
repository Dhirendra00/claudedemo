import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Unit tests never connect to the database: an unmocked `@/db` import loads a module that throws.
      { find: /^@\/db$/, replacement: src("test/db-guard.ts") },
      { find: "@", replacement: src("") },
      // `server-only` throws outside a React Server build; tests run server modules directly.
      {
        find: "server-only",
        replacement: fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
