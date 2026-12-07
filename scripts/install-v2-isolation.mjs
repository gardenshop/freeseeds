// Gives this GFS-NEXT-V2 worktree its own deliberately invalid Cloudflare credential. Wrangler
// prefers it over the machine login, so remote commands run from here are refused by Cloudflare.
// Run once per checkout: node scripts/install-v2-isolation.mjs   (the .env file stays untracked)
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const marker = "CLOUDFLARE_API_TOKEN=gfs-next-v2-has-no-production-access";
const lines = [marker, "CLOUDFLARE_ACCOUNT_ID=00000000000000000000000000000000", ""].join("\n");
// Wrangler reads .env from the folder it is run in.
for (const path of [".env", "apps/api/.env", "apps/admin/.env"]) {
  if (!existsSync(path)) writeFileSync(path, lines);
  else if (!readFileSync(path, "utf8").includes(marker)) throw new Error("ENV_FILE_EXISTS_WITHOUT_ISOLATION_MARKER");
}
console.log("V2_ISOLATED");
