// The rehearsal is exercised on a synthetic dump; the real backup is run only by the owner.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rehearseRecovery } from "../scripts/gfs-recovery-rehearsal.mjs";

const schema = readdirSync("migrations")
  .filter((name) => /^\d{4}_.*\.sql$/.test(name) && name.slice(0, 4) <= "0053")
  .sort()
  .map((name) => readFileSync(`migrations/${name}`, "utf8"))
  .join("\n;\n");
const rows = `
INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at)
 VALUES('c','Synthetic Customer','1 Synthetic Street','Synthetic Park','Synthetic City','03000000000','+920000000000','synthetic','2026-10-19T00:00:00.000Z','2026-10-19T00:00:00.000Z');
INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at)
 VALUES('o','FS-SYNTHETIC-1','c','SYNTHETIC',1,0,250,250,'PAYMENT_PENDING','PENDING','2026-10-19T00:00:00.000Z','2026-10-19T00:00:00.000Z');
`;

describe("recovery rehearsal", () => {
  it("upgrades a production-schema dump without changing totals or existing objects", () => {
    const result = rehearseRecovery(`${schema};\n${rows}`);
    expect(result).toMatchObject({ pass: true, totalsUnchanged: true, existingObjectsUnchanged: true });
    expect(result.before).toMatchObject({ integrity: "ok", foreignKeyViolations: 0, uniqueOrderNumberEnforced: true });
    expect(result.after.totals.orders).toEqual({ n: 1, pkr: 250 });
    expect(result.migrationsApplied[0]).toBe("0054");
    expect(JSON.stringify(result)).not.toContain("Synthetic Customer");
  });

  it("fails a dump with a broken reference", () => {
    const result = rehearseRecovery(`${schema};\nPRAGMA foreign_keys=OFF;\n${rows}\nDELETE FROM customers;`);
    expect(result.pass).toBe(false);
    expect(result.before.foreignKeyViolations).toBeGreaterThan(0);
  });
});
