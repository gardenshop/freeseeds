import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { adminSqlContracts } from "../apps/admin/src/index";

const { groupSql: RECONCILIATION_GROUP_SQL, joins: RECONCILIATION_GROUP_JOINS } = adminSqlContracts();
import { classifyOrderReconciliation, reconciliationGroup } from "../apps/admin/src/order-reconciliation";

type Fixture = {
  name: string;
  group: string;
  state: string;
  paymentStatus: string;
  reviewState?: string;
  approved?: boolean;
  audit?: boolean;
  receipt?: boolean;
  tid?: string;
  cod?: boolean;
  codAudit?: boolean;
};

const advancePaid = { paymentStatus: "PAID", reviewState: "APPROVED", approved: true, audit: true, receipt: true, tid: "SIMULATED-TID" };
const confirmedCod = { paymentStatus: "COD_PENDING", reviewState: "COD_PENDING", cod: true, codAudit: true };
const fixtures: Fixture[] = [
  { name: "verified paid", group: "A", state: "PAID", ...advancePaid },
  { name: "verified paid being packed", group: "A", state: "PACKING", ...advancePaid },
  { name: "verified paid and shipped", group: "F", state: "DISPATCHED", ...advancePaid },
  { name: "paid without approval audit", group: "G", state: "PAID", ...advancePaid, audit: false },
  { name: "packing without approval audit", group: "G", state: "PACKING", ...advancePaid, audit: false },
  { name: "confirmed COD", group: "B", state: "COD_PENDING", ...confirmedCod },
  { name: "confirmed COD delivered", group: "F", state: "DELIVERED", ...confirmedCod },
  { name: "unverified COD shipped", group: "G", state: "DISPATCHED", ...confirmedCod, codAudit: false },
  { name: "unverified COD pending", group: "E", state: "COD_PENDING", ...confirmedCod, codAudit: false },
  { name: "receipt awaiting review", group: "C", state: "PAYMENT_REVIEW", paymentStatus: "PENDING", reviewState: "REVIEW", receipt: true },
  { name: "reference only", group: "C", state: "PAYMENT_PENDING", paymentStatus: "PENDING", reviewState: "PENDING", tid: "SIMULATED-TID-2" },
  { name: "unconfirmed", group: "E", state: "PAYMENT_PENDING", paymentStatus: "PENDING", reviewState: "PENDING" },
  { name: "no payment record", group: "E", state: "DETAILS_COMPLETED", paymentStatus: "PENDING" },
  { name: "cancelled", group: "E", state: "CANCELLED", paymentStatus: "PENDING", reviewState: "CANCELLED" },
  { name: "dispatched without anything", group: "G", state: "DISPATCHED", paymentStatus: "PENDING" },
];

function sqlGroup(fixture: Fixture): string {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE orders(id TEXT, customer_id TEXT, state TEXT, payment_status TEXT, total_payable INTEGER, test_order INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE customers(id TEXT, wa_id TEXT);
    CREATE TABLE payments(id TEXT, order_id TEXT, review_state TEXT, approved_amount INTEGER, expected_amount INTEGER, approved_at TEXT, customer_transaction_reference TEXT);
    CREATE TABLE payment_receipts(order_id TEXT, payment_id TEXT);
    CREATE TABLE audit_log(entity_type TEXT, entity_id TEXT, actor_type TEXT, action TEXT, metadata_json TEXT);
    CREATE TABLE cod_order_details(order_id TEXT, status TEXT, quoted_total_pkr INTEGER, collection_amount_pkr INTEGER, remittance_amount_pkr INTEGER);
    CREATE TABLE cod_mo_receipts(order_id TEXT);
    CREATE TABLE cod_historical_mo_receipts(order_id TEXT, received_amount_pkr INTEGER);`);
  db.prepare("INSERT INTO customers VALUES('c','000000000000')").run();
  db.prepare("INSERT INTO orders(id,customer_id,state,payment_status,total_payable) VALUES('o','c',?,?,1000)").run(fixture.state, fixture.paymentStatus);
  if (fixture.reviewState) {
    db.prepare("INSERT INTO payments VALUES('p','o',?,?,1000,?,?)").run(
      fixture.reviewState, fixture.approved ? 1000 : null, fixture.approved ? "2026-11-20T00:00:00.000Z" : null, fixture.tid ?? null);
  }
  if (fixture.receipt) db.exec("INSERT INTO payment_receipts VALUES('o','p')");
  if (fixture.audit) db.prepare("INSERT INTO audit_log VALUES('PAYMENT','p','ADMIN','PAYMENT_APPROVED',?)")
    .run(JSON.stringify({ orderId: "o", amountPkr: 1000, settlementEvidenceRef: "SIMULATED", transactionReferenceHash: "SIMULATED" }));
  if (fixture.cod) db.exec("INSERT INTO cod_order_details VALUES('o','COD_PENDING',1125,NULL,NULL)");
  if (fixture.codAudit) db.prepare("INSERT INTO audit_log VALUES('ORDER','o','CUSTOMER','COD_ORDER_CONFIRMED',?)").run(JSON.stringify({ totalPkr: 1125 }));
  const rows = db.prepare(`SELECT (${RECONCILIATION_GROUP_SQL}) AS name${RECONCILIATION_GROUP_JOINS}`).all() as Array<{ name: string }>;
  db.close();
  expect(rows).toHaveLength(1);
  return rows[0].name;
}

function ruleGroup(fixture: Fixture): string {
  const classification = classifyOrderReconciliation({
    state: fixture.state,
    paymentStatus: fixture.paymentStatus,
    reviewState: fixture.reviewState ?? "UNKNOWN",
    totalPayable: 1000,
    expectedAmount: fixture.reviewState ? 1000 : null,
    approvedAmount: fixture.approved ? 1000 : null,
    approvedAt: fixture.approved ? "2026-11-20T00:00:00.000Z" : null,
    paymentApprovalEvidenceVerified: Boolean(fixture.audit),
    receiptCount: fixture.receipt ? 1 : 0,
    transactionReference: fixture.tid ?? null,
    codStatus: fixture.cod ? "COD_PENDING" : null,
    codQuotedTotal: fixture.cod ? 1125 : null,
    codConfirmationVerified: Boolean(fixture.codAudit),
    testHold: false,
    archived: false,
    hasWhatsAppId: true,
    intentState: null,
    intentPresentedAt: null,
    intentDeadlineAt: null,
    fulfillmentHold: false,
    hasTrackingNumber: false,
  });
  return reconciliationGroup(classification, fixture.state);
}

describe("S2 disjoint A-G reconciliation (HIST01-06)", () => {
  it.each(fixtures)("$name is group $group in both the rule and the count query", (fixture) => {
    expect(ruleGroup(fixture)).toBe(fixture.group);
    expect(sqlGroup(fixture)).toBe(fixture.group);
  });

  it("assigns D only to unresolved orders with verified free eligibility", () => {
    expect(reconciliationGroup({ paymentClass: "UNRESOLVED" }, "PAYMENT_PENDING", true)).toBe("D");
    expect(reconciliationGroup({ paymentClass: "UNRESOLVED" }, "PAYMENT_PENDING")).toBe("E");
    expect(reconciliationGroup({ paymentClass: "CANCELLED" }, "CANCELLED", true)).toBe("E");
  });
});
