// GFS-RUNTIME-ACCEPTANCE-001, local only. Runs the real API with every outbound request answered here;
// anything else is refused, so the runtime test cannot reach Meta or any other service.
import app from "../../apps/api/src/index";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "graph.facebook.com") {
    // A template send is named in its synthetic message id, so the harness can tell it from free-form text.
    const message = url.pathname.endsWith("/messages") && typeof init?.body === "string" ? JSON.parse(init.body) as { template?: { name: string; language: { code: string } } } : undefined;
    const kind = message?.template ? `template.${message.template.name}.${message.template.language.code}.` : "";
    if (url.pathname.endsWith("/messages")) return Response.json({ messages: [{ id: `wamid.synthetic.${kind}${crypto.randomUUID()}` }] });
    if (url.pathname.endsWith("/media")) return Response.json({ id: `synthetic-media-${crypto.randomUUID()}` });
    return Response.json({ url: "https://synthetic-media.invalid/receipt.png", mime_type: "image/png", file_size: png.byteLength });
  }
  if (url.hostname === "synthetic-media.invalid") return new Response(png, { headers: { "content-type": "image/png" } });
  throw new Error("RUNTIME_ACCEPTANCE_NETWORK_FORBIDDEN");
}) as typeof fetch;

export default app;
