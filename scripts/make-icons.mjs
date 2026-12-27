/** Draws the app icons (a bowl with steam) from SVG. Run once: node scripts/make-icons.mjs */
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const green = "#047857";

const art = (scale) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <g fill="none" stroke="#fde68a" stroke-width="22" stroke-linecap="round">
      <path d="M192 118c-26 30 26 46 0 82"/>
      <path d="M256 96c-30 36 30 58 0 100"/>
      <path d="M320 118c-26 30 26 46 0 82"/>
    </g>
    <path d="M96 236h320c0 96-64 164-160 164S96 332 96 236z" fill="#fff"/>
    <rect x="194" y="398" width="124" height="26" rx="13" fill="#fff"/>
    <rect x="80" y="220" width="352" height="30" rx="15" fill="#fff"/>
  </g>`;

const icon = (background, scale) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${background}${art(scale)}</svg>`);

const rounded = `<rect width="512" height="512" rx="112" fill="${green}"/>`;
const square = `<rect width="512" height="512" fill="${green}"/>`;

mkdirSync("public/icons", { recursive: true });
const save = (svg, size, name) => sharp(svg).resize(size, size).png().toFile(`public/icons/${name}`);

await save(icon(rounded, 1), 192, "icon-192.png");
await save(icon(rounded, 1), 512, "icon-512.png");
await save(icon(square, 0.78), 512, "maskable-512.png");
await save(icon(square, 0.95), 180, "apple-touch-icon.png");
// Android status bar badge: white shape on transparent.
await save(icon("", 1.15), 72, "badge-72.png");
console.log("Icons written to public/icons");
