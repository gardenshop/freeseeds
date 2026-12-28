import path from "node:path";
import { defineConfig } from "vitest/config";

const root = process.env.PARITY_ROOT ?? ".";
export default defineConfig({
  resolve: { alias: {
    "@gfs/core": path.resolve(root, "packages/core/src/index.ts"),
    "@side/api": process.env.PARITY_SIDE === "coex" ? path.resolve("scripts/coex/api-coex.ts") : path.resolve(root, "apps/api/src/index.ts"),
    "@side/label": path.resolve(root, "apps/api/src/label-render.ts")
  } },
  test: { environment: "node", include: ["scripts/coex/flow-parity/journeys.parity.ts"], testTimeout: 900000 }
});
