// Release candidate manifest, built from an exported commit only. Builds locally and contacts nothing.
//   node scripts/gfs-v2-candidate-manifest.mjs <commit>   write docs/release/GFS-NEXT-V2-candidate.manifest.json
//   node scripts/gfs-v2-candidate-manifest.mjs --verify   rebuild the recorded commit and compare every hash
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
// GFS_REPLACES (JSON) records the exact live versions a later candidate replaces; without it the stage 1 default is written.
// GFS_MANIFEST names a later candidate that replaces the released stage 1; the default records stage 1 itself.
const later = process.env.GFS_MANIFEST;
const target = join(repository, "docs", "release", later ?? "GFS-NEXT-V2-candidate.manifest.json");
const verify = process.argv[2] === "--verify";
const recorded = verify ? JSON.parse(readFileSync(target, "utf8")) : undefined;
const ref = verify ? recorded.commit : process.argv[2];
if (!ref) throw new Error("COMMIT_REQUIRED");
const commit = execFileSync("git", ["rev-parse", `${ref}^{commit}`], { cwd: repository, encoding: "utf8" }).trim();

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
// Line endings differ between checkouts, so text files are hashed with LF.
const textHash = (value) => sha256(value.replaceAll("\r\n", "\n"));
const work = mkdtempSync(join(tmpdir(), "gfs-v2-candidate-"));
const source = join(work, "source");
const modules = join(source, "node_modules");
try {
  execFileSync("git", ["archive", "--prefix=source/", "-o", join(work, "source.tar"), commit], { cwd: repository });
  execFileSync("tar", ["-xf", "source.tar"], { cwd: work });
  symlinkSync(require.resolve("hono").replace(/([\\/]node_modules)[\\/]hono[\\/].*$/, "$1"), modules, "junction");
  const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");
  const bundle = (app) => {
    const out = join(work, `bundle-${app}`);
    execFileSync(process.execPath, [wrangler, "deploy", "--dry-run", "--config", `apps/${app}/wrangler.v2-local.jsonc`, "--outdir", out], { cwd: source, stdio: "pipe", env: { ...process.env, CI: "1" } });
    return sha256(readFileSync(join(out, "index.js")));
  };
  const read = (path) => readFileSync(join(source, path), "utf8");
  // The release commit removes the build block and nothing else; this is the configuration that may be deployed.
  const releaseConfig = (app) => textHash(read(`apps/${app}/wrangler.production.jsonc`).split(/\r?\n/).filter((line) => !line.trimStart().startsWith("\"build\":")).join("\n"));
  const migrations = Object.fromEntries(readdirSync(join(source, "migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name) && name.slice(0, 4) > "0053").sort().map((name) => [name, textHash(read(`migrations/${name}`))]));
  const manifest = {
    candidate: "GFS-NEXT-V2",
    status: "NOT APPROVED - no deployment without the owner's approval of this commit and scope",
    commit,
    tree: execFileSync("git", ["rev-parse", `${commit}^{tree}`], { cwd: repository, encoding: "utf8" }).trim(),
    bundles: { api: bundle("api"), admin: bundle("admin") },
    releaseConfigSha256: { api: releaseConfig("api"), admin: releaseConfig("admin") },
    migrations,
    packageLockSha256: textHash(read("package-lock.json")),
    replaces: process.env.GFS_REPLACES ? JSON.parse(process.env.GFS_REPLACES) : later
      ? { release: "GFS-V2-STAGE1", api: "128c4373-3b84-4071-8f54-d830b8434697", admin: "785633c4-db69-4c9f-beda-813d79b2d58d", schema: "0060" }
      : { release: "GFS-STABLE-V1.1", api: "2af4c35e-839e-4102-98fe-97a6d374cf3e", admin: "670d1150-999a-4bfb-b4e6-0d4f03362137", schema: "0053" }
  };
  if (!verify) {
    writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`CANDIDATE_MANIFEST_WRITTEN commit=${commit} api=${manifest.bundles.api} admin=${manifest.bundles.admin}`);
  } else if (JSON.stringify(manifest) === JSON.stringify(recorded)) {
    console.log(`CANDIDATE_VERIFIED commit=${commit}`);
  } else {
    console.error(`CANDIDATE_MISMATCH ${Object.keys(manifest).filter((key) => JSON.stringify(manifest[key]) !== JSON.stringify(recorded[key])).join(",")}`);
    process.exitCode = 1;
  }
} finally {
  try { unlinkSync(modules); } catch { /* the link was not created */ }
  rmSync(work, { recursive: true, force: true });
}
