import { describe, expect, it } from "vitest";
import { classifyReleaseOutboxDisposition, isTerminalOutboxStatus, RELEASE_CAPI_TRANSMISSION_ENABLED } from "@gfs/core";
import { classifyPaymentInstructionOrder, type PaymentInstructionOrderSnapshot } from "../apps/api/src/outbox-safety.js";

describe("GFS recovery release outbox disposition", () => {
  it("keeps CAPI permanently off and quarantines pending CAPI jobs without retry", () => {
    expect(RELEASE_CAPI_TRANSMISSION_ENABLED).toBe(false);
    expect(classifyReleaseOutboxDisposition({ kind: "CAPI_LEAD", status: "PENDING", attempts: 0, ageMs: 0 })).toBe("QUARANTINE_CAPI_RELEASE_OFF");
    expect(classifyReleaseOutboxDisposition({ kind: "CAPI_PURCHASE", status: "RETRY", attempts: 0, ageMs: 0, providerEvidence: "NOT_ACCEPTED" })).toBe("QUARANTINE_CAPI_RELEASE_OFF");
    expect(classifyReleaseOutboxDisposition({ kind: "CAPI_PURCHASE", status: "RETRY", attempts: 1, ageMs: 0 })).toBe("HOLD_UNKNOWN_ACCEPTANCE");
  });

  it("revalidates payment orders and preserves provider acceptance/unknown evidence", () => {
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", status: "PENDING", attempts: 0, ageMs: 0 })).toBe("REVALIDATE_PAYMENT_ORDER");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", status: "PENDING", attempts: 1, ageMs: 0 })).toBe("HOLD_UNKNOWN_ACCEPTANCE");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", status: "PENDING", attempts: 1, ageMs: 0, providerEvidence: "NOT_ACCEPTED" })).toBe("REVALIDATE_PAYMENT_ORDER");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_ORDER_CONFIRMATION", status: "SENT", attempts: 1, ageMs: 0 })).toBe("PRESERVE_ACCEPTED");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_ORDER_CONFIRMATION", status: "PENDING", attempts: 0, ageMs: 0, providerEvidence: "UNKNOWN" })).toBe("HOLD_UNKNOWN_ACCEPTANCE");
  });

  it("quarantines unsupported and aged work while preserving failures", () => {
    expect(classifyReleaseOutboxDisposition({ kind: "FUTURE_UNREVIEWED_KIND", status: "PENDING", attempts: 0, ageMs: 0 })).toBe("QUARANTINE_UNSUPPORTED_KIND");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", status: "PENDING", attempts: 0, ageMs: 24 * 60 * 60 * 1000 })).toBe("QUARANTINE_AGED");
    expect(classifyReleaseOutboxDisposition({ kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", status: "DEAD_LETTER", attempts: 5, ageMs: 24 * 60 * 60 * 1000 })).toBe("PRESERVE_TERMINAL_FAILURE");
    expect(isTerminalOutboxStatus("QUARANTINED_CAPI_RELEASE_OFF")).toBe(true);
    expect(isTerminalOutboxStatus("UNKNOWN_ACCEPTANCE")).toBe(true);
  });

  it("revalidates each payment instruction against current order, payment, evidence and selected method", () => {
    const eligible:PaymentInstructionOrderSnapshot={order_number:"SYNTHETIC-ORDER",total_payable:250,state:"PAYMENT_PENDING",payment_status:"PENDING",archived_at:null,selected_method:"JAZZCASH",review_state:"PENDING",customer_transaction_reference:null,has_receipt:0,is_cod:0};
    const payload={orderNumber:"SYNTHETIC-ORDER",amount:250,method:"JAZZCASH"};
    expect(classifyPaymentInstructionOrder(eligible,payload)).toBeNull();
    expect(classifyPaymentInstructionOrder(null,payload)).toBe("QUARANTINED_ORDER_MISSING");
    expect(classifyPaymentInstructionOrder({...eligible,state:"PAID",payment_status:"PAID"},payload)).toBe("QUARANTINED_ORDER_NOT_PENDING");
    expect(classifyPaymentInstructionOrder({...eligible,state:"COD_PENDING",payment_status:"COD_PENDING",is_cod:1},payload)).toBe("QUARANTINED_COD_ORDER");
    expect(classifyPaymentInstructionOrder({...eligible,state:"COD_CONFIRMED",payment_status:"COD_CONFIRMED",is_cod:1},payload)).toBe("QUARANTINED_COD_ORDER");
    expect(classifyPaymentInstructionOrder({...eligible,state:"CANCELLED",payment_status:"CANCELLED"},payload)).toBe("QUARANTINED_ORDER_NOT_PENDING");
    expect(classifyPaymentInstructionOrder({...eligible,state:"EXPIRED",payment_status:"EXPIRED"},payload)).toBe("QUARANTINED_ORDER_NOT_PENDING");
    expect(classifyPaymentInstructionOrder({...eligible,selected_method:"EASYPAISA"},payload)).toBe("QUARANTINED_PAYMENT_METHOD_SUPERSEDED");
    expect(classifyPaymentInstructionOrder({...eligible,review_state:"REVIEW"},payload)).toBe("QUARANTINED_PAYMENT_EVIDENCE_PRESENT");
    expect(classifyPaymentInstructionOrder({...eligible,customer_transaction_reference:"SYNTHETIC-TID"},payload)).toBe("QUARANTINED_PAYMENT_EVIDENCE_PRESENT");
    expect(classifyPaymentInstructionOrder({...eligible,has_receipt:1},payload)).toBe("QUARANTINED_PAYMENT_EVIDENCE_PRESENT");
    expect(classifyPaymentInstructionOrder({...eligible,archived_at:"2026-12-01T00:00:00.000Z"},payload)).toBe("QUARANTINED_ORDER_ARCHIVED");
    expect(classifyPaymentInstructionOrder({...eligible,total_payable:300},payload)).toBe("QUARANTINED_PAYMENT_INSTRUCTIONS_PAYLOAD_MISMATCH");
  });
});
