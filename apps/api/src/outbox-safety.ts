export type PaymentInstructionOrderSnapshot = {
  order_number: string;
  total_payable: number;
  state: string;
  payment_status: string;
  archived_at: string | null;
  selected_method: string;
  review_state: string;
  customer_transaction_reference: string | null;
  has_receipt: number;
  is_cod: number;
};

export type PaymentInstructionPayloadSnapshot = {
  orderNumber: string;
  amount: number;
  method: string;
};

export function classifyPaymentInstructionOrder(order: PaymentInstructionOrderSnapshot | null, payload: PaymentInstructionPayloadSnapshot): string | null {
  if (!order) return "QUARANTINED_ORDER_MISSING";
  if (order.archived_at) return "QUARANTINED_ORDER_ARCHIVED";
  if (order.is_cod === 1 || order.state === "COD_PENDING" || order.state === "COD_CONFIRMED" || order.payment_status === "COD_PENDING") return "QUARANTINED_COD_ORDER";
  if (order.state !== "PAYMENT_PENDING" || order.payment_status !== "PENDING") return "QUARANTINED_ORDER_NOT_PENDING";
  if (order.selected_method !== payload.method) return "QUARANTINED_PAYMENT_METHOD_SUPERSEDED";
  if (order.review_state !== "PENDING" || Boolean(order.customer_transaction_reference?.trim()) || order.has_receipt > 0) return "QUARANTINED_PAYMENT_EVIDENCE_PRESENT";
  if (order.total_payable !== payload.amount || order.order_number !== payload.orderNumber) return "QUARANTINED_PAYMENT_INSTRUCTIONS_PAYLOAD_MISMATCH";
  return null;
}
