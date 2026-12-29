// Design tests: node --test design/flow001/test.cjs. Local mock only; proves nothing about Meta or a handset.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const G = require("./core.cjs");

const DETAILS = { fullName: "Sample Name", contactNumber: "0300-0000000", deliveryAddress: "House 1, Sample Street", nearbyPlace: "Sample Chowk", city: "Sample City" };
const PROVINCES = Object.keys(G.CONFIG.delivery);
const DELIVERY = { "Punjab": 250, "Sindh": 300, "KPK": 300, "Islamabad": 300, "AJK": 300, "Gilgit Baltistan": 300, "Balochistan": 350 };
const clone = () => JSON.parse(JSON.stringify(G.CONFIG));
let token = 0;

function walk(endpoint, flow, sel, t = `t${++token}`) {
  const trail = [];
  let r = endpoint.handle({ action: "INIT", flow_token: t });
  const send = (screen, data) => {
    assert.equal(r.screen, screen);
    const next = endpoint.handle({ action: "data_exchange", screen, data, flow_token: t });
    assert.equal(next.data.error_message, undefined, `${screen}: ${next.data.error_message}`);
    assert.ok(flow.routing_model[screen].includes(next.screen), `${screen} -> ${next.screen} not routed`);
    trail.push(screen);
    r = next;
  };
  send("OFFER", { offer: sel.offer });
  send("FERTILIZER", { fertilizer: sel.fertilizer ? "yes" : "no" });
  send("PROVINCE", { province: sel.province });
  send("DETAILS", DETAILS);
  send("PAYMENT", { payment: sel.payment });
  if (sel.payment === "ADVANCE") send("METHOD", { method: sel.method });
  const summary = r.data;
  send("SUMMARY", {});
  trail.push(r.screen);
  return { trail, summary, result: r.data, token: t };
}

for (const lang of ["en", "ur"]) {
  const flow = G.flowJson(lang);

  test(`${lang}: 12 journeys x 7 provinces x every enabled method`, () => {
    const endpoint = G.createEndpoint(lang);
    let runs = 0;
    for (const offer of ["VEG5", "FLOWER5", "MIXED10"]) for (const fertilizer of [false, true]) for (const payment of ["ADVANCE", "COD"])
      for (const province of PROVINCES) for (const method of payment === "COD" ? [null] : ["JAZZCASH", "EASYPAISA"]) {
        const expected = (offer === "MIXED10" ? 250 : 0) + (fertilizer ? 350 : 0) + DELIVERY[province] + (payment === "COD" ? 100 : 0);
        const run = walk(endpoint, flow, { offer, fertilizer, province, payment, method });
        assert.equal(run.trail.includes("METHOD"), payment === "ADVANCE");
        assert.ok(run.summary.total.includes(G.money(lang, expected)), `${run.summary.total} != ${expected}`);
        assert.ok(run.summary.cta.includes(G.money(lang, expected)));
        assert.ok(run.result.instructions.includes(G.money(lang, expected)));
        assert.ok(run.summary.cta.length <= 35, run.summary.cta);
        assert.equal(run.summary.cta.includes(lang === "ur" ? "ڈلیوری پر ادائیگی" : "COD"), payment === "COD");
        if (lang === "ur") assert.doesNotMatch(run.summary.cta + run.summary.pay, /COD/);
        if (lang === "ur") assert.doesNotMatch(JSON.stringify([run.summary, run.result]), /Rs\.|PKR/);
        runs += 1;
      }
    assert.equal(runs, 3 * 2 * 7 * 3);
    assert.equal(Object.keys(endpoint.orders).length, runs);
  });

  test(`${lang}: Flow JSON stays within documented component limits`, () => {
    assert.ok(JSON.stringify(flow).length < 10 * 1024 * 1024);
    const ids = flow.screens.map((s) => s.id);
    assert.deepEqual(ids, ["OFFER", "FERTILIZER", "PROVINCE", "DETAILS", "PAYMENT", "METHOD", "SUMMARY", "RESULT"]);
    const branches = Object.values(flow.routing_model).reduce((n, to) => n + to.length, 0);
    assert.ok(branches <= 10, `routing branches ${branches}`);
    for (const [from, to] of Object.entries(flow.routing_model)) for (const next of to) assert.ok(ids.indexOf(next) > ids.indexOf(from), "forward routes only");
    for (const screen of flow.screens) {
      const children = screen.layout.children;
      assert.ok(children.length <= 50);
      const lists = children.filter((c) => c.type === "NavigationList");
      // One tap moves on: option screens hold only the list; the form and the final confirmation keep their button.
      assert.equal(lists.length > 0, ["PROVINCE", "PAYMENT", "METHOD"].includes(screen.id), screen.id);
      assert.equal(children.filter((c) => c.type === "Footer").length, lists.length ? 0 : 1);
      const bind = (v) => { const m = /^\$\{data\.(\w+)\}$/.exec(v); if (!m) return v; assert.ok(screen.data[m[1]], `${screen.id} missing data ${m[1]}`); return screen.data[m[1]].__example__; };
      const links = children.filter((c) => c.type === "EmbeddedLink");
      assert.equal(links.length, 0);
      for (const link of links) assert.ok(bind(link.text).length <= 25, bind(link.text));
      // The shop line is on every screen.
      assert.match(JSON.stringify(children.map((c) => [bind(c.text || ""), c.description ? bind(c.description) : ""])), /03124093162/, screen.id);
      if (lists.length) { assert.equal(lists.length, children.length); assert.ok(lists.length <= 2); }
      assert.ok(screen.title.length <= 30, screen.title);
      for (const c of children) {
        if (c.type === "Footer") assert.ok(bind(c.label).length <= 35, bind(c.label));
        if (c.type === "TextHeading" || c.type === "TextSubheading") assert.ok(bind(c.text).length <= 80);
        if (c.type === "TextCaption") assert.ok(bind(c.text).length <= 409, "caption limit as printed by Meta");
        if (c.type === "TextInput" || c.type === "TextArea") assert.ok(c.label.length <= 20, c.label);
        if (c.type === "NavigationList") {
          assert.ok(bind(c.label).length <= 80, bind(c.label));
          if (c.description) assert.ok(bind(c.description).length <= 300, `${bind(c.description).length} ${bind(c.description)}`);
          const items = bind(c["list-items"]);
          assert.ok(items.length >= 1 && items.length <= 20);
          for (const o of items) {
            const main = o["main-content"];
            assert.ok(main.title.length <= 30, main.title);
            assert.ok((main.description || "").length <= 20, main.description);
            assert.ok((main.metadata || "").length <= 80, main.metadata);
            assert.equal(o["on-click-action"].name, "data_exchange");
            assert.equal(Object.values(o["on-click-action"].payload)[0], o.id);
          }
        }
        if (c.type === "RadioButtonsGroup") {
          assert.ok(c.label.length <= 30, c.label);
          const options = bind(c["data-source"]);
          assert.ok(options.length >= 1 && options.length <= 20);
          for (const o of options) {
            assert.ok(o.title.length <= 30, o.title);
            assert.ok((o.description || "").length <= 300);
            if (screen.id === "OFFER") assert.ok(o.description.length <= 40, "Meta cuts longer offer descriptions: " + o.description);
            assert.ok((o.metadata || "").length <= 20, o.metadata);
          }
        }
      }
    }
    assert.equal(flow.screens.at(-1).terminal, true);
  });

  test(`${lang}: repeat confirm, back and late steps never make a second order`, () => {
    const endpoint = G.createEndpoint(lang);
    const run = walk(endpoint, flow, { offer: "VEG5", fertilizer: false, province: "Punjab", payment: "COD" });
    for (const [action, screen] of [["data_exchange", "SUMMARY"], ["data_exchange", "PAYMENT"], ["BACK", "PAYMENT"], ["INIT", undefined]]) {
      const again = endpoint.handle({ action, screen, data: { payment: "ADVANCE" }, flow_token: run.token });
      assert.equal(again.screen, "RESULT");
      assert.equal(again.data.order_number, run.result.order_number);
    }
    assert.equal(Object.keys(endpoint.orders).length, 1);
  });

  test(`${lang}: invalid or forged input is refused and creates nothing`, () => {
    const endpoint = G.createEndpoint(lang);
    const t = `bad-${lang}`;
    const send = (screen, data) => endpoint.handle({ action: "data_exchange", screen, data, flow_token: t });
    assert.equal(send("SUMMARY", {}).screen, "OFFER");
    assert.equal(send("OFFER", { offer: "FREE_EVERYTHING" }).screen, "OFFER");
    send("OFFER", { offer: "VEG5" });
    assert.equal(send("FERTILIZER", {}).screen, "FERTILIZER");
    send("FERTILIZER", { fertilizer: "no" });
    assert.equal(send("PROVINCE", { province: "Nowhere" }).screen, "PROVINCE");
    send("PROVINCE", { province: "Sindh" });
    for (const [field, value] of [["contactNumber", "12345"], ["contactNumber", "+923000000000"], ["fullName", " "], ["deliveryAddress", "abc"], ["nearbyPlace", ""], ["city", "x"]]) {
      const r = send("DETAILS", { ...DETAILS, [field]: value });
      assert.equal(r.screen, "DETAILS", `${field}=${value}`);
      assert.ok(r.data.error_message);
    }
    send("DETAILS", DETAILS);
    send("PAYMENT", { payment: "ADVANCE", totalPkr: 1 });
    assert.equal(send("METHOD", { method: "BANK_TRANSFER" }).screen, "METHOD");
    send("METHOD", { method: "JAZZCASH" });
    assert.equal(Object.keys(endpoint.orders).length, 0);
    assert.equal(endpoint.handle({ action: "data_exchange", screen: "OFFER", data: {} }).data.error_message, "FLOW_TOKEN_INVALID");
  });

  test(`${lang}: a price change after the summary blocks confirmation until re-shown`, () => {
    const cfg = clone();
    const endpoint = G.createEndpoint(lang, null, cfg);
    const t = `price-${lang}`;
    const send = (screen, data) => endpoint.handle({ action: "data_exchange", screen, data, flow_token: t });
    send("OFFER", { offer: "VEG5" }); send("FERTILIZER", { fertilizer: "no" }); send("PROVINCE", { province: "Punjab" }); send("DETAILS", DETAILS); send("PAYMENT", { payment: "COD" });
    cfg.delivery.Punjab = 270;
    const blocked = send("SUMMARY", {});
    assert.equal(blocked.screen, "SUMMARY");
    assert.ok(blocked.data.error_message);
    assert.equal(Object.keys(endpoint.orders).length, 0);
    assert.equal(send("SUMMARY", {}).screen, "RESULT");
  });
}

test("language parity: same structure, routing and field names", () => {
  const shape = (flow) => ({ routing: flow.routing_model, screens: flow.screens.map((s) => ({ id: s.id, data: Object.keys(s.data), children: s.layout.children.map((c) => [c.type, c.name || "", JSON.stringify(c["on-click-action"] || null)]) })) });
  assert.deepEqual(shape(G.flowJson("ur")), shape(G.flowJson("en")));
});

test("catalogue: master list preserved, only the 14 approved varieties shown, vegetable list unchanged", () => {
  assert.equal(G.FLOWER_MASTER.length, 49);
  assert.equal(new Set(G.FLOWER_MASTER).size, 49);
  assert.deepEqual(G.FLOWERS.map((f) => f[0]).sort(), ["Cosmos", "Gaillardia", "Gazania", "Hollyhock", "Marigold", "Morning Glory", "Nigella", "Phlox", "Portulaca", "Sunflower", "Vinca", "Wild Pansy", "Yellow Celosia", "Zinnia"]);
  assert.ok(G.FLOWERS.every((f) => G.FLOWER_MASTER.includes(f[2])));
  assert.equal(G.VEGETABLES.en.split(/, (?:and )?| and /).length, 16);
  const customer = JSON.stringify(G.createEndpoint("en").handle({ action: "INIT", flow_token: "c" }));
  for (const name of G.FLOWER_MASTER.filter((n) => !G.FLOWERS.some((f) => f[2] === n || n.includes(f[0])))) assert.ok(!customer.includes(name), name);
});

test("generated files are current, images are small and no price is fixed in the Flow JSON", () => {
  for (const lang of ["en", "ur"]) {
    const file = JSON.parse(fs.readFileSync(path.join(__dirname, `flow.${lang}.draft.json`), "utf8"));
    const img = Object.fromEntries(["veg5", "flower5", "mixed10", "fertilizer"].map((f) => [f.toUpperCase(), fs.readFileSync(path.join(__dirname, "assets", f === "fertilizer" ? "fertilizer.jpg" : `${f}.${lang}.jpg`)).toString("base64")]));
    assert.deepEqual(file, JSON.parse(JSON.stringify(G.flowJson(lang, img))));
    const fixed = file.screens.flatMap((s) => s.layout.children.map(({ "data-source": _d, ...c }) => JSON.stringify(c)));
    assert.doesNotMatch(fixed.join(""), /Rs\.\d|\d+ روپے/);
  }
  for (const f of ["veg5.en.jpg", "veg5.ur.jpg", "flower5.en.jpg", "flower5.ur.jpg", "mixed10.en.jpg", "mixed10.ur.jpg", "fertilizer.jpg"]) assert.ok(fs.statSync(path.join(__dirname, "assets", f)).size <= 100 * 1024, f);
  const html = fs.readFileSync(path.join(__dirname, "preview.html"), "utf8");
  for (const script of html.match(/<script>[\s\S]*?<\/script>/g)) new Function(script.slice(8, -9));
});

test("fertilizer is an explicit choice between two equal options, and each gives its exact total", () => {
  for (const lang of ["en", "ur"]) {
    const screen = G.flowJson(lang).screens.find((s) => s.id === "FERTILIZER");
    const radio = screen.layout.children.filter((c) => c.type === "RadioButtonsGroup");
    assert.equal(radio.length, 1);
    assert.equal(radio[0].required, true);
    assert.equal(radio[0]["init-value"], undefined, "nothing is preselected");
    const types = screen.layout.children.map((c) => c.type);
    assert.ok(types.indexOf("RadioButtonsGroup") < types.indexOf("TextBody"), "choices come before the long text");
    assert.equal(screen.layout.children.filter((c) => c.type === "EmbeddedLink").length, 0);
    const options = screen.data.options.__example__;
    assert.deepEqual(options.map((o) => o.id), ["yes", "no"]);
    for (const o of options) { assert.ok(o.title.length <= 30, o.title); assert.ok(o.description); }
  }
  for (const offer of Object.keys(G.CONFIG.offers)) for (const province of ["Punjab", "Sindh", "Balochistan"]) for (const payment of ["ADVANCE", "COD"]) {
    const total = (fertilizer) => G.quote({ offer, fertilizer, province, payment }).totalPkr;
    const base = G.CONFIG.offers[offer].seedPkr + G.CONFIG.delivery[province] + (payment === "COD" ? 100 : 0);
    assert.equal(total(false), base);
    assert.equal(total(true), base + 350);
  }
});
