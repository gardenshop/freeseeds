import type { OutboundImage } from "../../../packages/core/src/provider";
import { OFFER_DESIGN_03_JPEG_BASE64 } from "./offer-design-03-image";

// GFS Offer Design 03 (Task136). OFFER_DESIGN_03_ENABLED="true" attaches the approved warehouse header
// (SHA-256 below) to the OFFER message and to the Flow V2 Urdu entry. It never changes wording: text stays
// the published registry content (GFS-APPROVED-CONTENT-001), buttons and action IDs stay unchanged, and
// the welcome, delivery, summary and payment messages are never touched. Off by default.
export const OFFER_DESIGN_03_SHA256 = "5d4029d03e8383508ce5e716bc2a8e193b8d9384a15c80000079dd19cad81713";
export const OFFER_DESIGN_03_FILENAME = "offer-design-03.jpg";

type Button = { id: string; title: string };
type Options = { buttons?: Button[]; image?: OutboundImage; list?: unknown; flow?: unknown };
type Input = { enabled: boolean; kind?: string; options: Options };

let decoded: Uint8Array | undefined;
function offerImage(): OutboundImage {
  decoded ??= Uint8Array.from(atob(OFFER_DESIGN_03_JPEG_BASE64), (character) => character.charCodeAt(0));
  // A fresh copy per message, so no caller can alter the approved bytes.
  return { body: decoded.slice().buffer, mimeType: "image/jpeg", filename: OFFER_DESIGN_03_FILENAME };
}

function isOfferMessage(kind: string | undefined, ids: Set<string>): boolean {
  if (kind === "CONVERSATION_OFFER") return ids.has("CONTINUE_ORDER") && ids.has("CANCEL_OFFER");
  // Flow V2 presents the Urdu offer on the first message with Continue and English.
  if (kind === "LANGUAGE_SELECTION") return ids.has("CONTINUE_ORDER") && ids.has("LANG_EN");
  return false;
}

export function applyOfferDesign03(input: Input): Options {
  const { enabled, kind, options } = input;
  if (!enabled || options.list || options.flow || options.buttons?.length !== 2) return options;
  if (!isOfferMessage(kind, new Set(options.buttons.map((button) => button.id)))) return options;
  return { ...options, image: offerImage() };
}

// Only a media upload failure proves that no WhatsApp message was submitted: then the same text and
// buttons go without the header. An uncertain message send is never retried.
export async function sendOfferDesign03WithFallback<T>(image: OutboundImage, send: (header?: OutboundImage) => Promise<T>): Promise<T> {
  try {
    return await send(image);
  } catch (error) {
    if (!(error instanceof Error) || !/^META_MEDIA_UPLOAD_(RETRYABLE|\d{3})$/.test(error.message)) throw error;
    return send();
  }
}
