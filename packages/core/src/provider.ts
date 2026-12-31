import { localizeOutboundCurrency, localizeUrduCurrency } from "./currency";
export type InboundEvent = { id: string; from: string; kind: "text" | "interactive" | "flow" | "media" | "unsupported"; payload: unknown; providerTimestamp?: string; contextMessageId?: string; referral?: { ctwaClid?: string; sourceId?: string; sourceType?: string; sourceUrl?: string; headline?: string; body?: string; platform?: string } };
export type MediaResult = { mimeType: string; size: number; body: ArrayBuffer; mediaId: string };
export type OutboundImage = { body: ArrayBuffer; mimeType: "image/jpeg" | "image/png" | "video/mp4"; filename?: string };
export type InteractiveButton = { id: string; title: string };
/** A recorded voice message: mono OGG/Opus, 512 KB or smaller. */
export type OutboundAudio = { body: ArrayBuffer; mimeType: "audio/ogg"; filename?: string };
export type TemplateLanguageCode = "en_US" | "en" | "ur";

export type WhatsAppOutboundGuard = {
  assertRecipient(to: string): void;
  send<T>(to: string, payload: unknown, performSend: () => Promise<T>, providerMessageId?: (result: T) => string | undefined): Promise<T>;
};

export interface WhatsAppProvider {
  verifyWebhook(challenge: string, verifyToken: string, configuredToken?: string): string | null;
  validateSignature(rawBody: ArrayBuffer, signature: string | null, appSecret?: string): Promise<boolean>;
  parseInboundEvent(payload: unknown): InboundEvent[];
  sendText(to: string, body: string): Promise<{ providerMessageId: string }>;
  sendImage(to: string, body: string, image: OutboundImage): Promise<{ providerMessageId: string }>;
  sendInteractive(to: string, body: string, buttons: InteractiveButton[], image?: OutboundImage): Promise<{ providerMessageId: string }>;
  sendAudio(to: string, audio: OutboundAudio): Promise<{ providerMessageId: string }>;
  sendList(to: string, body: string, buttonText: string, rows: Array<{ id: string; title: string; description?: string }>, image?: OutboundImage): Promise<{ providerMessageId: string }>;
  sendTemplate(to: string, template: string, parameters: string[], languageCode?: TemplateLanguageCode, quickReplyPayloads?: string[], headerImage?: OutboundImage): Promise<{ providerMessageId: string }>;
  sendFlow(to: string, flowId: string, flowToken: string, message?: { body: string; cta: string; image?: OutboundImage }): Promise<{ providerMessageId: string }>;
  sendPaymentInstructions(to: string, body: string, qr?: { body: ArrayBuffer; mimeType: string }): Promise<{ providerMessageId: string }>;
  sendPaymentQr(to: string, qr: { body: ArrayBuffer; mimeType: string; caption?: string }): Promise<{ providerMessageId: string }>;
  sendConfirmation(to: string, body: string): Promise<{ providerMessageId: string }>;
  downloadMedia(mediaId: string): Promise<MediaResult>;
}

export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly sent: Array<{ to: string; kind: string; body: string }> = [];
  verifyWebhook(challenge: string, verifyToken: string, configuredToken?: string): string | null { return configuredToken && verifyToken === configuredToken ? challenge : null; }
  async validateSignature(): Promise<boolean> { return true; }
  parseInboundEvent(payload: unknown): InboundEvent[] { return Array.isArray(payload) ? payload as InboundEvent[] : []; }
  async sendText(to: string, body: string) { this.sent.push({ to, kind: "text", body }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendImage(to: string, body: string, _image: OutboundImage) { this.sent.push({ to, kind: "image", body }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendInteractive(to: string, body: string, _buttons: InteractiveButton[] = [], image?: OutboundImage) { this.sent.push({ to, kind: image ? "interactive-image" : "interactive", body }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendList(to: string, body: string, _buttonText: string, _rows: Array<{ id: string; title: string; description?: string }>, image?: OutboundImage) { this.sent.push({ to, kind: image ? "list-image" : "list", body }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendTemplate(to: string, template: string, _parameters: string[] = [], languageCode: TemplateLanguageCode = "en_US", _quickReplyPayloads: string[] = [], headerImage?: OutboundImage) { this.sent.push({ to, kind: `${headerImage ? "template-image" : "template"}:${languageCode}`, body: template }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendFlow(to: string, flowId: string, _flowToken: string) { this.sent.push({ to, kind: "flow", body: flowId }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendPaymentInstructions(to: string, body: string, qr?: { body: ArrayBuffer; mimeType: string }) { const text = await this.sendText(to, body); return qr ? this.sendPaymentQr(to, qr) : text; }
  async sendPaymentQr(to: string, _qr: { body: ArrayBuffer; mimeType: string }) { this.sent.push({ to, kind: "payment-qr", body: "Payment QR" }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendAudio(to: string, _audio: OutboundAudio) { this.sent.push({ to, kind: "audio", body: "" }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async sendConfirmation(to: string, body: string) { this.sent.push({ to, kind: "confirmation", body }); return { providerMessageId: `mock_${this.sent.length}` }; }
  async downloadMedia(mediaId: string): Promise<MediaResult> { return { mediaId, mimeType: "image/png", size: 4, body: new Uint8Array([137, 80, 78, 71]).buffer }; }
}

export type MetaWhatsAppConfig = { enabled: boolean; graphVersion: string; phoneNumberId?: string; accessToken?: string; verifyToken?: string; appSecret?: string; outboundGuard?: WhatsAppOutboundGuard };

export class MetaWhatsAppProvider implements WhatsAppProvider {
  constructor(private readonly config: MetaWhatsAppConfig) {}

  private requireEnabled(): void {
    if (!this.config.enabled) throw new Error("META_PROVIDER_DISABLED_UNTIL_WHATSAPP_ONBOARDING");
    if (!this.config.phoneNumberId || !this.config.accessToken) throw new Error("META_PROVIDER_REQUIRES_LIVE_CONFIGURATION");
  }

  verifyWebhook(challenge: string, verifyToken: string, configuredToken = this.config.verifyToken): string | null {
    return configuredToken && verifyToken === configuredToken ? challenge : null;
  }

  async validateSignature(rawBody: ArrayBuffer, signature: string | null, appSecret = this.config.appSecret): Promise<boolean> {
    if (!signature || !appSecret) return false;
    const [scheme, supplied] = signature.split("=", 2);
    if (scheme !== "sha256" || !supplied) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, rawBody));
    const expected = [...digest].map((value) => value.toString(16).padStart(2, "0")).join("");
    return constantTimeEqual(expected, supplied);
  }

  parseInboundEvent(payload: unknown): InboundEvent[] {
    const root = payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: Array<{ id?: string; from?: string; type?: string; timestamp?: string | number; text?: { body?: string }; image?: { id?: string; mime_type?: string }; document?: { id?: string; mime_type?: string }; context?: { id?: string }; interactive?: { nfm_reply?: unknown }; referral?: Record<string, string> }> } }> }> };
    const result: InboundEvent[] = [];
    for (const entry of root.entry ?? []) for (const change of entry.changes ?? []) for (const message of change.value?.messages ?? []) {
      if (!message.id || !message.from) continue;
      const kind = message.image || message.document || message.type === "image" || message.type === "document" ? "media" : message.interactive?.nfm_reply ? "flow" : message.type === "interactive" ? "interactive" : message.type === "text" || (!message.type && message.text) ? "text" : "unsupported";
      const referral = message.referral ? {
        ctwaClid: message.referral.ctwa_clid,
        sourceId: message.referral.source_id,
        sourceType: message.referral.source_type,
        sourceUrl: message.referral.source_url,
        headline: message.referral.headline,
        body: message.referral.body
      } : undefined;
      const providerTimestamp=normalizeMetaTimestamp(message.timestamp);
      const contextMessageId=typeof message.context?.id==="string"&&message.context.id.length>0&&message.context.id.length<=256?message.context.id:undefined;
      result.push({ id: message.id, from: message.from, kind, payload: message, ...(providerTimestamp?{providerTimestamp}:{}), ...(contextMessageId?{contextMessageId}:{}), ...(referral ? { referral } : {}) });
    }
    return result;
  }

  async sendText(to: string, body: string) { this.assertRecipient(to); return this.send({ messaging_product: "whatsapp", to, type: "text", text: { body } }); }
  async sendImage(to: string, body: string, image: OutboundImage) {
    const caption = body.slice(0, 1024);
    const identity = { messaging_product: "whatsapp", to, type: "image", image: { caption, mimeType: image.mimeType, filename: image.filename, sha256: await this.imageFingerprint(image) } };
    return this.sendWithGuard(to, identity, async () => {
      const id = await this.uploadMedia(image);
      return this.performSend({ messaging_product: "whatsapp", to, type: "image", image: { id, caption } });
    });
  }
  async sendInteractive(to: string, body: string, buttons: InteractiveButton[], image?: OutboundImage) {
    this.assertRecipient(to);
    const replies = buttons.slice(0, 3).map((button) => ({ type: "reply", reply: button }));
    const imageHash = image ? await this.imageFingerprint(image) : undefined;
    const identity = { messaging_product: "whatsapp", to, type: "interactive", interactive: { type: "button", ...(imageHash ? { header: { type: image!.mimeType === "video/mp4" ? "video" : "image", sha256: imageHash } } : {}), body: { text: body }, action: { buttons: replies } } };
    return this.sendWithGuard(to, identity, async () => {
      const media = image ? { id: await this.uploadMedia(image) } : undefined;
      const header = !media ? undefined : image!.mimeType === "video/mp4" ? { type: "video", video: media } : { type: "image", image: media };
      const interactive = { type: "button", ...(header ? { header } : {}), body: { text: body }, action: { buttons: replies } };
      return this.performSend({ messaging_product: "whatsapp", to, type: "interactive", interactive });
    });
  }
  // WhatsApp allows only a text header on a list message: an image there makes Meta refuse the whole reply
  // (error 131009). The image argument is accepted and ignored, so a published picture can never block a list.
  async sendList(to: string, body: string, buttonText: string, rows: Array<{ id: string; title: string; description?: string }>, _image?: OutboundImage) {
    this.assertRecipient(to);
    const payload = { messaging_product: "whatsapp", to, type: "interactive", interactive: { type: "list", body: { text: body }, action: { button: buttonText, sections: [{ title: buttonText, rows: rows.slice(0, 10) }] } } };
    return this.sendWithGuard(to, payload, () => this.performSend(payload));
  }
  async sendTemplate(to: string, template: string, parameters: string[], languageCode: TemplateLanguageCode = "en_US", quickReplyPayloads: string[] = [], headerImage?: OutboundImage) {
    const components: Array<Record<string, unknown>> = [];
    if (parameters.length) components.push({ type: "body", parameters: parameters.map((text) => ({ type: "text", text })) });
    for (const [index, payload] of quickReplyPayloads.slice(0, 3).entries()) {
      components.push({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload }] });
    }
    const message = (parts: Array<Record<string, unknown>>) => ({ messaging_product: "whatsapp", to, type: "template", template: { name: template, language: { policy: "deterministic", code: languageCode }, components: parts.length ? parts : undefined } });
    if (!headerImage) return this.send(message(components));
    const header = (image: Record<string, string>) => ({ type: "header", parameters: [{ type: "image", image }] });
    const identity = message([header({ sha256: await this.imageFingerprint(headerImage) }), ...components]);
    return this.sendWithGuard(to, identity, async () => this.performSend(message([header({ id: await this.uploadMedia(headerImage) }), ...components])));
  }
  async sendFlow(to: string, flowId: string, flowToken: string, message?: { body: string; cta: string; image?: OutboundImage }) {
    this.assertRecipient(to);
    const image = message?.image;
    const payload = (header?: Record<string, unknown>) => ({
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "flow",
        ...(header ? { header } : {}),
        body: { text: message?.body ?? "Get Free Seeds" },
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_id: flowId,
            flow_token: flowToken,
            flow_cta: message?.cta ?? "Get Free Seeds",
            flow_action: "data_exchange",
            mode: "published"
          }
        }
      }
    });
    if (!image) return this.send(payload());
    const kind = image.mimeType === "video/mp4" ? "video" : "image";
    const identity = payload({ type: kind, sha256: await this.imageFingerprint(image) });
    return this.sendWithGuard(to, identity, async () => this.performSend(payload({ type: kind, [kind]: { id: await this.uploadMedia(image) } })));
  }
  async sendAudio(to: string, audio: OutboundAudio) {
    this.requireEnabled();
    this.assertRecipient(to);
    const message = (media: Record<string, unknown>) => ({ messaging_product: "whatsapp", to, type: "audio", audio: { ...media, voice: true } });
    return this.sendWithGuard(to, message({ sha256: await this.bytesFingerprint(audio.body) }), async () => this.performSend(message({ id: await this.uploadMedia(audio) })));
  }
  async sendPaymentInstructions(to: string, body: string, qr?: { body: ArrayBuffer; mimeType: string }) {
    const text = await this.sendText(to, body);
    if (!qr) return text;
    return this.sendPaymentQr(to, qr);
  }
  async sendPaymentQr(to: string, qr: { body: ArrayBuffer; mimeType: string; caption?: string }) {
    this.assertRecipient(to);
    const imageHash = await this.bytesFingerprint(qr.body);
    const caption = qr.caption ?? "Payment QR";
    const identity = { messaging_product: "whatsapp", to, type: "image", image: { caption, mimeType: qr.mimeType, sha256: imageHash } };
    return this.sendWithGuard(to, identity, async () => {
      this.requireEnabled();
      const form = new FormData();
      form.append("messaging_product", "whatsapp");
      form.append("file", new Blob([qr.body], { type: qr.mimeType }), "payment-qr");
      const uploaded = await this.uploadOutboundMedia(form);
      return this.performSend({ messaging_product: "whatsapp", to, type: "image", image: { id: uploaded.id, caption } });
    });
  }
  async sendConfirmation(to: string, body: string) { return this.sendText(to, body); }

  private async uploadMedia(media: OutboundImage | OutboundAudio): Promise<string> {
    this.requireEnabled();
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("file", new Blob([media.body], { type: media.mimeType }), media.filename ?? "content-image");
    return (await this.uploadOutboundMedia(form)).id;
  }

  async downloadMedia(mediaId: string): Promise<MediaResult> {
    this.requireEnabled();
    const metadataResponse = await fetch(`https://graph.facebook.com/${this.config.graphVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${this.config.accessToken}` } });
    if (!metadataResponse.ok) throw new Error(`META_MEDIA_METADATA_${metadataResponse.status}`);
    const metadata = await metadataResponse.json() as { url?: string; mime_type?: string; file_size?: number };
    if (!metadata.url) throw new Error("META_MEDIA_URL_MISSING");
    const mediaResponse = await fetch(metadata.url, { headers: { Authorization: `Bearer ${this.config.accessToken}` } });
    if (!mediaResponse.ok) throw new Error(`META_MEDIA_DOWNLOAD_${mediaResponse.status}`);
    const body = await mediaResponse.arrayBuffer();
    return { mediaId, mimeType: metadata.mime_type ?? mediaResponse.headers.get("content-type") ?? "application/octet-stream", size: metadata.file_size ?? body.byteLength, body };
  }

  private async send(payload: unknown): Promise<{ providerMessageId: string }> {
    this.requireEnabled();
    const recipient = (payload as { to?: unknown })?.to;
    if (typeof recipient !== "string") throw new Error("META_MESSAGE_RECIPIENT_REQUIRED");
    return this.sendWithGuard(recipient, payload, () => this.performSend(payload));
  }

  private async sendWithGuard(to: string, identityPayload: unknown, performSend: () => Promise<{ providerMessageId: string }>): Promise<{ providerMessageId: string }> {
    this.requireEnabled();
    this.assertRecipient(to);
    return this.config.outboundGuard ? this.config.outboundGuard.send(to, identityPayload, performSend) : performSend();
  }

  private async performSend(payload: unknown): Promise<{ providerMessageId: string }> {
    this.requireEnabled();
    let response: Response;
    try { response = await fetch(`https://graph.facebook.com/${this.config.graphVersion}/${this.config.phoneNumberId}/messages`, { method: "POST", headers: { Authorization: `Bearer ${this.config.accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) }); }
    catch { throw new Error("META_MESSAGE_ACCEPTANCE_UNKNOWN"); }
    if (!response.ok) {
      if (response.status === 429) throw new Error("META_MESSAGE_SEND_429");
      if (response.status >= 500) throw new Error("META_MESSAGE_ACCEPTANCE_UNKNOWN");
      // Numeric codes only: Meta's message text and details can quote the recipient or the content.
      const rejection = await response.clone().json().catch(() => undefined) as { error?: { code?: unknown; error_subcode?: unknown } } | undefined;
      const numeric = (value: unknown) => typeof value === "number" ? value : null;
      // eslint-disable-next-line no-console -- the only record of why Meta refused a send
      console.warn("META_SEND_REJECTED", response.status, numeric(rejection?.error?.code), numeric(rejection?.error?.error_subcode));
      // The numeric codes travel with the error so the rejection record can keep them.
      throw Object.assign(new Error(`META_MESSAGE_SEND_${response.status}`), { meta: { metaCode: numeric(rejection?.error?.code), metaSubcode: numeric(rejection?.error?.error_subcode) } });
    }
    let data: { messages?: Array<{ id?: string }> };
    try { data = await response.json() as { messages?: Array<{ id?: string }> }; }
    catch { throw new Error("META_MESSAGE_ACCEPTANCE_UNKNOWN"); }
    const providerMessageId = data.messages?.[0]?.id;
    if (!providerMessageId) throw new Error("META_MESSAGE_ACCEPTANCE_UNKNOWN");
    return { providerMessageId };
  }

  private async uploadOutboundMedia(form: FormData): Promise<{ id: string }> {
    let response: Response;
    try { response = await fetch(`https://graph.facebook.com/${this.config.graphVersion}/${this.config.phoneNumberId}/media`, { method: "POST", headers: { Authorization: `Bearer ${this.config.accessToken}` }, body: form }); }
    catch { throw new Error("META_MEDIA_UPLOAD_RETRYABLE"); }
    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) throw new Error("META_MEDIA_UPLOAD_RETRYABLE");
      throw new Error(`META_MEDIA_UPLOAD_${response.status}`);
    }
    let uploaded: { id?: string };
    try { uploaded = await response.json() as { id?: string }; }
    catch { throw new Error("META_MEDIA_UPLOAD_RETRYABLE"); }
    if (!uploaded.id) throw new Error("META_MEDIA_UPLOAD_RETRYABLE");
    return { id: uploaded.id };
  }

  private async imageFingerprint(image: OutboundImage): Promise<string> { return this.bytesFingerprint(image.body); }

  private async bytesFingerprint(bytes: ArrayBuffer): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  private assertRecipient(to: string): void { this.config.outboundGuard?.assertRecipient(to); }
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function normalizeMetaTimestamp(value:unknown):string|undefined{
  const seconds=typeof value==="string"||typeof value==="number"?Number(value):Number.NaN;
  const milliseconds=seconds*1000;
  if(!Number.isSafeInteger(seconds)||seconds<=0||!Number.isSafeInteger(milliseconds)||milliseconds>Date.now()+300_000||milliseconds>8_640_000_000_000_000)return undefined;
  return new Date(milliseconds).toISOString();
}

/** GFS-URDU-CURRENCY-001: every outbound text, caption, button, list row and template parameter passes the Urdu currency guard. */
function withUrduCurrency(provider: WhatsAppProvider): WhatsAppProvider {
  const L = localizeOutboundCurrency;
  const wrapped: Record<string, (...args: never[]) => unknown> = {
    sendText: (to: string, body: string) => provider.sendText(to, L(body)),
    sendImage: (to: string, body: string, image: OutboundImage) => provider.sendImage(to, L(body), image),
    sendInteractive: (to: string, body: string, buttons: InteractiveButton[], image?: OutboundImage) => provider.sendInteractive(to, L(body), buttons.map((button) => ({ ...button, title: L(button.title) })), image),
    sendList: (to: string, body: string, buttonText: string, rows: Array<{ id: string; title: string; description?: string }>, image?: OutboundImage) => provider.sendList(to, L(body), L(buttonText), rows.map((row) => ({ ...row, title: L(row.title), ...(row.description === undefined ? {} : { description: L(row.description) }) })), image),
    sendTemplate: (to: string, template: string, parameters: string[], languageCode?: TemplateLanguageCode, quickReplyPayloads?: string[], headerImage?: OutboundImage) => provider.sendTemplate(to, template, parameters.map((value) => localizeUrduCurrency(value, languageCode === "ur")), languageCode, quickReplyPayloads, headerImage),
    sendPaymentInstructions: (to: string, body: string, qr?: { body: ArrayBuffer; mimeType: string }) => provider.sendPaymentInstructions(to, L(body), qr),
    sendPaymentQr: (to: string, qr: { body: ArrayBuffer; mimeType: string; caption?: string }) => provider.sendPaymentQr(to, qr.caption === undefined ? qr : { ...qr, caption: L(qr.caption) }),
    sendConfirmation: (to: string, body: string) => provider.sendConfirmation(to, L(body))
  };
  return new Proxy(provider, { get(target, property, receiver) {
    const name = String(property);
    if (name in wrapped) return wrapped[name];
    const value = Reflect.get(target, property, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}

export function createWhatsAppProvider(kind: string | undefined, config?: Partial<MetaWhatsAppConfig>): WhatsAppProvider {
  return withUrduCurrency(kind === "meta" ? new MetaWhatsAppProvider({ enabled: false, graphVersion: "v26.0", ...config }) : new MockWhatsAppProvider());
}
