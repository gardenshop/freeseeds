/* GFS-FLOW-001 DESIGN DRAFT. Local mock only: not imported by any Worker, never deployed.
   Shared by the tests (node) and the preview (browser), so both exercise the same rules. */
(function (root) {
  "use strict";

  // Delivery: read from production province_delivery_rates on 2026-12-29 (read-only).
  // Offer, fertilizer Rs.350 and COD Rs.100: owner-confirmed for this design (GFS-FLOW-001A, 2026-12-29), NOT deployed (production: fertilizer 250, COD 125).
  var CONFIG = {
    offers: { VEG5: { seedPkr: 0, packs: 5 }, FLOWER5: { seedPkr: 0, packs: 5 }, MIXED10: { seedPkr: 250, packs: 10 } },
    fertilizerPkr: 350,
    codFeePkr: 100,
    delivery: { "Punjab": 250, "Sindh": 300, "KPK": 300, "Islamabad": 300, "AJK": 300, "Gilgit Baltistan": 300, "Balochistan": 350 },
    methods: { JAZZCASH: true, EASYPAISA: true, BANK_TRANSFER: false },
    codFallbackActive: true
  };
  var PROVINCE_UR = { "Punjab": "پنجاب", "Sindh": "سندھ", "KPK": "خیبر پختونخوا", "Islamabad": "اسلام آباد", "AJK": "آزاد کشمیر", "Gilgit Baltistan": "گلگت بلتستان", "Balochistan": "بلوچستان" };
  var METHOD_NAME = { en: { JAZZCASH: "JazzCash", EASYPAISA: "Easypaisa", BANK_TRANSFER: "Bank Transfer" }, ur: { JAZZCASH: "جاز کیش", EASYPAISA: "ایزی پیسہ", BANK_TRANSFER: "بینک ٹرانسفر" } };

  // Owner-supplied flower master list (2026-12-29). Names are preserved exactly; review flags never change a name.
  var FLOWER_MASTER = ["Morning Glory 10 clr","Cypress Vine","Portulaca grandiflora","Delphinium","Celosia Yellow","Kochia Red","Bell Flower","Pholex","Cone Flower","Black Heart Chrysanthemum","Nigella","Lespediaza Bicolor","Sunflower","Strawberry Corn","Wild Pensy","Zinnia","Hollyhock","Hibiscus","Sisal","White Hydrangea","Jasmine Flower Rose","Cosmos","Impatiens","Heliotrope Chrysanthemum","Gerbera","South African Marigold","Gaillardia","Garland Daisy","Mimosa","Lupine","Coneflower Yellow","Columbine","Shallots","Safflower Camellia","Peony","Red Magnolia","White Peony","Red Thorn Rose","Paeonia lactiflora","Jasmine","Golden Flower","Forsythia","Lalic Tree","Flame Wood","Hollandaise","Gazania","Jacaranda","Phlox","Vinca"];
  // The 14 promotional varieties: [shown in English, shown in Urdu, master-list name]. Urdu spellings need owner review.
  var FLOWERS = [["Zinnia","زینیا","Zinnia"],["Cosmos","کاسموس","Cosmos"],["Morning Glory","مارننگ گلوری","Morning Glory 10 clr"],["Portulaca","پورٹولاکا","Portulaca grandiflora"],["Vinca","ونکا","Vinca"],["Yellow Celosia","پیلا سیلوشیا","Celosia Yellow"],["Phlox","فلاکس","Phlox"],["Hollyhock","ہولی ہاک","Hollyhock"],["Gaillardia","گیلارڈیا","Gaillardia"],["Gazania","گزانیا","Gazania"],["Wild Pansy","وائلڈ پینزی","Wild Pensy"],["Nigella","نائجیلا","Nigella"],["Marigold","گیندا","South African Marigold"],["Sunflower","سورج مکھی","Sunflower"]];
  // Approved vegetable list, copied unchanged from the published OFFER v31 text.
  var VEGETABLES = { en: "Lettuce, Spinach, Carrot, Radish, Cherry Radish, Turnip, Cauliflower, Cabbage, Broccoli, Peas, Fenugreek, Coriander, Onion, Tomato, Chili, and Shimla Chili", ur: "سلاد پتا، پالک، گاجر، مولی، سلاد مولی، شلجم، پھول گوبھی، بند گوبھی، بروکلی، مٹر، میتھی، دھنیا، پیاز، ٹماٹر، ہری مرچ اور شملہ مرچ" };
  var flowerList = function (lang) { return FLOWERS.map(function (f) { return f[lang === "ur" ? 1 : 0]; }).join(lang === "ur" ? "، " : ", "); };

  function money(lang, n) { return lang === "ur" ? n + " روپے" : "Rs." + n; }

  function quote(sel, cfg) {
    cfg = cfg || CONFIG;
    var offer = cfg.offers[sel.offer];
    if (!offer) throw new Error("INVALID_OFFER");
    if (typeof sel.fertilizer !== "boolean") throw new Error("INVALID_FERTILIZER");
    if (!Object.prototype.hasOwnProperty.call(cfg.delivery, sel.province)) throw new Error("INVALID_PROVINCE");
    if (sel.payment !== "ADVANCE" && sel.payment !== "COD") throw new Error("INVALID_PAYMENT");
    var q = { seedPkr: offer.seedPkr, fertilizerPkr: sel.fertilizer ? cfg.fertilizerPkr : 0, deliveryPkr: cfg.delivery[sel.province], codFeePkr: sel.payment === "COD" ? cfg.codFeePkr : 0 };
    q.totalPkr = q.seedPkr + q.fertilizerPkr + q.deliveryPkr + q.codFeePkr;
    return q;
  }

  // Mirrors packages/core/src/domain.ts (FlowSubmission and MOBILE_CONTACT_NUMBER_PATTERN).
  var LIMITS = { fullName: [2, 120], deliveryAddress: [5, 500], nearbyPlace: [2, 160], city: [2, 100] };
  var MOBILE = /^03[0-9]{2}-?[0-9]{7}$/;
  function validateDetails(d) {
    for (var key in LIMITS) {
      var v = String(d[key] == null ? "" : d[key]).trim();
      if (v.length < LIMITS[key][0] || v.length > LIMITS[key][1]) return key;
    }
    return MOBILE.test(String(d.contactNumber == null ? "" : d.contactNumber).trim()) ? null : "contactNumber";
  }
  var FIELD_ERROR = {
    en: { fullName: "Please enter your full name.", deliveryAddress: "Please enter the complete address.", nearbyPlace: "Please enter a nearby famous place.", city: "Please enter your city.", contactNumber: "Enter a mobile number like 03XXXXXXXXX." },
    ur: { fullName: "اپنا پورا نام لکھیں۔", deliveryAddress: "مکمل پتہ لکھیں۔", nearbyPlace: "قریبی مشہور جگہ لکھیں۔", city: "اپنا شہر لکھیں۔", contactNumber: "موبائل نمبر 03XXXXXXXXX کی طرح لکھیں۔" }
  };

  /* Owner (2026-12-29): Urdu reads right to left and is right aligned, English left to right. Flow JSON has no alignment
     property, so every displayed line starts with the Unicode direction mark of its language. Ids, pictures, numbers
     sent back to the server and ${...} bindings are left alone. */
  function directed(lang, value, key) {
    if (typeof value === "string") {
      if (/^(id|image|name|order_number|payload|offer|fertilizer|province|payment|method)$/.test(key || "") || value === "" || value === "-" || /^[A-Z_]+$/.test(value) || /^\$\{.*\}$/.test(value)) return value;
      var mark = lang === "ur" ? "\u200F" : "\u200E";
      return value.split("\n").map(function (line) { return mark + line; }).join("\n");
    }
    if (Array.isArray(value)) return value.map(function (item) { return directed(lang, item, key); });
    if (value && typeof value === "object") { var out = {}; Object.keys(value).forEach(function (k) { out[k] = directed(lang, value[k], k); }); return out; }
    return value;
  }

  /* Owner (2026-12-29): one tap on an option moves to the next step. NavigationList is the Flow component that does this;
     it cannot share a screen with anything else, so its label and description carry the screen text. */
  function navItem(field, id, title, description, metadata, image) {
    var main = { title: title };
    if (description) main.description = description;
    if (metadata) main.metadata = metadata;
    var payload = {}; payload[field] = id;
    var out = { id: id, "main-content": main, "on-click-action": { name: "data_exchange", payload: payload } };
    if (image) out.start = { image: image };
    return out;
  }

  // Shown at the foot of every screen (owner, 2026-12-29).
  var SHOP = { en: "Garden Shop · WhatsApp 03124093162", ur: "Garden Shop · واٹس ایپ 03124093162" };

  // Heading of a free offer in the list; the order summary keeps OFFER_TEXT, which already states the price.
  var FREE_TITLE = { en: { VEG5: "5 Free Vegetable Packs", FLOWER5: "5 Free Flower Packs" }, ur: { VEG5: "5 فری سبزی پیکٹ", FLOWER5: "5 فری پھول پیکٹ" } };

  var OFFER_TEXT = {
    en: { VEG5: ["5 Vegetable Seed Packs", "Seasonal. See list below."], FLOWER5: ["5 Flower Seed Packs", "Seasonal. See list below."], MIXED10: ["10 Mixed Packs (5+5)", "5 vegetable + 5 flower."] },
    ur: { VEG5: ["سبزی کے بیج: 5 پیکٹ", "موسمی۔ فہرست نیچے ہے۔"], FLOWER5: ["پھولوں کے بیج: 5 پیکٹ", "موسمی۔ فہرست نیچے ہے۔"], MIXED10: ["مکس 10 پیکٹ (5+5)", "5 سبزی + 5 پھول۔"] }
  };

  /* Mock of the Flow data endpoint. Request and response shapes follow Meta's data_exchange contract.
     The draft is held server-side per flow_token: the client never sends a price and none is trusted. */
  function createEndpoint(lang, images, cfg) {
    cfg = cfg || CONFIG;
    var T = function (en, ur) { return lang === "ur" ? ur : en; };
    var m = function (n) { return money(lang, n); };
    var sessions = {};
    var orders = {};
    var sequence = 0;
    var prov = function (p) { return T(p, PROVINCE_UR[p]); };
    function screen(name, data, error) {
      if (error) data.error_message = error;
      return { screen: name, data: directed(lang, data) };
    }
    var build = {
      OFFER: function () {
        // Owner (2026-12-29): the three offers first, the seed details under them.
        return {
          offers: Object.keys(cfg.offers).map(function (id) {
            var price = cfg.offers[id].seedPkr;
            var item = { id: id, title: (!price && FREE_TITLE[lang][id]) || OFFER_TEXT[lang][id][0], description: OFFER_TEXT[lang][id][1], image: (images && images[id]) || "" };
            if (price) item.metadata = T("Seeds Rs." + price, "بیج " + price + " روپے");
            return item;
          }),
          vegetable_list: T("Subject to availability: " + VEGETABLES.en + ".", "دستیابی کے مطابق: " + VEGETABLES.ur + "۔"),
          flower_list: T("Subject to availability: " + flowerList("en") + ".", "دستیابی کے مطابق: " + flowerList("ur") + "۔")
        };
      },
      FERTILIZER: function (s) {
        var price = cfg.fertilizerPkr, free = !cfg.offers[s.offer || "VEG5"].seedPkr;
        return {
          image: (images && images.FERTILIZER) || "",
          text: T("For bigger fruits & vegetables, and more vibrant flowers, use our Micronutrients Fertilizer!\n\n✅ " + m(price) + "\n✅ Bigger fruits & veggies\n✅ Better taste\n✅ More flowers 🌸\n\nWant to add it? Or continue with your seeds only.",
            "بڑے پھل اور سبزیاں، اور زیادہ پھول پانے کے لیے ہمارا مائیکرو نیوٹرینٹس فرٹیلائزر استعمال کریں۔\n\n✅ صرف " + m(price) + "\n✅ بڑے پھل اور سبزیاں\n✅ بہتر ذائقہ\n✅ زیادہ پھول 🌸\n\nشامل کرنا چاہیں؟ یا صرف بیج کے ساتھ جاری رکھیں۔"),
          usage: T("How to use:\nSpray: mix 2–3 grams in 1–2 litres of water and spray every 15 days.\nFlooding: mix 3–4 grams in 20 litres of water and flood the plants.", "استعمال کا طریقہ:\nاسپرے: 2 سے 3 گرام 1 سے 2 لیٹر پانی میں ملا کر ہر 15 دن بعد اسپرے کریں۔\nپانی کے ساتھ: 3 سے 4 گرام 20 لیٹر پانی میں ملا کر پودوں کو پانی دیں۔"),
          add_label: T("Add it — " + m(price), "شامل کریں — " + m(price)),
          skip_label: free ? T("🌱 Free Seeds Only", "🌱 صرف فری بیج") : T("🌱 Seeds Only", "🌱 صرف بیج")
        };
      },
      PROVINCE: function () {
        return { label: T("Select your province", "اپنا صوبہ منتخب کریں"), description: SHOP[lang], items: Object.keys(cfg.delivery).map(function (p) {
          return navItem("province", p, prov(p), "", T("Delivery ", "ڈلیوری ") + m(cfg.delivery[p]));
        }) };
      },
      DETAILS: function () { return {}; },
      PAYMENT: function (s) {
        var a = quote({ offer: s.offer, fertilizer: s.fertilizer, province: s.province, payment: "ADVANCE" }, cfg);
        var c = quote({ offer: s.offer, fertilizer: s.fertilizer, province: s.province, payment: "COD" }, cfg);
        return { label: T("How will you pay?", "ادائیگی کیسے کریں گے؟"), description: SHOP[lang], items: [
          navItem("payment", "ADVANCE", T("Advance: ", "ایڈوانس ادائیگی: ") + m(a.totalPkr), "", T("Pay by JazzCash, Easypaisa or Bank Transfer in Advance. Save " + m(cfg.codFeePkr) + ".", "جاز کیش، ایزی پیسہ یا بینک ٹرانسفر سے ایڈوانس ادا کریں۔ " + m(cfg.codFeePkr) + " بچائیں۔")),
          navItem("payment", "COD", T("Cash on Delivery: ", "ڈلیوری پر ادائیگی: ") + m(c.totalPkr), "", T("Includes " + m(cfg.codFeePkr) + " cash collection fee. Pay Cash on Delivery.", m(cfg.codFeePkr) + " کیش کلیکشن فیس شامل ہے۔ ڈلیوری پر ادائیگی کریں۔"))
        ] };
      },
      METHOD: function (s) {
        var a = quote({ offer: s.offer, fertilizer: s.fertilizer, province: s.province, payment: "ADVANCE" }, cfg);
        var codTotal = a.totalPkr + cfg.codFeePkr;
        return { label: T("Advance amount: ", "ایڈوانس ادائیگی: ") + m(a.totalPkr),
          description: (cfg.codFallbackActive
            ? T("⚠️ If payment is not made within 30 minutes, your order will be dispatched on Cash on Delivery with an additional " + m(cfg.codFeePkr) + " cash collection fee. Total COD amount: " + m(codTotal) + ".",
              "⚠️ اگر 30 منٹ کے اندر ایڈوانس ادائیگی نہ کی گئی تو آپ کا آرڈر ڈلیوری پر ادائیگی پر بھیج دیا جائے گا، جس میں " + m(cfg.codFeePkr) + " اضافی کیش کلیکشن فیس شامل ہوگی۔ ڈلیوری پر کل ادائیگی: " + m(codTotal) + "۔")
            : T("Choose your payment method.", "ادائیگی کا طریقہ منتخب کریں۔")) + "\n" + SHOP[lang],
          items: Object.keys(cfg.methods).filter(function (k) { return cfg.methods[k]; }).map(function (k) { return navItem("method", k, METHOD_NAME[lang][k]); }) };
      },
      SUMMARY: function (s) {
        var q = quote(s, cfg);
        s.quoted = q.totalPkr;
        var lines = [
          OFFER_TEXT[lang][s.offer][0] + " — " + (q.seedPkr ? m(q.seedPkr) : T("FREE", "فری")),
          T("Micronutrients Fertilizer", "مائیکرو نیوٹرینٹس فرٹیلائزر") + " — " + (q.fertilizerPkr ? m(q.fertilizerPkr) : T("not added", "شامل نہیں")),
          T("Delivery", "ڈلیوری") + " (" + prov(s.province) + ") — " + m(q.deliveryPkr)
        ];
        if (q.codFeePkr) lines.push(T("COD collection fee", "کیش کلیکشن فیس") + " — " + m(q.codFeePkr));
        var cod = s.payment === "COD";
        return {
          lines: lines.join("\n"),
          total: T("Total: ", "کل رقم: ") + m(q.totalPkr),
          pay: cod ? T("Cash on Delivery — pay the courier or postman.", "ڈلیوری پر ادائیگی — پارسل ملنے پر۔") : T("Advance by ", "ایڈوانس ادائیگی: ") + METHOD_NAME[lang][s.method],
          deliver_to: [s.details.fullName, s.details.contactNumber, s.details.deliveryAddress, s.details.nearbyPlace, s.details.city + ", " + prov(s.province)].join("\n"),
          cta: cod ? T("Confirm COD " + m(q.totalPkr), "تصدیق ڈلیوری پر ادائیگی " + m(q.totalPkr)) : T("Confirm order " + m(q.totalPkr), "آرڈر تصدیق " + m(q.totalPkr))
        };
      },
      RESULT: function (s) {
        var cod = s.payment === "COD";
        return {
          heading: cod ? T("Order confirmed", "آرڈر کنفرم ہو گیا") : T("Order placed — payment due", "آرڈر درج — ادائیگی باقی"),
          reference: T("Order: ", "آرڈر: ") + s.orderNumber,
          instructions: cod
            ? T("Keep " + m(s.quoted) + " in cash. Pay Cash on Delivery.", m(s.quoted) + " نقد تیار رکھیں۔ ڈلیوری پر ادائیگی کریں۔")
            : T("Pay " + m(s.quoted) + " by " + METHOD_NAME[lang][s.method] + ". Account details and QR arrive in this chat. Then send your receipt or transaction ID here. Your order is not marked paid until we verify it.",
              METHOD_NAME[lang][s.method] + " سے " + m(s.quoted) + " ادا کریں۔ اکاؤنٹ کی تفصیل اور QR اسی چیٹ میں آئیں گے۔ پھر رسید یا ٹرانزیکشن آئی ڈی یہاں بھیجیں۔ تصدیق تک آرڈر ادا شدہ نہیں ہوگا۔"),
          order_number: s.orderNumber
        };
      }
    };
    function show(name, s, error) { return screen(name, build[name](s), error); }

    function handle(req) {
      var token = req.flow_token;
      if (!token) return show("OFFER", {}, "FLOW_TOKEN_INVALID");
      var s = sessions[token] || (sessions[token] = { at: "OFFER" });
      // One token creates at most one order: any repeat or late step shows the stored result.
      if (orders[token]) return show("RESULT", orders[token]);
      if (req.action === "INIT") { s.at = "OFFER"; return show("OFFER", s); }
      if (req.action === "BACK") { s.at = req.screen; return show(req.screen, s); }
      var d = req.data || {};
      var here = req.screen;
      var prerequisites = { FERTILIZER: ["offer"], PROVINCE: ["offer", "fertilizer"], DETAILS: ["offer", "fertilizer", "province"], PAYMENT: ["offer", "fertilizer", "province", "details"], METHOD: ["offer", "fertilizer", "province", "details", "payment"], SUMMARY: ["offer", "fertilizer", "province", "details", "payment"] };
      var missing = (prerequisites[here] || []).some(function (k) { return s[k] === undefined; });
      if (missing) return show("OFFER", s, T("Please start again.", "دوبارہ شروع کریں۔"));
      var choose = T("Please choose an option.", "ایک انتخاب کریں۔");
      if (here === "OFFER") {
        if (!cfg.offers[d.offer]) return show("OFFER", s, choose);
        s.offer = d.offer; return show("FERTILIZER", s);
      }
      if (here === "FERTILIZER") {
        if (d.fertilizer !== "yes" && d.fertilizer !== "no") return show("FERTILIZER", s, choose);
        s.fertilizer = d.fertilizer === "yes"; return show("PROVINCE", s);
      }
      if (here === "PROVINCE") {
        if (!Object.prototype.hasOwnProperty.call(cfg.delivery, d.province)) return show("PROVINCE", s, choose);
        s.province = d.province; return show("DETAILS", s);
      }
      if (here === "DETAILS") {
        var bad = validateDetails(d);
        if (bad) return show("DETAILS", s, FIELD_ERROR[lang][bad]);
        s.details = { fullName: d.fullName.trim(), contactNumber: d.contactNumber.trim().replace("-", ""), deliveryAddress: d.deliveryAddress.trim(), nearbyPlace: d.nearbyPlace.trim(), city: d.city.trim() };
        return show("PAYMENT", s);
      }
      if (here === "PAYMENT") {
        if (d.payment !== "ADVANCE" && d.payment !== "COD") return show("PAYMENT", s, choose);
        s.payment = d.payment; delete s.method;
        return show(d.payment === "COD" ? "SUMMARY" : "METHOD", s);
      }
      if (here === "METHOD") {
        if (s.payment !== "ADVANCE" || !cfg.methods[d.method]) return show("METHOD", s, T("That method is not available.", "یہ طریقہ دستیاب نہیں۔"));
        s.method = d.method; return show("SUMMARY", s);
      }
      if (here === "SUMMARY") {
        if (s.payment === "ADVANCE" && !cfg.methods[s.method]) return show("METHOD", s, choose);
        // Price or tariff changed since the summary was shown: show the new total, create nothing.
        if (quote(s, cfg).totalPkr !== s.quoted) return show("SUMMARY", s, T("The price was updated. Please check the new total.", "قیمت تبدیل ہوئی ہے۔ نئی رقم دیکھیں۔"));
        sequence += 1;
        s.orderNumber = "GFS-SAMPLE-" + String(sequence).padStart(4, "0");
        orders[token] = s;
        return show("RESULT", s);
      }
      return show("OFFER", s);
    }
    return { handle: handle, orders: orders, sessions: sessions };
  }

  /* Flow JSON draft. One builder for both languages, so structure and routing cannot drift apart. */
  function flowJson(lang, images) {
    var T = function (en, ur) { return lang === "ur" ? ur : en; };
    var str = function (example) { return { type: "string", __example__: example }; };
    // Meta checks the declared type of every nested list field, so the schema follows the example's shape.
    var shape = function (value) {
      if (value === null || typeof value !== "object") return { type: typeof value === "boolean" ? "boolean" : "string" };
      var props = {};
      Object.keys(value).forEach(function (key) { props[key] = shape(value[key]); });
      return { type: "object", properties: props };
    };
    var list = function (example) {
      var all = {};
      example.forEach(function (item) { Object.keys(item).forEach(function (key) { all[key] = item[key]; }); });
      return { type: "array", items: shape(all), __example__: example };
    };
    var endpoint = createEndpoint(lang, images || { VEG5: "iVBORw0KGgo=", FLOWER5: "iVBORw0KGgo=", MIXED10: "iVBORw0KGgo=" });
    var sample = {}, t = "example", step = function (screen, data) { var r = endpoint.handle({ action: "data_exchange", screen: screen, data: data, flow_token: t }); sample[r.screen] = r.data; };
    sample.OFFER = endpoint.handle({ action: "INIT", flow_token: t }).data;
    step("OFFER", { offer: "MIXED10" }); step("FERTILIZER", { fertilizer: "yes" }); step("PROVINCE", { province: "Punjab" });
    step("DETAILS", { fullName: "Sample Name", contactNumber: "03000000000", deliveryAddress: "House 1, Sample Street", nearbyPlace: "Sample Chowk", city: "Sample City" });
    step("PAYMENT", { payment: "ADVANCE" }); step("METHOD", { method: "JAZZCASH" }); step("SUMMARY", {});

    var exchange = function (payload) { return { name: "data_exchange", payload: payload }; };
    var footer = function (label, payload) { return { type: "Footer", label: label, "on-click-action": exchange(payload) }; };
    var next = T("Continue", "آگے بڑھیں"); // only the delivery-details form needs a button
    var nav = function (name, label, description, source, large) {
      var c = { type: "NavigationList", name: name, label: label, "list-items": source };
      if (description) c.description = description;
      if (large) c["media-size"] = "large";
      return c;
    };
    var input = function (name, label, type, max, helper) {
      var c = { type: "TextInput", name: name, label: label, "input-type": type, "max-chars": max, required: true };
      if (helper) c["helper-text"] = helper;
      return c;
    };
    var caption = function (text) { return { type: "TextCaption", text: text }; };
    function screenDef(id, title, children, data, extra) {
      var schema = {};
      Object.keys(data).forEach(function (k) {
        var v = data[k];
        schema[k] = Array.isArray(v) ? list(v) : typeof v === "boolean" ? { type: "boolean", __example__: v } : str(v);
      });
      var out = { id: id, title: directed(lang, title) };
      if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
      out.data = schema;
      // Screens with other components carry the shop line at the foot; list screens carry it in the list's text.
      if (!children.some(function (c) { return c.type === "NavigationList"; })) {
        var at = children.length && children[children.length - 1].type === "Footer" ? children.length - 1 : children.length;
        children = children.slice(0, at).concat([caption(SHOP[lang])], children.slice(at));
      }
      out.layout = { type: "SingleColumnLayout", children: children.map(function (child) {
        var copy = {};
        Object.keys(child).forEach(function (k) { copy[k] = /^(label|text|helper-text)$/.test(k) ? directed(lang, child[k]) : child[k]; });
        return copy;
      }) };
      return out;
    }
    var screens = [
      screenDef("OFFER", T("Choose your seeds", "بیج منتخب کریں"), [
        { type: "RadioButtonsGroup", name: "offer", label: T("Seed offer", "بیج کی پیشکش"), required: true, "data-source": "${data.offers}", "media-size": "large" },
        { type: "TextSubheading", text: T("Vegetable Seeds", "سبزی کے بیج") }, caption("${data.vegetable_list}"),
        { type: "TextSubheading", text: T("Flower Seeds", "پھولوں کے بیج") }, caption("${data.flower_list}"),
        footer(next, { offer: "${form.offer}" })
      ], sample.OFFER),
      screenDef("FERTILIZER", T("Micronutrients Fertilizer", "مائیکرو نیوٹرینٹس"), [
        { type: "Image", src: "${data.image}", height: 300, "scale-type": "contain" },
        { type: "TextBody", text: "${data.text}" },
        { type: "TextBody", text: "${data.usage}" },
        { type: "EmbeddedLink", text: "${data.skip_label}", "on-click-action": exchange({ fertilizer: "no" }) },
        // WhatsApp colours only the footer button and allows one per screen.
        footer("${data.add_label}", { fertilizer: "yes" })
      ], sample.FERTILIZER),
      screenDef("PROVINCE", T("Delivery province", "صوبہ منتخب کریں"), [nav("province", "${data.label}", "${data.description}", "${data.items}")], sample.PROVINCE),
      screenDef("DETAILS", T("Delivery details", "ڈلیوری کی تفصیل"), [
        input("fullName", T("Full name", "پورا نام"), "text", 80),
        input("contactNumber", T("Mobile number", "موبائل نمبر"), "phone", 12, "03XXXXXXXXX"),
        { type: "TextArea", name: "deliveryAddress", label: T("Complete address", "مکمل پتہ"), "max-length": 500, required: true },
        input("nearbyPlace", T("Nearby famous place", "قریبی مشہور جگہ"), "text", 80),
        input("city", T("City", "شہر"), "text", 80),
        footer(next, { fullName: "${form.fullName}", contactNumber: "${form.contactNumber}", deliveryAddress: "${form.deliveryAddress}", nearbyPlace: "${form.nearbyPlace}", city: "${form.city}" })
      ], sample.DETAILS),
      screenDef("PAYMENT", T("Payment", "ادائیگی"), [nav("payment", "${data.label}", "${data.description}", "${data.items}")], sample.PAYMENT),
      screenDef("METHOD", T("Advance payment", "ایڈوانس ادائیگی"), [nav("method", "${data.label}", "${data.description}", "${data.items}")], sample.METHOD),
      screenDef("SUMMARY", T("Check your order", "آرڈر چیک کریں"), [
        { type: "TextBody", text: "${data.lines}" },
        { type: "TextHeading", text: "${data.total}" },
        { type: "TextBody", text: "${data.pay}" },
        { type: "TextSubheading", text: T("Deliver to", "ڈلیوری کا پتہ") },
        { type: "TextBody", text: "${data.deliver_to}" },
        footer("${data.cta}", {})
      ], sample.SUMMARY),
      screenDef("RESULT", T("Your order", "آپ کا آرڈر"), [
        { type: "TextHeading", text: "${data.heading}" },
        { type: "TextSubheading", text: "${data.reference}" },
        { type: "TextBody", text: "${data.instructions}" },
        { type: "Footer", label: T("Done", "مکمل"), "on-click-action": { name: "complete", payload: { order_number: "${data.order_number}" } } }
      ], sample.RESULT, { terminal: true, success: true })
    ];
    return {
      version: "7.3",
      data_api_version: "4.0",
      routing_model: { OFFER: ["FERTILIZER"], FERTILIZER: ["PROVINCE"], PROVINCE: ["DETAILS"], DETAILS: ["PAYMENT"], PAYMENT: ["METHOD", "SUMMARY"], METHOD: ["SUMMARY"], SUMMARY: ["RESULT"], RESULT: [] },
      screens: screens
    };
  }

  /* Renders one Flow JSON screen plus endpoint data as HTML for the preview. */
  function renderScreen(screen, data, values) {
    values = values || {};
    var esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var bind = function (v) { var m = /^\$\{data\.(\w+)\}$/.exec(v); return m ? data[m[1]] : v; };
    var footer = "", body = screen.layout.children.map(function (c) {
      if (c.visible !== undefined && !bind(c.visible)) return "";
      if (c.type === "Footer") {
        var sent = c["on-click-action"].payload || {};
        footer = '<button type="button" class="cta"' + (sent.fertilizer === "yes" ? ' data-field="fertilizer" data-id="yes"' : "") + ">" + esc(bind(c.label)) + "</button>"; return "";
      }
      if (/^Text(Heading|Subheading|Body|Caption)$/.test(c.type)) return '<p class="' + c.type + '" dir="auto">' + esc(bind(c.text)) + "</p>";
      if (c.type === "Image") return '<img class="pic" alt="" src="data:image/jpeg;base64,' + bind(c.src) + '">';
      if (c.type === "EmbeddedLink") {
        var payload = c["on-click-action"].payload, field = Object.keys(payload)[0];
        return '<button type="button" class="opt" data-field="' + field + '" data-id="' + esc(payload[field]) + '"><b dir=auto>' + esc(bind(c.text)) + "</b></button>";
      }
      if (c.type === "NavigationList") {
        return '<div class="nav"><p class="TextSubheading" dir="auto">' + esc(bind(c.label)) + "</p>" + (c.description ? '<p class="TextCaption" dir="auto">' + esc(bind(c.description)) + "</p>" : "") + bind(c["list-items"]).map(function (o) {
          var main = o["main-content"], payload = o["on-click-action"].payload, field = Object.keys(payload)[0];
          return '<button type="button" class="opt" data-field="' + field + '" data-id="' + esc(payload[field]) + '">' + (o.start ? '<img alt="" src="data:image/jpeg;base64,' + o.start.image + '">' : "") + "<span><b dir=auto>" + esc(main.title) + "</b>" + (main.description ? "<small dir=auto>" + esc(main.description) + "</small>" : "") + (main.metadata ? "<em dir=auto>" + esc(main.metadata) + "</em>" : "") + "</span></button>";
        }).join("") + "</div>";
      }
      if (c.type === "RadioButtonsGroup") {
        return "<fieldset><legend>" + esc(c.label) + "</legend>" + bind(c["data-source"]).map(function (o) {
          return '<label class="opt">' + (o.image ? '<img alt="" src="data:image/jpeg;base64,' + o.image + '">' : "") + "<span><b dir=auto>" + esc(o.title) + "</b>" + (o.description ? "<small dir=auto>" + esc(o.description) + "</small>" : "") + (o.metadata ? "<em dir=auto>" + esc(o.metadata) + "</em>" : "") + '</span><input type="radio" name="' + c.name + '" value="' + esc(o.id) + '"' + (values[c.name] === o.id ? " checked" : "") + "></label>";
        }).join("") + "</fieldset>";
      }
      var helper = c["helper-text"] ? "<small>" + esc(c["helper-text"]) + "</small>" : "";
      if (c.type === "TextArea") return '<label class="field">' + esc(c.label) + '<textarea dir="auto" name="' + c.name + '" maxlength="' + c["max-length"] + '">' + esc(values[c.name] || "") + "</textarea>" + helper + "</label>";
      if (c.type === "TextInput") return '<label class="field">' + esc(c.label) + '<input dir="auto" name="' + c.name + '" type="' + (c["input-type"] === "phone" ? "tel" : "text") + '" maxlength="' + c["max-chars"] + '" value="' + esc(values[c.name] || "") + '">' + helper + "</label>";
      return "<p>[unsupported " + esc(c.type) + "]</p>";
    }).join("");
    return { title: screen.title, body: body, footer: footer };
  }

  var api = { CONFIG: CONFIG, FLOWERS: FLOWERS, FLOWER_MASTER: FLOWER_MASTER, VEGETABLES: VEGETABLES, OFFER_TEXT: OFFER_TEXT, quote: quote, validateDetails: validateDetails, createEndpoint: createEndpoint, flowJson: flowJson, renderScreen: renderScreen, money: money };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.GFSFlow = api;
})(this);
