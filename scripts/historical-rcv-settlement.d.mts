export type SettlementRecord = Record<string, unknown>;
export type SettlementPlan = { decision: string; isCod?: boolean; commission?: number; gross?: number; grossBasis?: string; paymentDate?: string; paymentDateBasis?: string };
export const TARIFF_VERSION: string;
export const COD_FEE_PKR: number;
export function commissionFor(net: number): number | null;
export function addDays(day: string, days: number): string;
export function snapshotSql(orderNumbers: string[]): string;
export function planSettlement(record: SettlementRecord, order: Record<string, unknown> | undefined, today: string): SettlementPlan;
export function settlementSql(record: SettlementRecord, order: Record<string, unknown>, plan: SettlementPlan, context: Record<string, string>): string[];
