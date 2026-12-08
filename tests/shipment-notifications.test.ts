// Shipment notices against the real schema: free-only, English and Urdu, once, and never for held orders.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { planShipmentNotification, SHIPMENT_TEMPLATE_APPROVAL } from "../apps/api/src/postal-sync";
import { runShipmentNotifications } from "../apps/api/src/shipment-notifications";
import { evaluateFreeWhatsAppOutbound } from "../packages/core/src/free-messaging";
import { MetaWhatsAppProvider } from "../packages/core/src/provider";
import { d1Changes } from "./helpers/d1-changes";

const NOW = new Date("2026-12-08T10:00:00.000Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const evidence = {
  fep: { sourceType: "CTWA_AD", clickIdHash: "a".repeat(64), referralAt: ago(15), firstBusinessResponseAt: ago(14), expiryVerified: true, verifiedAt: ago(1), verifiedExpiresAt: ago(-6 * 24 * 60), expiryEvidenceRef: "synthetic" },
  pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", evidenceRef: "synthetic", observedAt: ago(1), verifiedAt: ago(1), validUntil: ago(-10), form: "FREEFORM" }
};

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };

function setup(language: "en" | "ur", state: Record<string, unknown> = { freeMessagingEvidence: evidence }) {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...(args as never[]))) } })
  });
  sqlite.exec("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES('c','Synthetic','1 S','Park','City','0','0','h','920000000000','2026-12-01','2026-12-01')");
  sqlite.exec("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES('o','FS-SYNTHETIC-1','c','X',1,0,250,250,'DISPATCHED','PENDING','2026-12-01','2026-12-01')");
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_at,created_at,updated_at) VALUES('w','920000000000','COMPLETE',?,?,?,?)").run(JSON.stringify({ language, ...state }), ago(5), ago(60), ago(5));
  sqlite.prepare("INSERT INTO postal_shipments(order_id,tracking_number,status,next_check_at) VALUES('o','VPL00000001','DELIVERED',?)").run(ago(3));
  sqlite.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES('k','o','DELIVERED','Delivered',?,?,'MANUAL')").run(ago(3), ago(3));
  const sent: string[] = [];
  const provider = {
    sendText: async (_to: string, body: string) => { sent.push(body); return { providerMessageId: `mock-${sent.length}` }; },
    sendImage: async () => { throw new Error("NOT_EXPECTED"); },
    sendTemplate: async () => { throw new Error("NOT_EXPECTED"); }
  };
  const run = () => runShipmentNotifications({ prepare: (sql: string) => statement(sql) } as unknown as D1Database, {} as R2Bucket, provider, NOW);
  return { sqlite, sent, run, provider };
}

describe("shipment notices", () => {
  it.each(["en", "ur"] as const)("sends one %s delivery notice with the article number and records it", async (language) => {
    const { sqlite, sent, run } = setup(language);
    expect((await run()).sent).toBe(1);
    expect((await run()).sent).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(language === "ur" ? "ٹریکنگ نمبر: VPL00000001" : "Tracking number: VPL00000001");
    expect(sqlite.prepare("SELECT kind,status FROM outbound_messages").all()).toEqual([{ kind: "SHIPMENT_NOTICE", status: "SENT" }]);
  });

  // A returning customer's order holds its own details; the chat identity stays on the first record.
  const returning = (sqlite: DatabaseSync, verified: boolean) => {
    sqlite.exec("UPDATE customers SET wa_id=NULL,whatsapp_number='920000000000',normalized_whatsapp_number='920000000000' WHERE id='c'");
    if (verified) sqlite.exec("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES('first','Synthetic','1 S','Park','City','0','1','h1','920000000000','2026-11-01','2026-11-01')");
  };

  it("reaches a returning customer in their own language", async () => {
    const { sqlite, sent, run } = setup("ur");
    returning(sqlite, true);
    expect((await run()).sent).toBe(1);
    expect(sent[0]).toContain("ٹریکنگ نمبر: VPL00000001");
  });

  it("never messages a number that no verified chat identity holds", async () => {
    const { sqlite, sent, run } = setup("en");
    returning(sqlite, false);
    expect((await run()).suppressed).toEqual({ RECIPIENT_UNKNOWN: 1 });
    expect(sent).toEqual([]);
  });

  it("sends nothing without verified free eligibility", async () => {
    const { sent, run } = setup("en", {});
    expect((await run()).suppressed).toEqual({ FREE_ELIGIBILITY_NOT_VERIFIED: 1 });
    expect(sent).toEqual([]);
  });

  it("never messages a held test order", async () => {
    const { sqlite, sent, run } = setup("en");
    sqlite.exec("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER' WHERE id='o'");
    expect((await run()).suppressed).toEqual({ RECIPIENT_UNKNOWN: 1 });
    expect(sent).toEqual([]);
  });

  it("does not repeat a send whose result is unknown", async () => {
    const { sqlite, run, provider } = setup("en");
    provider.sendText = async () => { throw new Error("TIMEOUT"); };
    expect((await run()).unknown).toBe(1);
    expect((await run()).sent).toBe(0);
    expect(sqlite.prepare("SELECT status FROM outbound_messages").all()).toEqual([{ status: "UNKNOWN_ACCEPTANCE" }]);
  });
});

describe("shipment notice reliability", () => {
  const addEvent = (sqlite: DatabaseSync, status: string, key: string) => sqlite.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES(?,'o',?,?,?,?,'MANUAL')").run(key, status, status, ago(2), ago(2));

  it("sends once when two runs overlap", async () => {
    const { sent, run } = setup("en");
    await Promise.all([run(), run()]);
    expect(sent).toHaveLength(1);
  });

  // The Admin writes the event first and the shipment status second; a cron run can fall between them.
  it("keeps a newer event for the next run when the shipment status has not caught up", async () => {
    const { sqlite, sent, run } = setup("en");
    sqlite.exec("DELETE FROM postal_events; UPDATE postal_shipments SET status='DISPATCHED'");
    addEvent(sqlite, "DISPATCHED", "dispatched");
    addEvent(sqlite, "DELIVERED", "delivered");
    await run();
    sqlite.exec("UPDATE postal_shipments SET status='DELIVERED'");
    await run();
    expect(sent.map((body) => body.split("\n")[0])).toEqual(["Order FS-SYNTHETIC-1 is dispatched.", "Order FS-SYNTHETIC-1 is marked delivered by the postal provider."]);
  });

  it("retries when the notice could not even be recorded, because nothing was sent", async () => {
    const { sqlite, sent, run } = setup("en");
    sqlite.exec("CREATE TRIGGER synthetic_busy BEFORE INSERT ON outbound_messages BEGIN SELECT RAISE(ABORT,'SQLITE_BUSY'); END");
    expect((await run()).failedBeforeSend).toBe(1);
    sqlite.exec("DROP TRIGGER synthetic_busy");
    expect((await run()).sent).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("reaches an eligible parcel behind many that may not be messaged", async () => {
    const { sqlite, sent, run } = setup("en");
    // Sorted before 'o' by order id, with older events: none of them has a known recipient.
    for (let index = 0; index < 60; index += 1) {
      const id = `a-${String(index).padStart(2, "0")}`;
      sqlite.prepare("INSERT INTO postal_shipments(order_id,tracking_number,status,next_check_at) VALUES(?,?,'DELIVERED',?)").run(id, `VPL1${String(index).padStart(7, "0")}`, ago(3));
      sqlite.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES(?,?,'DELIVERED','Delivered',?,?,'MANUAL')").run(id, id, ago(90), ago(90));
    }
    await run();
    expect(sent).toHaveLength(1);
  });
});

describe("approved Meta templates", () => {
  const file = JSON.parse(readFileSync("docs/release/meta-shipment-templates.json", "utf8")) as { category: string; templates: Array<{ name: string; params: string[]; example: string[]; en: string; ur: string }> };

  it("are Utility templates with matching English and Urdu parameters", () => {
    expect(file.category).toBe("UTILITY");
    for (const template of file.templates) {
      const expected = template.params.map((_, index) => `{{${index + 1}}}`);
      for (const body of [template.en, template.ur]) {
        expect(body.match(/\{\{\d+\}\}/g), template.name).toEqual(expected);
        expect(body, template.name).not.toMatch(/^\{\{|\}\}$/);
        expect(body.length).toBeLessThanOrEqual(1024);
      }
      expect(template.example).toHaveLength(template.params.length);
      expect(template.name).toMatch(/^[a-z0-9_]+$/);
    }
  });
});

describe("shipment message variants U03-U11", () => {
  const statuses = { LABEL_PREPARED: "U03", BOOKED: "U04", DISPATCHED: "U04", IN_TRANSIT: "U05", AT_DESTINATION: "U06", OUT_FOR_DELIVERY: "U07", DELIVERY_ATTEMPTED: "U08", AVAILABLE_FOR_COLLECTION: "U09", DELIVERED: "U10", RETURNED: "U11" } as const;

  it.each(Object.entries(statuses))("%s has English and Urdu text with the order and article number", (status, id) => {
    const plan = (locale: "en" | "ur") => planShipmentNotification({ orderNumber: "FS-SYNTHETIC-1", locale, currentStatus: status as keyof typeof statuses, trackingNumber: "VPL00000001", freeSendEligible: true, optedOut: false, events: [{ dedupeKey: "k", status: status as keyof typeof statuses, notified: false }] });
    const [en, ur] = [plan("en"), plan("ur")];
    if (!en.send || !ur.send) throw new Error("NOT_PLANNED");
    expect([en.templateId, ur.templateId]).toEqual([id, id]);
    for (const text of [en.text, ur.text]) { expect(text).toContain("FS-SYNTHETIC-1"); expect(text).toContain("VPL00000001"); expect(text).not.toContain("Rs."); }
    expect(ur.text).toMatch(/[؀-ۿ]/);
    expect(en.text).not.toMatch(/[؀-ۿ]/);
    for (const text of [en.text, ur.text]) expect(text.includes("https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=VPL00000001")).toBe(status !== "LABEL_PREPARED");
  });

  it.each(["GFS-VPL00000001", "NOT-AN-ARTICLE"])("never builds a direct link from %s", (trackingNumber) => {
    const plan = planShipmentNotification({ orderNumber: "FS-SYNTHETIC-1", locale: "en", currentStatus: "DISPATCHED", trackingNumber, freeSendEligible: true, optedOut: false, events: [{ dedupeKey: "k", status: "DISPATCHED", notified: false }] });
    if (!plan.send) throw new Error("NOT_PLANNED");
    expect(plan.text).toContain("https://ep.gov.pk/track.asp");
    expect(plan.text).not.toContain("ArticleIDz");
  });
});

describe("approved Utility templates outside the 24-hour window", () => {
  const day = 24 * 60;
  // A click-to-WhatsApp free window that is still open two days after the customer's last message.
  const fepOnly = {
    fep: { ...evidence.fep, referralAt: ago(2 * day + 15), firstBusinessResponseAt: ago(2 * day + 14), verifiedAt: ago(2 * day), verifiedExpiresAt: ago(-4 * day) },
    pricing: { ...evidence.pricing, observedAt: ago(2 * day), verifiedAt: ago(2 * day), validUntil: ago(-4 * day) }
  };
  const label = new Uint8Array([255, 216, 255, 1, 2, 3]);

  async function outside(language: "en" | "ur", options: { status?: string; evidence?: unknown; enabled?: boolean; cod?: number; design?: string; tracking?: string } = {}) {
    const { sqlite } = setup(language, { freeMessagingEvidence: options.evidence ?? fepOnly });
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=?").run(ago(2 * day));
    const status = options.status ?? "DELIVERED", tracking = options.tracking ?? "VPL00000001";
    sqlite.prepare("UPDATE postal_shipments SET status=?,tracking_number=?").run(status, tracking);
    sqlite.prepare("UPDATE postal_events SET status=?").run(status);
    if (options.cod) sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,created_at,updated_at) VALUES('o',?,125,?,0,'2026-12-01','2026-12-01')").run(options.cod - 125, options.cod);
    const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", label))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const audit = (action: string, metadata: unknown) => sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'ADMIN','a','ORDER','o','x',?,?)").run(action, action, JSON.stringify(metadata), ago(10));
    audit("ORDER_TRACKING_ASSIGNED", { trackingNumber: tracking });
    audit("ORDER_LABEL_MEDIA_STORED", { sha256, design: options.design ?? "GFS-CUSTOMER-LABEL-001", trackingNumber: tracking });
    const sent: unknown[][] = [];
    const refuse = async () => { throw new Error("FREEFORM_OUTSIDE_WINDOW"); };
    const provider = { sendText: refuse, sendImage: refuse, sendTemplate: async (...args: unknown[]) => { sent.push(args); return { providerMessageId: "mock-template" }; } };
    const bucket = { get: async () => ({ arrayBuffer: async () => label.slice().buffer }) } as unknown as R2Bucket;
    const statement = (sql: string, args: unknown[] = []): Statement => ({
      bind: (...next) => statement(sql, next),
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
      run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...(args as never[]))) } })
    });
    const run = () => runShipmentNotifications({ prepare: (sql: string) => statement(sql) } as unknown as D1Database, bucket, provider, NOW, { templatesEnabled: options.enabled ?? true });
    return { sqlite, sent, run, provider };
  }

  const register = JSON.parse(readFileSync("docs/release/meta-shipment-templates.json", "utf8")) as { templates: Array<{ name: string; event: string; header?: string; params: string[] }> };
  const cases = register.templates.flatMap((template) => (["en", "ur"] as const).map((language) => [template.name, language, template] as const));

  it.each(cases)("sends %s in %s once, with the approved parameters", async (name, language, template) => {
    const { sent, run } = await outside(language, { status: template.event, ...(template.params.includes("codTotalPkr") ? { cod: 625 } : {}) });
    expect((await run()).sent).toBe(1);
    expect((await run()).sent).toBe(0);
    const [to, sentName, parameters, sentLanguage, buttons, image] = sent[0]!;
    expect([to, sentName, sentLanguage, buttons]).toEqual(["920000000000", name, language, []]);
    expect(parameters).toEqual(["FS-SYNTHETIC-1", "VPL00000001", ...(template.params.includes("codTotalPkr") ? ["625"] : [])]);
    expect(Boolean(image)).toBe(template.header === "IMAGE");
  });

  it("stays inside the 24-hour restriction while the switch is off", async () => {
    const { sent, run } = await outside("en", { enabled: false });
    expect((await run()).suppressed).toEqual({ FREE_ELIGIBILITY_NOT_VERIFIED: 1 });
    expect(sent).toEqual([]);
  });

  it.each([["no free entry point", {}], ["an ended free entry point", { ...fepOnly, fep: { ...fepOnly.fep, verifiedExpiresAt: ago(1) } }]])("sends no billed template with %s", async (_name, proof) => {
    const { sent, run } = await outside("en", { evidence: proof });
    expect((await run()).suppressed).toEqual({ FREE_ELIGIBILITY_NOT_VERIFIED: 1 });
    expect(sent).toEqual([]);
  });

  it("has no template for an in-transit update", async () => {
    const { sent, run } = await outside("en", { status: "IN_TRANSIT" });
    expect((await run()).suppressed).toEqual({ NO_APPROVED_TEMPLATE: 1 });
    expect(sent).toEqual([]);
  });

  it("never states an internal reference as a tracking number", async () => {
    const { sent, run } = await outside("en", { tracking: "GFS-VPL00000001" });
    expect((await run()).suppressed).toEqual({ TRACKING_NUMBER_UNAVAILABLE: 1 });
    expect(sent).toEqual([]);
  });

  it("never sends an internal parcel label as the template picture", async () => {
    const { sent, run } = await outside("en", { status: "LABEL_PREPARED", design: "ADMIN-PARCEL-LABEL" });
    expect((await run()).suppressed).toEqual({ LABEL_MEDIA_UNAVAILABLE: 1 });
    expect(sent).toEqual([]);
  });

  it("does not repeat or fall back after an unknown template result", async () => {
    const { sqlite, run, provider } = await outside("en");
    provider.sendTemplate = async () => { throw new Error("TIMEOUT"); };
    expect((await run()).unknown).toBe(1);
    expect((await run()).sent).toBe(0);
    expect(sqlite.prepare("SELECT status FROM outbound_messages").all()).toEqual([{ status: "UNKNOWN_ACCEPTANCE" }]);
  });

  it("stops after the approval review date", async () => {
    const { sqlite } = await outside("en");
    const proof = JSON.parse((sqlite.prepare("SELECT state_data FROM whatsapp_conversations").get() as { state_data: string }).state_data);
    expect(Date.parse(SHIPMENT_TEMPLATE_APPROVAL.validUntil)).toBeGreaterThan(NOW.getTime());
    const decision = evaluateFreeWhatsAppOutbound({ now: new Date(SHIPMENT_TEMPLATE_APPROVAL.validUntil), lastInboundAt: null, form: "TEMPLATE", category: "UTILITY", locale: "en", templateId: SHIPMENT_TEMPLATE_APPROVAL.id, evidence: { ...proof.freeMessagingEvidence, pricing: { ...proof.freeMessagingEvidence.pricing, validUntil: "2028-01-01T00:00:00.000Z" }, template: { approved: true, locale: "en", category: "UTILITY", ...SHIPMENT_TEMPLATE_APPROVAL } } });
    expect(decision).toEqual({ eligible: false, reason: "TEMPLATE_APPROVAL_STALE" });
  });
});

describe("template with a picture header on the Cloud API", () => {
  it("uploads the picture once and names it in the header component", async () => {
    const posted: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal("fetch", async (url: string, init: { body: unknown }) => {
      posted.push({ url, body: typeof init.body === "string" ? JSON.parse(init.body) : "FORM" });
      return new Response(JSON.stringify(url.endsWith("/media") ? { id: "media-1" } : { messages: [{ id: "wamid.synthetic" }] }), { status: 200 });
    });
    const provider = new MetaWhatsAppProvider({ enabled: true, graphVersion: "v26.0", phoneNumberId: "0", accessToken: "synthetic" });
    await provider.sendTemplate("920000000000", "gfs_shipment_label", ["FS-SYNTHETIC-1", "VPL00000001"], "ur", [], { body: new Uint8Array([255, 216, 255]).buffer, mimeType: "image/jpeg" });
    vi.unstubAllGlobals();
    expect(posted.map((call) => call.url.split("/").pop())).toEqual(["media", "messages"]);
    expect((posted[1]!.body as { template: unknown }).template).toEqual({ name: "gfs_shipment_label", language: { policy: "deterministic", code: "ur" }, components: [
      { type: "header", parameters: [{ type: "image", image: { id: "media-1" } }] },
      { type: "body", parameters: [{ type: "text", text: "FS-SYNTHETIC-1" }, { type: "text", text: "VPL00000001" }] }
    ] });
  });
});
