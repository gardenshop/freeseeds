// GFS-FORM-015: build and verify the 36-path conditional-answer CSV for the Instant Form.
import { writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const OFFERS = [
  ['5 سبزی بیج پیکٹ: Rs.0', 0],
  ['5 پھول بیج پیکٹ: Rs.0', 0],
  ['10 مکس پیکٹ (5+5): Rs.250', 250],
];
const FERTILIZER = [
  ['25g مائیکرو نیوٹرینٹس: Rs.350', 350],
  ['صرف بیج: Rs.0 اضافی', 0],
];
const PROVINCE = [
  ['پنجاب: Rs.250', 250],
  ['سندھ، KPK، اسلام آباد، AJK، GB: Rs.300', 300],
  ['بلوچستان: Rs.350', 350],
];
const PAYMENT = [['ایڈوانس', 0], ['کیش آن ڈیلیوری', 100]];
const HEADER = ['بیج آفر منتخب کریں', 'کھاد', 'صوبہ (ڈلیوری چارجز)', 'ادائیگی اور کل رقم'];

const rows = [];
for (const o of OFFERS)
  for (const f of FERTILIZER)
    for (const p of PROVINCE)
      for (const m of PAYMENT)
        rows.push([o[0], f[0], p[0], `منظور: ${m[0]}، کل Rs.${o[1] + f[1] + p[1] + m[1]}`]);

const quote = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const csv = [HEADER, ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
writeFileSync(new URL('./gfs-form-015-pricing.csv', import.meta.url), '\ufeff' + csv);

// Independent check: recompute each total from the amounts printed in the row itself.
const printed = (text) => Number(/Rs\.(\d+)[^.]*$/.exec(text)[1]);
assert.equal(new Set(rows.map((r) => r.join('|'))).size, 36);
for (const [offer, fert, prov, pay] of rows) {
  const cod = pay.includes('کیش') ? 100 : 0;
  assert.equal(printed(pay), printed(offer) + printed(fert) + printed(prov) + cod, pay);
}
const totals = rows.map((r) => printed(r[3]));
console.log(`36/36 totals verified; min Rs.${Math.min(...totals)}, max Rs.${Math.max(...totals)}`);
