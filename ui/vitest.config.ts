import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the UI's pure logic (src/lib). No component tests, so no DOM environment.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
