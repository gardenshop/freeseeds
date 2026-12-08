type Aggregates = { orders: { n: number; pkr: number }; [key: string]: unknown };
type Soundness = { integrity: string; foreignKeyViolations: number; totals: Aggregates };

export function rehearseRecovery(sql: string, migrationsDir?: string): {
  before: Soundness & { uniqueOrderNumberEnforced: boolean | null };
  after: Soundness;
  migrationsApplied: string[];
  existingObjectsUnchanged: boolean;
  totalsUnchanged: boolean;
  pass: boolean;
};
