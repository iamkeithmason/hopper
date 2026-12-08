// Builds app/icons/ph/ from Phosphor Icons (MIT, @phosphor-icons/core), duotone weight, for project icons (8 Dec 2026).
// Each icon becomes <name>.svg with two symbols the app overprints: #f, the light fill shape (printed in the project's
// ink), and #l, the outline (printed in the page's ink, a touch out of register). index.json lists every icon with its
// search words; brand logos are left out.
//   cd /tmp && npm pack @phosphor-icons/core@2.1.1 && mkdir ph && tar xzf phosphor-icons-core-2.1.1.tgz -C ph
//   node ops/build_project_icons.mjs /tmp/ph/package
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pkg = process.argv[2];
if (!pkg) { console.error("usage: node ops/build_project_icons.mjs <unpacked @phosphor-icons/core package>"); process.exit(2); }
const out = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "app", "icons", "ph");
const { icons } = await import(pathToFileURL(path.join(pkg, "dist", "index.mjs")).href);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const list = [];
for (const ic of icons) {
  if (ic.categories.includes("brands")) continue;
  const file = path.join(pkg, "assets", "duotone", `${ic.name}-duotone.svg`);
  if (!fs.existsSync(file)) continue;
  const body = fs.readFileSync(file, "utf8").replace(/^<svg[^>]*>|<\/svg>\s*$/g, "");
  const els = body.match(/<(path|circle|rect|polygon|polyline|line|ellipse)\b[^>]*\/>/g) || [];
  const fill = els.filter((e) => e.includes('opacity="0.2"')).map((e) => e.replace(' opacity="0.2"', "")).join("");
  const line = els.filter((e) => !e.includes('opacity="0.2"')).join("");
  fs.writeFileSync(path.join(out, `${ic.name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="f" viewBox="0 0 256 256">${fill}</symbol><symbol id="l" viewBox="0 0 256 256">${line}</symbol></svg>\n`);
  const words = [...new Set([...ic.name.split("-"), ...ic.tags.filter((t) => !t.startsWith("*"))])].join(" ");
  list.push([ic.name, words]);
}
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(list));
fs.writeFileSync(path.join(out, "LICENSE.txt"), fs.readFileSync(path.join(pkg, "LICENSE"), "utf8"));
console.log(`${list.length} icons written to ${out}`);
