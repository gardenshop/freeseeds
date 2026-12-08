// The free-send guard reads three things together; any one failing must still deny, with its own reason.
import { describe, expect, it } from "vitest";
import { evaluateStoredFreeWhatsAppOutbound } from "../packages/core/src/free-messaging";

function database(broken: string, paused = 0) {
  return {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () => {
          if (broken && sql.includes(broken)) throw new Error("SYNTHETIC_STORAGE_FAILURE");
          if (sql.includes("whatsapp_system_send_pauses")) return { paused, blocked: 0 };
          if (sql.includes("payment_reminder_v2_opt_outs")) return { opted_out: 0 };
          return { state_data: "{}", last_inbound_at: new Date().toISOString() };
        }
      })
    })
  } as unknown as D1Database;
}

describe("free-send guard reads", () => {
  it.each([
    ["whatsapp_system_send_pauses", "BILLING_BLOCK_STORAGE_UNAVAILABLE"],
    ["FROM whatsapp_conversations", "FREE_EVIDENCE_STORAGE_UNAVAILABLE"],
    ["payment_reminder_v2_opt_outs", "FREE_OPT_OUT_STATE_UNKNOWN"]
  ])("denies when %s cannot be read", async (table, reason) => {
    expect(await evaluateStoredFreeWhatsAppOutbound(database(table), "920000000000", "en")).toEqual({ eligible: false, reason });
  });

  it("reports an active pause before a later read failure", async () => {
    expect(await evaluateStoredFreeWhatsAppOutbound(database("payment_reminder_v2_opt_outs", 1), "920000000000", "en")).toEqual({ eligible: false, reason: "GLOBAL_BILLING_INCIDENT_PAUSE" });
  });
});
