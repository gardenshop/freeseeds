// GFS-FORM-017: walks every pricing path through Meta's native cascading dropdowns in the form builder
// (Questions step, conditional card open). Reads only; no lead is submitted.
async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const dlg = [...document.querySelectorAll('[role=dialog]')].find((x) => x.innerText.includes('Create form'));
  const clean = (s) => s.replace(/[\u200b\u200f]/g, '').trim();
  const OFFERS = [['5 سبزیوں کے پیکٹ: 0 روپے', 0], ['5 پھولوں کے پیکٹ: 0 روپے', 0], ['10 مکس پیکٹ (5+5): 250 روپے', 250]];
  const FERT = [['جی ہاں، 25 گرام کھاد (350 روپے)', 350], ['نہیں، شکریہ۔ صرف بیج چاہئیں۔', 0]];
  const PROV = [['پنجاب: ڈیلیوری 250 روپے', 250], ['سندھ، KPK، اسلام آباد، AJK، GB: ڈیلیوری 300 روپے', 300], ['بلوچستان: ڈیلیوری 350 روپے', 350]];
  const payments = (total) => [
    `منظور ہے، کل ${total} روپے۔ واٹس ایپ پر ایڈوانس ادائیگی۔`,
    `منظور ہے، کل ${total + 100} روپے۔ کیش آن ڈیلیوری، جس میں 100 روپیہ اضافی کیش کولیکشن فیس شامل ہے۔`,
  ];
  const combos = () => [...dlg.querySelectorAll('[role=combobox]')];
  const press = (t) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) t.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    t.click();
  };
  const open = async (index) => {
    // A click can land while the previous list is still closing, so retry the press.
    for (let attempt = 0; attempt < 4; attempt++) {
      combos()[index].scrollIntoView({ block: 'center' });
      await sleep(200);
      press(combos()[index]);
      for (let i = 0; i < 15; i++) {
        await sleep(100);
        const options = [...document.querySelectorAll('[role=option]')].filter((e) => e.getBoundingClientRect().width > 0);
        if (options.length) return options;
      }
    }
    throw new Error('no options for dropdown ' + index);
  };
  const choose = async (index, label) => {
    const options = await open(index);
    const hit = options.find((o) => clean(o.textContent) === label);
    if (!hit) throw new Error(`missing "${label}": ${options.map((o) => clean(o.textContent)).join(' | ')}`);
    press(hit);
    await sleep(250);
  };
  const results = [];
  try {
    for (const offer of OFFERS) for (const fert of FERT) for (const prov of PROV) {
      await choose(0, offer[0]);
      await choose(1, fert[0]);
      await choose(2, prov[0]);
      // The previous list can still be closing, so keep only the payment options.
      const options = (await open(3)).filter((o) => clean(o.textContent).startsWith('منظور ہے'));
      const shown = options.map((o) => clean(o.textContent));
      press(options[0]);
      await sleep(200);
      const base = offer[1] + fert[1] + prov[1];
      results.push({ offer: offer[0], fert: fert[1], delivery: prov[1], shown, ok: JSON.stringify(shown) === JSON.stringify(payments(base)) });
    }
  } catch (error) {
    return { contexts: results.length, error: String(error.message) };
  }
  return {
    contexts: results.length,
    totalsChecked: results.reduce((n, r) => n + r.shown.length, 0),
    failed: results.filter((r) => !r.ok),
    totals: results.map((r) => r.shown.map((s) => Number(/کل (\d+) روپے/.exec(s)[1])).join('/')),
  };
}
