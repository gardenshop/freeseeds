// Generates the draft Flow JSON, the preview, the journey matrix, the flower catalogue and the packet illustrations.
// Usage: node design/flow001/build.cjs [node_modules dir containing sharp]
"use strict";
const fs = require("fs");
const path = require("path");
const G = require("./core.cjs");

const dir = __dirname;
const [modules] = process.argv.slice(2);
const sharp = require(modules ? path.join(path.resolve(modules), "sharp") : "sharp");
const assets = path.join(dir, "assets");

// Illustrative packet artwork (no verified photograph exists). Exactly 5, 5 and 10 packets.
const PLANTS = {
  Spinach: ["#2f7d32", "leaf"], Carrot: ["#ef6c00", "root"], Radish: ["#c62828", "round"], Tomato: ["#d84315", "round"], Chili: ["#2e7d32", "pod"],
  Sunflower: ["#f9a825", "flower"], Zinnia: ["#d81b60", "flower"], Cosmos: ["#ab47bc", "flower"], Marigold: ["#fb8c00", "flower"], Portulaca: ["#e53935", "flower"]
};
function icon(color, kind) {
  if (kind === "flower") return Array.from({ length: 10 }, (_, i) => `<ellipse cx="0" cy="-17" rx="7" ry="14" fill="${color}" transform="rotate(${i * 36})"/>`).join("") + '<circle r="9" fill="#5d4037"/>';
  if (kind === "leaf") return [-35, 0, 35].map((a) => `<ellipse cx="0" cy="-10" rx="11" ry="25" fill="${color}" transform="rotate(${a} 0 12)"/>`).join("");
  const stalk = '<path d="M-10 -18 Q0 -34 10 -18" fill="none" stroke="#2e7d32" stroke-width="6"/>';
  if (kind === "root") return `<path d="M-15 -14 L15 -14 L0 30 Z" fill="${color}"/>` + stalk;
  if (kind === "pod") return `<path d="M-4 -16 Q24 0 -10 30 Q6 4 -16 -10 Z" fill="${color}"/>` + stalk;
  return `<circle cy="4" r="21" fill="${color}"/>` + stalk;
}
function packet(name, x, y, w) {
  const [color, kind] = PLANTS[name];
  return `<g transform="translate(${x},${y}) scale(${w / 100})"><rect width="100" height="142" rx="6" fill="#fffdf5" stroke="#8d8a7a" stroke-width="2"/><rect width="100" height="14" rx="6" fill="${color}"/><text x="50" y="36" font-family="Arial" font-size="${name.length > 8 ? 15 : 17}" font-weight="bold" text-anchor="middle" fill="#1b3a26">${name}</text><g transform="translate(50,90)">${icon(color, kind)}</g><text x="50" y="135" font-family="Arial" font-size="10" text-anchor="middle" fill="#5c6b62">SEEDS</text></g>`;
}
const VEG = ["Spinach", "Carrot", "Radish", "Tomato", "Chili"], FLOWER = ["Sunflower", "Zinnia", "Cosmos", "Marigold", "Portulaca"];
function artwork(names) {
  const w = names.length === 5 ? 132 : 84;
  const spots = names.length === 5
    ? [[30, 38], [174, 38], [318, 38], [102, 238], [246, 238]].map(([x, y]) => [x, y])
    : names.map((_, i) => [14 + (i % 5) * 92, 90 + Math.floor(i / 5) * 160]);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"><rect width="480" height="480" fill="#e4efe2"/>${names.map((n, i) => packet(n, spots[i][0], spots[i][1], w)).join("")}<text x="240" y="464" font-family="Segoe UI, Arial" font-size="18" text-anchor="middle" fill="#3d4f45">Illustration · تصویری خاکہ</text></svg>`);
}

async function images() {
  fs.mkdirSync(assets, { recursive: true });
  const sets = { veg5: VEG, flower5: FLOWER, mixed10: [...VEG, ...FLOWER] };
  for (const [file, names] of Object.entries(sets)) await sharp(artwork(names)).jpeg({ quality: 82 }).toFile(path.join(assets, file + ".jpg"));
  const read = (f) => fs.readFileSync(path.join(assets, f)).toString("base64");
  return { VEG5: read("veg5.jpg"), FLOWER5: read("flower5.jpg"), MIXED10: read("mixed10.jpg") };
}

function catalogueDoc() {
  const flags = {
    "Morning Glory 10 clr": ["Name", "'10 clr' read as ten colours"], "Portulaca grandiflora": ["", ""],
    "Pholex": ["Name, duplicate", "probably a misspelling of Phlox, which is also listed"], "Phlox": ["Duplicate", "see Pholex"],
    "Cone Flower": ["Duplicate", "may overlap Coneflower Yellow"], "Coneflower Yellow": ["Duplicate", "may overlap Cone Flower"],
    "Peony": ["Duplicate", "Peony, White Peony and Paeonia lactiflora may overlap"], "White Peony": ["Duplicate", "see Peony"], "Paeonia lactiflora": ["Duplicate", "see Peony"],
    "Jasmine": ["Duplicate", "may overlap Jasmine Flower Rose"], "Jasmine Flower Rose": ["Name", "jasmine or rose is unclear"],
    "Lespediaza Bicolor": ["Name", "usual spelling is Lespedeza bicolor (a shrub)"], "Wild Pensy": ["Name", "usual spelling is Wild Pansy"],
    "Lalic Tree": ["Name", "possibly Lilac"], "Hollandaise": ["Name", "not a recognised plant name to us"], "Golden Flower": ["Name", "too general to identify"],
    "Safflower Camellia": ["Name", "safflower and camellia are different plants"], "Heliotrope Chrysanthemum": ["Name", "heliotrope and chrysanthemum are different plants"],
    "Black Heart Chrysanthemum": ["Name", "trade name to confirm"], "Flame Wood": ["Name", "trade name to confirm"], "Red Thorn Rose": ["Name", "species to confirm"],
    "Strawberry Corn": ["Non-flower", "ornamental maize"], "Sisal": ["Non-flower", "fibre agave"], "Shallots": ["Non-flower", "vegetable"], "Kochia Red": ["Non-flower", "grown for foliage"],
    "Jacaranda": ["Tree or shrub", ""], "Red Magnolia": ["Tree or shrub", ""], "Forsythia": ["Tree or shrub", ""], "Hibiscus": ["Tree or shrub", ""],
    "South African Marigold": ["Mapping", "shown as 'Marigold'; confirm this is the intended marigold"]
  };
  const shown = new Map(G.FLOWERS.map((f) => [f[2], f]));
  if (G.FLOWERS.some((f) => !G.FLOWER_MASTER.includes(f[2]))) throw new Error("promotional variety missing from master list");
  const rows = G.FLOWER_MASTER.map((name, i) => { const s = shown.get(name), f = flags[name] || ["", ""]; return `| ${i + 1} | ${name} | ${s ? s[0] + " / " + s[1] : ""} | ${f[0]} | ${f[1]} |`; });
  return ["# GFS-FLOW-001A flower master catalogue (internal; generated by build.cjs)", "",
    `Owner-supplied list, ${G.FLOWER_MASTER.length} entries, names unchanged. Only the ${G.FLOWERS.length} rows with a "Shown as" value appear to customers. Flags are for owner review; nothing was renamed or removed. No stock is recorded or implied.`, "",
    "| # | Owner's name | Shown as (EN / UR) | Flag | Note |", "|---|---|---|---|---|", ...rows, ""].join("\n");
}

function matrix() {
  const rows = [];
  let n = 0;
  for (const offer of Object.keys(G.CONFIG.offers)) for (const fertilizer of [false, true]) for (const payment of ["ADVANCE", "COD"]) {
    const t = ["Punjab", "Sindh", "Balochistan"].map((province) => G.quote({ offer, fertilizer, province, payment }).totalPkr);
    const q = G.quote({ offer, fertilizer, province: "Punjab", payment });
    n += 1;
    rows.push(`| J${String(n).padStart(2, "0")} | ${offer} | ${fertilizer ? "yes" : "no"} | ${payment} | ${payment === "COD" ? "1-2-3-4-5-7-8" : "1-2-3-4-5-6-7-8"} | ${q.seedPkr} | ${q.fertilizerPkr} | ${q.codFeePkr} | ${t[0]} | ${t[1]} | ${t[2]} |`);
  }
  return ["# GFS-FLOW-001 journey and price matrix (generated by build.cjs; do not edit)", "",
    "PKR. Totals use the owner-confirmed (not yet deployed) offer, fertilizer and COD amounts and the live delivery tariffs (250 / 300 / 350).", "",
    "| Journey | Offer | Fertilizer | Payment | Screens | Seeds | Fert. | COD fee | Total Punjab | Total Sindh, KPK, Islamabad, AJK, GB | Total Balochistan |",
    "|---|---|---|---|---|---|---|---|---|---|---|", ...rows, ""].join("\n");
}

(async () => {
  const img = await images();
  for (const lang of ["en", "ur"]) {
    fs.writeFileSync(path.join(dir, `flow.${lang}.draft.json`), JSON.stringify(G.flowJson(lang, img), null, 2) + "\n");
  }
  const html = fs.readFileSync(path.join(dir, "preview.template.html"), "utf8")
    .replace("/*CORE*/", () => fs.readFileSync(path.join(dir, "core.cjs"), "utf8"))
    .replace("/*IMAGES*/{}", () => JSON.stringify(img));
  fs.writeFileSync(path.join(dir, "preview.html"), html);
  fs.writeFileSync(path.join(dir, "JOURNEYS.md"), matrix());
  fs.writeFileSync(path.join(dir, "FLOWER_CATALOGUE.md"), catalogueDoc());
  console.log("built");
})().catch((e) => { console.error(e.message); process.exit(1); });
