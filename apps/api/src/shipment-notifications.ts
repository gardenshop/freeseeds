// Shipment notices to the customer. OFF unless SHIPMENT_NOTIFICATIONS_ENABLED is "true".
// Free-only: no paid or reactive-budget send is ever used here. Free-form inside the 24-hour window. An approved
// Utility template is used outside it only when SHIPMENT_TEMPLATES_ENABLED is "true" and a free entry point is verified.
import { evaluateStoredFreeWhatsAppOutbound, holidayCalendar, orderChatWaIdSql, type HolidayCalendar, type WhatsAppProvider } from "@gfs/core";
import { dispatchShipmentNotifications, NoticeNotSent, readLabelMedia, SHIPMENT_TEMPLATE_APPROVAL, type LabelMedia, type ShipmentTemplate } from "./postal-sync";

export async function runShipmentNotifications(db: D1Database, bucket: R2Bucket, provider: Pick<WhatsAppProvider, "sendText" | "sendImage" | "sendTemplate">, now = new Date(), options: { templatesEnabled?: boolean; useChat?: (orderId: string) => Promise<void>; calendar?: HolidayCalendar } = {}) {
  const recipients = new Map<string, { waId: string; customerId: string }>();
  return dispatchShipmentNotifications(db, {
    async recipient(orderId) {
      await options.useChat?.(orderId);
      // Test-held, cancelled, archived and owner-attested historical orders are never messaged.
      const order = await db.prepare(`SELECT o.order_number,o.customer_id,o.province,${orderChatWaIdSql("c")} AS wa_id,cod.quoted_total_pkr AS cod_total FROM orders o
        JOIN customers c ON c.id=o.customer_id LEFT JOIN cod_order_details cod ON cod.order_id=o.id
        WHERE o.id=? AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.archived_at IS NULL AND o.state<>'CANCELLED'
        AND NOT EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=o.id)`).bind(orderId).first<{ order_number: string; customer_id: string; province: string | null; wa_id: string | null; cod_total: number | null }>();
      if (!order?.wa_id) return null;
      const chat = await db.prepare("SELECT COALESCE(json_extract(state_data,'$.language'),json_extract(state_data,'$.previousLanguage')) AS language FROM whatsapp_conversations WHERE wa_id=?").bind(order.wa_id).first<{ language: string | null }>();
      const decision = await evaluateStoredFreeWhatsAppOutbound(db, order.wa_id, chat?.language === "ur" ? "ur" : chat?.language === "en" ? "en" : undefined, now);
      const template = options.templatesEnabled && !decision.eligible && decision.reason === "SERVICE_WINDOW_CLOSED_OR_MARGIN"
        ? await evaluateStoredFreeWhatsAppOutbound(db, order.wa_id, chat?.language === "ur" ? "ur" : "en", now, { template: SHIPMENT_TEMPLATE_APPROVAL })
        : undefined;
      recipients.set(orderId, { waId: order.wa_id, customerId: order.customer_id });
      return {
        orderNumber: order.order_number, locale: chat?.language === "ur" ? "ur" : "en",
        ...(order.cod_total ? { codTotalPkr: Number(order.cod_total) } : {}),
        province: order.province, calendar: options.calendar ?? holidayCalendar(),
        freeSendEligible: decision.eligible, optedOut: !decision.eligible && decision.reason === "CUSTOMER_OPTED_OUT",
        templateEligible: template?.eligible === true
      };
    },
    labelMedia: (orderId) => readLabelMedia(db, bucket, orderId),
    async send(orderId, text, media?: LabelMedia, template?: ShipmentTemplate) {
      const to = recipients.get(orderId)!;
      const id = crypto.randomUUID(), at = new Date().toISOString();
      await db.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,'SHIPMENT_NOTICE','SENDING',1,?,?)")
        .bind(id, `shipment_notice:${id}`, orderId, to.customerId, at, at).run().catch(() => { throw new NoticeNotSent(); });
      try {
        const image = media ? { body: media.bytes.slice().buffer, mimeType: media.mimeType, filename: "shipping-label.jpg" } : undefined;
        const sent = template
          ? await provider.sendTemplate(to.waId, template.name, template.parameters, template.language, [], image)
          : image ? await provider.sendImage(to.waId, text, image) : await provider.sendText(to.waId, text);
        await db.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE id=?").bind(sent.providerMessageId, new Date().toISOString(), id).run();
      } catch (error) {
        // Acceptance is unknown, so the notice is never repeated.
        await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE id=?").bind(new Date().toISOString(), id).run();
        throw error;
      }
    }
  }, { now });
}
