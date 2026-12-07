import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("fep-005 encrypted backup target", () => {
  it("pins only the authorized empty database without Worker bindings", () => {
    const config = JSON.parse(readFileSync("apps/api/wrangler.d1-restore-fep-005.jsonc", "utf8"));
    expect(config).toMatchObject({ name: "gfs-d1-restore-fep-005", account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2" });
    for (const binding of ["main", "d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services"]) expect(config[binding]).toBeUndefined();
    const launcher = readFileSync("scripts/run-gfs-d1-encrypted-backup.mjs", "utf8");
    const vault = readFileSync("scripts/gfs-d1-encrypted-vault.mjs", "utf8");
    expect(launcher).toContain('"getfreeseeds-v2-restore-fep-005"');
    expect(launcher).toContain('id: "0bebded0-ade3-4bc1-b575-94e6fabbfbba"');
    expect(launcher).toContain('"--target-fep-005"');
    expect(vault).toContain('["getfreeseeds-v2-restore-fep-005", "0bebded0-ade3-4bc1-b575-94e6fabbfbba"]');
  });
});
