import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detectResponseLanguage, matchResponse, normalizeMessage, parseResponseRules, renderResponseText, responseTextProblem, spokenPricesHold, type MatchContext, type MatchableIntent, type ResponseLanguage, type ResponseRules } from "@gfs/core";

type Starter = { id: string; rules: ResponseRules; ur: string; en: string; urVoice: string; enVoice: string };
const starter = (JSON.parse(readFileSync("design/responses/starter-bank.json", "utf8")) as { intents: Starter[] } | Starter[]);
const list = Array.isArray(starter) ? starter : starter.intents;
const bank: MatchableIntent[] = list.map((item) => ({ id: item.id, rules: item.rules }));
const before: MatchContext = { stage: "BEFORE_ORDER", offer: "STANDARD" };
const ask = (text: string, context: MatchContext = before) => matchResponse(text, bank, context);

describe("GFS-COEX-045 matching against the starter bank", () => {
  it.each<[string, string, ResponseLanguage]>([
    ["How can I order the seeds?", "order.how", "en"], ["order kaise karna hai", "order.how", "ur"], ["آرڈر کیسے کریں؟", "order.how", "ur"], ["Mujhe beej chahiye", "order.how", "ur"],
    ["beej kiven mangwaiye", "order.how", "ur"], ["I don't understand", "help.confused", "en"], ["samajh nahi aa rahi", "help.confused", "ur"], ["مجھے سمجھ نہیں آ رہی", "help.confused", "ur"],
    ["مجھے آرڈر کا بٹن نہیں مل رہا", "help.button_missing", "ur"], ["button nahi aa raha", "help.button_missing", "ur"], ["The button is not working", "help.button_missing", "en"],
    ["kon kon se beej hain", "seeds.varieties", "ur"], ["Which seeds do you have?", "seeds.varieties", "en"], ["بھائی اس کی قیمت کیا ہے", "price.total", "ur"], ["kitne paise hain", "price.total", "ur"], ["Is it free?", "price.total", "en"],
    ["ڈلیوری چارجز کتنے ہیں؟", "delivery.charges", "ur"], ["delivery charges?", "delivery.charges", "en"], ["How many days will delivery take?", "delivery.time", "en"], ["یہ کتنے دن میں ملے گا", "delivery.time", "ur"], ["kab tak milega", "delivery.time", "ur"],
    ["khad kitne ki hai", "fertilizer.info", "ur"], ["کھاد کی قیمت", "fertilizer.info", "ur"], ["Is cash on delivery available?", "cod.info", "en"], ["کیا کیش آنڈلی وی ہو جائے گی", "cod.info", "ur"], ["COD hai?", "cod.info", "ur"],
    ["advance zaroori hai?", "advance.info", "ur"], ["payment kaise karni hai", "payment.how", "ur"], ["How do I pay?", "payment.how", "en"], ["mujhe kisi se baat karni hai", "staff.help", "ur"], ["I want to talk to someone", "staff.help", "en"]
  ])("%s → %s", (text, intentId, language) => expect(ask(text)).toMatchObject({ matched: true, intentId, language }));

  it.each([
    ["جی ہاں ٹھیک ہے کر دیں"], ["ok"], ["Yes ok do it"], ["haan ji"], ["thanks"], ["hello"], ["confirm"], ["👍"],
    ["مجھے آرڈر نہیں کرنا"], ["I do not want to order"], ["mujhe order nahi karna hai"],
    ["میرا نام احمد ہے میں گلی نمبر پانچ محلہ اسلامپورا فیصل آباد میں رہتا ہوں"], ["House 12 street 4 Lahore 03001234567"],
    ["آج موسم بہت اچھا ہے اور بچے سکول گئے ہیں"], ["السلام علیکم مجھے بھی چاہے عادر کیسے کرنا"], ["بیچ کاؤ منگوی"], ["do you sell tractors"]
  ])("%s is never answered", (text) => expect(ask(text).matched).toBe(false));

  it("leaves two questions of equal weight to staff", () => expect(ask("delivery charges and fertilizer price?")).toMatchObject({ matched: false, reason: "CONFLICT" }));
  it("does not match an order question once the order is placed, and tracking only then", () => {
    expect(ask("where is my order", before).matched).toBe(false);
    expect(ask("where is my order", { ...before, stage: "AFTER_ORDER" })).toMatchObject({ matched: true, intentId: "tracking.status" });
  });
  it("never takes one word at a step that waits for details", () => expect(ask("price", { stage: "ORDERING", offer: "STANDARD", detailStep: true }).matched).toBe(false));
  it("uses the chat's language when a short Latin message leaves it open, and the message's language otherwise", () => {
    expect(ask("price?", { ...before, chatLanguage: "ur" })).toMatchObject({ language: "ur" });
    expect(ask("price?", before)).toMatchObject({ language: "en" });
    expect(ask("how can I order the seeds", { ...before, chatLanguage: "ur" })).toMatchObject({ language: "en" });
    expect(ask("قیمت", { ...before, chatLanguage: "en" })).toMatchObject({ language: "ur" });
  });

  it("brings Urdu letter forms, digits and marks to one form", () => {
    expect(normalizeMessage("كيسے؟  ۱۲")).toBe("کیسے 12");
    expect(detectResponseLanguage("order kese karna")).toBe("ur");
  });

  it("refuses rules that could read consent or a number as a question", () => {
    const base = list[0]!.rules;
    for (const keyword of ["yes", "ok", "confirm order", "ہاں جی", "1", "nahi"]) expect(parseResponseRules({ ...base, keywords: [keyword] })).toHaveProperty("error");
    for (const change of [{ keywords: [] }, { languages: [] }, { stages: ["ANY"] }, { action: "CONFIRM_ORDER" }, { priority: 101 }]) expect(parseResponseRules({ ...base, ...change })).toHaveProperty("error");
  });

  it("keeps every starter draft valid, in the right language and with live amounts", () => {
    const prices = { deliveryPunjab: 250, deliveryOther: 300, deliveryBalochistan: 350, codFee: 100, fertilizerPrice: 350, mixedPrice: 250 };
    for (const item of list) {
      expect(parseResponseRules(item.rules), item.id).toHaveProperty("rules");
      for (const [text, language] of [[item.ur, "ur"], [item.en, "en"], [item.urVoice, "ur"], [item.enVoice, "en"]] as const) expect(responseTextProblem(text, language), `${item.id} ${language}`).toBeUndefined();
      expect(renderResponseText(item.ur, prices)).not.toMatch(/[{}]|مفت/);
      // Only answers sent with the button may point to it.
      if (/button|بٹن/i.test(item.ur + item.en + item.urVoice + item.enVoice)) expect(item.rules, item.id).toMatchObject({ stages: ["BEFORE_ORDER"], action: "ORDER_FORM" });
    }
    expect(renderResponseText("Rs.{codFee}", {})).toBeUndefined();
    expect(spokenPricesHold({ codFee: 100 }, { codFee: 125 })).toBe(false);
    expect(spokenPricesHold(undefined, {})).toBe(true);
  });
});
