// Synthetic customer journeys used on both sides. Names, addresses and numbers are invented.
export type Step = { text: string } | { button: string } | { list: string } | { image: true } | { wait: number };
export type Journey = { name: string; steps: Step[]; noReferral?: boolean };

const t = (text: string): Step => ({ text });
const b = (button: string): Step => ({ button });
const details = (city = "Lahore"): Step[] => [t("Synthetic Customer"), t("House 1 Synthetic Street"), t("Synthetic Park"), t(city), t("03001234567")];
const toReview = (lang: "EN" | "UR", extra: "ADD_FERTILIZER" | "SEEDS_ONLY", province = "PROVINCE_PUNJAB", city = "Lahore"): Step[] =>
  [t("hi"), b(`LANG_${lang}`), b("CONTINUE_ORDER"), b(extra), b(province), ...details(city)];
const cod = (lang: "EN" | "UR", extra: "ADD_FERTILIZER" | "SEEDS_ONLY", province?: string, city?: string): Step[] =>
  [...toReview(lang, extra, province, city), b("CONFIRM_ORDER"), b("PAY_COD")];
const advance = (lang: "EN" | "UR", method: string): Step[] =>
  [...toReview(lang, "SEEDS_ONLY"), b("CONFIRM_ORDER"), b("PAY_ADVANCE"), b(method), { image: true }, t("TID 123456789012"), t("STATUS")];

export const JOURNEYS: Journey[] = [
  { name: "EN seeds COD", steps: cod("EN", "SEEDS_ONLY") },
  { name: "EN fertilizer COD", steps: cod("EN", "ADD_FERTILIZER") },
  { name: "UR seeds COD", steps: cod("UR", "SEEDS_ONLY") },
  { name: "UR fertilizer COD", steps: cod("UR", "ADD_FERTILIZER") },
  { name: "EN advance JazzCash with receipt", steps: advance("EN", "PAY_JAZZCASH") },
  { name: "UR advance Easypaisa with receipt", steps: advance("UR", "PAY_EASYPAISA") },
  { name: "EN bank transfer tap", steps: [...toReview("EN", "SEEDS_ONLY"), b("CONFIRM_ORDER"), b("PAY_ADVANCE"), b("PAY_BANK_TRANSFER")] },
  { name: "EN shared fee group, city decides province", steps: cod("EN", "SEEDS_ONLY", "PROVINCE_GROUP_300", "Karachi") },
  { name: "UR shared fee group, city unclear", steps: [...toReview("UR", "ADD_FERTILIZER", "PROVINCE_GROUP_300", "Synthetic Nagar"), b("PROVINCE_SINDH"), b("CONFIRM_ORDER")] },
  { name: "EN Balochistan, city corrects the province", steps: cod("EN", "SEEDS_ONLY", "PROVINCE_BALOCHISTAN", "Lahore") },
  { name: "EN invalid input and recovery", steps: [t("hi"), t("what"), b("LANG_EN"), t("maybe"), b("CONTINUE_ORDER"), t("yes please"), b("SEEDS_ONLY"), t("nowhere"), b("PROVINCE_PUNJAB"), t("1"), t("House 1 Synthetic Street"), t("Synthetic Park"), t("Lahore"), t("12"), t("03001234567"), t("HELP"), t("STATUS")] },
  { name: "UR invalid input", steps: [t("hi"), b("LANG_UR"), t("کیا"), b("CONTINUE_ORDER"), t("ہاں"), b("ADD_FERTILIZER")] },
  { name: "EN repeated buttons and second order", steps: [...cod("EN", "SEEDS_ONLY"), b("PAY_COD"), b("CONFIRM_ORDER"), b("SEEDS_ONLY"), t("START"), b("NEW_ORDER")] },
  { name: "EN cancel before and after order", steps: [...toReview("EN", "SEEDS_ONLY"), b("CONFIRM_ORDER"), t("CANCEL"), t("hi")] },
  { name: "UR cancel and stop", steps: [t("hi"), b("LANG_UR"), b("CONTINUE_ORDER"), t("منسوخ"), t("hi"), t("STOP"), t("hi")] },
  { name: "EN voice of media during a question", steps: [t("hi"), b("LANG_EN"), { image: true }, b("CONTINUE_ORDER"), { image: true }] },
  { name: "EN payment choice left unanswered", steps: [...toReview("EN", "SEEDS_ONLY"), b("CONFIRM_ORDER"), { wait: 10 }, { wait: 10 }, { wait: 5 }, { wait: 6 }, t("STATUS")] },
  { name: "UR advance chosen then silent", steps: [...toReview("UR", "ADD_FERTILIZER"), b("CONFIRM_ORDER"), b("PAY_ADVANCE"), b("PAY_JAZZCASH"), { wait: 10 }, { wait: 10 }, { wait: 5 }, { wait: 6 }, t("STATUS")] },
  { name: "first message is not a greeting keyword", steps: [t("price?")] },
  { name: "first message is a Roman Urdu greeting", steps: [t("Assalam o alaikum")] },
  { name: "first message without an ad referral", noReferral: true, steps: [t("hi"), b("LANG_EN")] }
];
