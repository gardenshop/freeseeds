import type { DatabaseSync } from "node:sqlite";

/** `meta.changes` as D1 reports it: rows written by triggers count too, unlike SQLite's own `changes`. */
export function d1Changes(sqlite: DatabaseSync, run: () => unknown): number {
  const total = () => Number((sqlite.prepare("SELECT total_changes() AS n").get() as { n: number }).n);
  const before = total();
  run();
  return total() - before;
}
