/**
 * GFS-WEB-004: the unmodified Admin app behind a password gate, for the SeedExpress sandbox only.
 *
 * Production Admin trusts the identity header Cloudflare Access sets. This Worker has no Access in front of it, so it
 * discards every client-supplied Access header and sets the synthetic identity itself, only after the password matches.
 * It refuses to serve unless it is explicitly marked as the sandbox.
 */
import admin from "../src/index";

type Env = { SANDBOX_PASSWORD?: string; DEPLOYMENT_STATE?: string; ADMIN_EMAIL?: string };

const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
    const url = new URL(request.url);
    const password = env.SANDBOX_PASSWORD ?? "";
    if (url.protocol !== "https:") return new Response("HTTPS required", { status: 403, headers });
    if (env.DEPLOYMENT_STATE !== "SEEDEXPRESS_SANDBOX" || !env.ADMIN_EMAIL?.endsWith(".invalid") || password.length < 16) return new Response("Sandbox not configured", { status: 503, headers });
    const [given, expected] = await Promise.all([digest(request.headers.get("authorization") ?? ""), digest(`Basic ${btoa(`staging:${password}`)}`)]);
    let diff = 0;
    for (let i = 0; i < 32; i += 1) diff |= given[i] ^ expected[i];
    if (diff !== 0) return new Response("Sandbox access required", { status: 401, headers: { ...headers, "www-authenticate": 'Basic realm="SeedExpress sandbox Admin", charset="UTF-8"' } });
    const forwarded = new Request(request);
    for (const name of [...forwarded.headers.keys()]) if (name.startsWith("cf-access-") || name === "authorization") forwarded.headers.delete(name);
    forwarded.headers.set("cf-access-authenticated-user-email", env.ADMIN_EMAIL);
    return admin.fetch(forwarded, env as never, ctx);
  },
};
