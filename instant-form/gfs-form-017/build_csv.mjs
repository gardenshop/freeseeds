// GFS-FORM-017: build and verify the 36-path Urdu conditional-answer CSV for the Instant Form.
import { writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const OFFERS = [
  ['5 سبزیوں کے پیکٹ: 0 روپے', 0],
  ['5 پھولوں کے پیکٹ: 0 روپے', 0],
  ['10 مکس پیکٹ (5+5): 250 روپے', 250],
];
const FERTILIZER = [
  ['جی ہاں، 25 گرام کھاد (350 روپے)', 350],
  ['نہیں، شکریہ۔ صرف بیج چاہئیں۔', 0],
];
const PROVINCE = [
  ['پنجاب: ڈیلیوری 250 روپے', 250],
  ['سندھ، KPK، اسلام آباد، AJK، GB: ڈیلیوری 300 روپے', 300],
  ['بلوچستان: ڈیلیوری 350 روپے', 350],
];
const PAYMENT = [
  [(total) => `منظور ہے، کل ${total} روپے۔ واٹس ایپ پر ایڈوانس ادائیگی۔`, 0],
  [(total) => `منظور ہے، کل ${total} روپے۔ کیش آن ڈیلیوری، جس میں 100 روپیہ اضافی کیش کولیکشن فیس شامل ہے۔`, 100],
];
const HEADER = [
  'آپ کون سے بیج حاصل کرنا چاہتے ہیں؟',
  'زیادہ پھل اور صحت مند پودوں کے لیے مائیکرو نیوٹرینٹس کھاد شامل کرنا چاہیں گے؟',
  'آپ کس صوبے یا علاقے میں رہتے ہیں؟',
  'کل رقم اور ادائیگی کا طریقہ منظور کریں',
];

const rows = [];
for (const o of OFFERS)
  for (const f of FERTILIZER)
    for (const p of PROVINCE)
      for (const [label, fee] of PAYMENT) rows.push([o[0], f[0], p[0], label(o[1] + f[1] + p[1] + fee)]);

const quote = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
// A right-to-left mark keeps lines that start with a number in Urdu reading order.
const rtl = (v) => '\u200f' + v;
const csv = [HEADER, ...rows].map((r) => r.map((v) => quote(rtl(v))).join(',')).join('\r\n') + '\r\n';
writeFileSync(new URL('./gfs-form-017-pricing.csv', import.meta.url), '\ufeff' + csv);

// Independent check: recompute each total from the amounts printed in the row itself.
const printed = (text) => Number(/(\d+) روپے/.exec(text)?.[1] ?? 0);
assert.equal(new Set(rows.map((r) => r.join('|'))).size, 36);
for (const [offer, fert, prov, pay] of rows) {
  const cod = pay.includes('کیش') ? 100 : 0;
  assert.equal(printed(pay), printed(offer) + printed(fert) + printed(prov) + cod, pay);
}
const totals = rows.map((r) => printed(r[3]));
console.log(`36/36 totals verified; min ${Math.min(...totals)}, max ${Math.max(...totals)}; longest answer ${Math.max(...rows.flat().map((v) => v.length))}`);
