// GFS-FORM-015: walks every pricing path through Meta's native cascading dropdowns in the form builder
// (Questions step, conditional card open). Reads only; no lead is submitted.
async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const dlg = [...document.querySelectorAll('[role=dialog]')].find((x) => x.innerText.includes('Create form'));
  const clean = (s) => s.replace(/\u200b/g, '').trim();
  const OFFERS = [['5 سبزی بیج پیکٹ: Rs.0', 0], ['5 پھول بیج پیکٹ: Rs.0', 0], ['10 مکس پیکٹ (5+5): Rs.250', 250]];
  const FERT = [['25g مائیکرو نیوٹرینٹس: Rs.350', 350], ['صرف بیج: Rs.0 اضافی', 0]];
  const PROV = [['پنجاب: Rs.250', 250], ['سندھ، KPK، اسلام آباد، AJK، GB: Rs.300', 300], ['بلوچستان: Rs.350', 350]];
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
      const options = await open(3);
      const shown = options.map((o) => clean(o.textContent));
      press(options[0]);
      await sleep(200);
      const base = offer[1] + fert[1] + prov[1];
      const expected = [`منظور: ایڈوانس، کل Rs.${base}`, `منظور: کیش آن ڈیلیوری، کل Rs.${base + 100}`];
      results.push({ offer: offer[0], fert: fert[1], delivery: prov[1], shown, ok: JSON.stringify(shown) === JSON.stringify(expected) });
    }
  } catch (error) {
    return { contexts: results.length, error: String(error.message) };
  }
  return {
    contexts: results.length,
    totalsChecked: results.reduce((n, r) => n + r.shown.length, 0),
    failed: results.filter((r) => !r.ok),
    totals: results.map((r) => r.shown.map((s) => Number(s.split('Rs.')[1])).join('/')),
  };
}
