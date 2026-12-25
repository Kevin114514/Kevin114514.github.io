import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Only used for a local, movable preview. A normal Pages build keeps clean public URLs.
const dir = fileURLToPath(new URL("../dist/", import.meta.url));
function walk(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const p = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(p) : [p];
  });
}
function localize(value, prefix, asPage = false) {
  if (!value.startsWith("/") || value.startsWith("//")) return value;
  const match = /^([^?#]*)([?#].*)?$/.exec(value);
  const pathname = match[1];
  return prefix + pathname.slice(1) + (asPage && pathname.endsWith("/") ? "index.html" : "") + (match[2] || "");
}
for (const file of walk(dir)) {
  const ext = path.extname(file);
  if (ext !== ".html" && ext !== ".css") continue;
  const folder = path.dirname(file);
  const prefix = (path.relative(folder, dir).replace(/\\/g, "/") || ".") + "/";
  let text = fs.readFileSync(file, "utf8");
  if (ext === ".html") {
    // Local index files have different relative roots; use full-page navigation in this preview.
    text = text.replace(/<a(?=\s)(?![^>]*\bdata-no-swup\b)/g, "<a data-no-swup");
    text = text.replace(/<head(?:\s[^>]*)?>/i, (tag) => tag + `<meta name="preview-root" content="${prefix}">`);
    text = text.replace(/\b(href|src|component-url|renderer-url|before-hydration-url)="(\/(?!\/)[^"<>]*)"/g,
      (_, attr, value) => `${attr}="${localize(value, prefix, attr === "href")}"`);
    text = text.replace(/"\/pagefind\/pagefind\.js"/g, `"${prefix}pagefind/pagefind.js"`);
  } else {
    text = text.replace(/url\((['"]?)(\/(?!\/)[^)'"\s]+)\1\)/g,
      (_, quote, value) => `url(${quote}${localize(value, prefix)}${quote})`);
  }
  fs.writeFileSync(file, text);
}
console.log("Prepared relocatable Fuwari preview with explicit index routes.");
