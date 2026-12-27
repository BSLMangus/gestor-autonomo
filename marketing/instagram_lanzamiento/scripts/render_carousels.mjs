import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(BASE_DIR, "..", "..");
const SHOTS_DIR = path.join(BASE_DIR, "assets", "screenshots");

function toDataUri(filePath, mime = "image/png") {
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function loadFontFaceCss() {
  const fontsDir = path.join(REPO_ROOT, "node_modules", "@fontsource");
  const defs = [
    // Inter: latin + latin-ext en 400/500/600/700 para cubrir acentos, ñ, €, ·, →, etc.
    ["Inter", 400, path.join(fontsDir, "inter", "files", "inter-latin-400-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["Inter", 400, path.join(fontsDir, "inter", "files", "inter-latin-ext-400-normal.woff2"), "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
    ["Inter", 500, path.join(fontsDir, "inter", "files", "inter-latin-500-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["Inter", 500, path.join(fontsDir, "inter", "files", "inter-latin-ext-500-normal.woff2"), "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
    ["Inter", 600, path.join(fontsDir, "inter", "files", "inter-latin-600-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["Inter", 600, path.join(fontsDir, "inter", "files", "inter-latin-ext-600-normal.woff2"), "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
    ["Inter", 700, path.join(fontsDir, "inter", "files", "inter-latin-700-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["Inter", 700, path.join(fontsDir, "inter", "files", "inter-latin-ext-700-normal.woff2"), "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
    // JetBrains Mono: latin en 500/600/700
    ["JetBrains Mono", 500, path.join(fontsDir, "jetbrains-mono", "files", "jetbrains-mono-latin-500-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["JetBrains Mono", 600, path.join(fontsDir, "jetbrains-mono", "files", "jetbrains-mono-latin-600-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
    ["JetBrains Mono", 700, path.join(fontsDir, "jetbrains-mono", "files", "jetbrains-mono-latin-700-normal.woff2"), "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
  ];
  return defs
    .filter(([, , fp]) => fs.existsSync(fp))
    .map(
      ([family, weight, fp, unicodeRange]) => `
@font-face {
  font-family: "${family}";
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url("${toDataUri(fp, "font/woff2")}") format("woff2");
  unicode-range: ${unicodeRange};
}`
    )
    .join("\n");
}

const FONT_CSS = loadFontFaceCss();
const BRAND_ICON = toDataUri(path.join(REPO_ROOT, "public", "icons", "brand-icon.png"));

function loadShot(name) {
  const fp = path.join(SHOTS_DIR, name);
  if (!fs.existsSync(fp)) {
    throw new Error(`Falta captura real: ${fp}. Ejecuta primero seed_and_capture.mjs.`);
  }
  return toDataUri(fp);
}

// Identidad 100% heredada de src/index.css:
// --bg-canvas: #F9F7F2 | --bg-card: #FFFDF7 | --border-card: #E5DFD2
// --ink-primary: #2C2621 | --ink-secondary: #6B6860 | --color-terracotta: #EA580C
// Pasteles: amarillo #FFF3A1 | melocotón #FFD6B0 | verde menta #D4EDDA | azul #CBE4F9
const SHARED_CSS = `
${FONT_CSS}
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  font-family: "Inter", ui-sans-serif, system-ui, sans-serif;
  font-style: normal;
}
html, body {
  width: 1080px;
  height: 1350px;
  overflow: hidden;
  font-family: "Inter", ui-sans-serif, system-ui, sans-serif;
  background-color: #F9F7F2;
  color: #2C2621;
  -webkit-font-smoothing: antialiased;
}
.mono {
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-variant-numeric: tabular-nums;
}
.slide {
  position: relative;
  width: 1080px;
  height: 1350px;
  padding: 60px 66px 52px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-color: #F9F7F2;
  background-image:
    radial-gradient(rgba(107, 104, 96, 0.11) 1.15px, transparent 0),
    radial-gradient(rgba(180, 165, 140, 0.08) 1.15px, transparent 0);
  background-size: 26px 26px;
  background-position: 0 0, 13px 13px;
}
.slide.ruled {
  background-color: #F9F7F2;
  background-image:
    linear-gradient(to bottom, transparent 0, transparent 43px, rgba(180, 168, 145, 0.14) 44px),
    radial-gradient(rgba(107, 104, 96, 0.07) 1px, transparent 0);
  background-size: 100% 44px, 24px 24px;
}
.top-accent {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 9px;
  background: #EA580C;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 15px;
}
.brand-icon {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: #FFFDF7;
  border: 1.5px solid #E5DFD2;
  padding: 5px;
  box-shadow: 0 4px 12px rgba(44, 38, 33, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
}
.brand-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.brand-name {
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #2C2621;
  line-height: 1.1;
}
.brand-sub {
  font-size: 15px;
  font-weight: 500;
  color: #6B6860;
  margin-top: 2px;
}
.pill-index {
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 17px;
  font-weight: 700;
  color: #4A2500;
  background: #FFF3A1;
  border: 1.5px solid #E5CE6B;
  border-radius: 999px;
  padding: 8px 18px;
  box-shadow: 0 2px 6px rgba(44, 38, 33, 0.06);
}
.kicker {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  align-self: flex-start;
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-size: 15px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #9A2D08;
  background: #FFEAE2;
  border: 1px solid rgba(234, 88, 12, 0.30);
  padding: 7px 14px;
  border-radius: 999px;
}
.kicker.green {
  color: #14532D;
  background: #D4EDDA;
  border-color: rgba(5, 150, 105, 0.30);
}
.kicker.amber {
  color: #713F12;
  background: #FFF3A1;
  border-color: rgba(217, 119, 6, 0.35);
}
.kicker.blue {
  color: #1E3A8A;
  background: #CBE4F9;
  border-color: rgba(37, 99, 235, 0.25);
}
.kicker .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}
h1 {
  font-family: "Inter", sans-serif;
  font-size: 62px;
  line-height: 1.07;
  font-weight: 700;
  letter-spacing: -0.032em;
  color: #2C2621;
}
h2 {
  font-family: "Inter", sans-serif;
  font-size: 48px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.028em;
  color: #2C2621;
}
h3 {
  font-family: "Inter", sans-serif;
  font-size: 27px;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: #2C2621;
}
.accent {
  color: #D04B00;
}
.hl-yellow {
  background: linear-gradient(180deg, transparent 42%, rgba(255, 236, 102, 0.85) 43%, rgba(255, 236, 102, 0.85) 90%, transparent 91%);
  padding: 0 6px;
  border-radius: 4px;
}
.hl-peach {
  background: linear-gradient(180deg, transparent 42%, rgba(255, 214, 176, 0.9) 43%, rgba(255, 214, 176, 0.9) 90%, transparent 91%);
  padding: 0 6px;
  border-radius: 4px;
}
.hl-green {
  background: linear-gradient(180deg, transparent 42%, rgba(212, 237, 218, 0.95) 43%, rgba(212, 237, 218, 0.95) 90%, transparent 91%);
  padding: 0 6px;
  border-radius: 4px;
}
.lead {
  font-family: "Inter", sans-serif;
  font-size: 25px;
  line-height: 1.44;
  color: #524B44;
  font-weight: 400;
}
.paper-card {
  position: relative;
  background: #FFFDF7;
  border: 1.5px solid #E5DFD2;
  border-radius: 22px;
  padding: 26px 28px;
  box-shadow: 0 6px 18px rgba(44, 38, 33, 0.065), 0 1px 3px rgba(44, 38, 33, 0.04);
}
.paper-card.holes {
  padding-left: 52px;
}
.paper-holes {
  position: absolute;
  left: 18px;
  top: 22px;
  bottom: 22px;
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  pointer-events: none;
}
.paper-holes span {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #E9E4D8;
  border: 1px solid #D4CEC0;
  box-shadow: inset 0 1px 2px rgba(44, 38, 33, 0.14);
}
.paper-card.postit-yellow {
  background: #FFF3A1;
  border-color: #E8D774;
  border-radius: 8px 8px 22px 8px;
}
.paper-card.postit-peach {
  background: #FFD6B0;
  border-color: #ECBC8F;
  border-radius: 8px 8px 22px 8px;
}
.paper-card.postit-green {
  background: #D4EDDA;
  border-color: #A9D5B4;
  border-radius: 8px 8px 22px 8px;
}
.paper-card.postit-blue {
  background: #CBE4F9;
  border-color: #9EC5E6;
  border-radius: 8px 8px 22px 8px;
}
.washi {
  position: absolute;
  top: -11px;
  left: 50%;
  transform: translateX(-50%) rotate(-1.4deg);
  width: 78px;
  height: 20px;
  background: rgba(255, 243, 161, 0.85);
  border-left: 1.5px dashed rgba(44, 38, 33, 0.12);
  border-right: 1.5px dashed rgba(44, 38, 33, 0.12);
  box-shadow: 0 1px 3px rgba(44, 38, 33, 0.08);
}
.washi.peach { background: rgba(255, 214, 176, 0.85); }
.washi.green { background: rgba(212, 237, 218, 0.88); }
.washi.blue { background: rgba(203, 228, 249, 0.88); }
.paper-curl::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  width: 24px;
  height: 24px;
  background: linear-gradient(135deg, rgba(44, 38, 33, 0.08) 0%, rgba(255, 255, 255, 0.5) 54%, #F9F7F2 56%);
  border-top-left-radius: 8px;
  pointer-events: none;
}
.phone-frame {
  position: relative;
  border-radius: 42px;
  padding: 11px;
  background: #2C2621;
  box-shadow:
    0 24px 50px rgba(44, 38, 33, 0.18),
    0 6px 14px rgba(44, 38, 33, 0.10),
    0 0 0 1px rgba(44, 38, 33, 0.08);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.phone-screen {
  border-radius: 31px;
  overflow: hidden;
  background: #F9F7F2;
  display: block;
}
.phone-screen img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
}
.split {
  display: flex;
  gap: 40px;
  align-items: center;
  flex: 1;
}
.split-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.split-phone {
  flex: 0 0 auto;
}
.bullet-list {
  display: flex;
  flex-direction: column;
  gap: 15px;
}
.bullet {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  font-size: 22px;
  line-height: 1.38;
  color: #2C2621;
}
.bullet-badge {
  flex: 0 0 38px;
  height: 38px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "JetBrains Mono", monospace;
  font-weight: 700;
  font-size: 17px;
  background: #FFEAE2;
  color: #9A2D08;
  border: 1px solid rgba(234, 88, 12, 0.30);
  margin-top: 2px;
}
.bullet-badge.green {
  background: #D4EDDA;
  color: #14532D;
  border-color: rgba(5, 150, 105, 0.32);
}
.bullet-badge.amber {
  background: #FFF3A1;
  color: #713F12;
  border-color: rgba(217, 119, 6, 0.35);
}
.bullet-badge.blue {
  background: #CBE4F9;
  color: #1E3A8A;
  border-color: rgba(37, 99, 235, 0.25);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.chip {
  font-family: "JetBrains Mono", monospace;
  font-variant-numeric: tabular-nums;
  font-size: 18px;
  font-weight: 700;
  padding: 10px 18px;
  border-radius: 14px;
  background: #FFFDF7;
  border: 1.5px solid #E5DFD2;
  color: #2C2621;
  box-shadow: 0 2px 6px rgba(44, 38, 33, 0.05);
}
.chip.green { background: #D4EDDA; border-color: #A9D5B4; color: #14532D; }
.chip.yellow { background: #FFF3A1; border-color: #E8D774; color: #4A2500; }
.chip.peach { background: #FFD6B0; border-color: #ECBC8F; color: #4A2500; }
.chip.blue { background: #CBE4F9; border-color: #9EC5E6; color: #1E3A8A; }
.chip.terracotta { background: #EA580C; border-color: #D04B00; color: #FFFFFF; }
.date-hero {
  display: inline-flex;
  align-items: baseline;
  gap: 14px;
  padding: 12px 20px;
  border-radius: 16px;
  background: #FFFDF7;
  border: 1.5px solid rgba(44, 38, 33, 0.14);
  margin-bottom: 14px;
}
.date-hero .day {
  font-family: "JetBrains Mono", monospace;
  font-variant-numeric: tabular-nums;
  font-size: 46px;
  font-weight: 700;
  color: #D04B00;
  line-height: 1;
}
.date-hero .day.green { color: #059669; }
.date-hero .day.amber { color: #B45309; }
.date-hero .meta {
  font-family: "Inter", sans-serif;
  font-size: 20px;
  font-weight: 700;
  color: #2C2621;
}
.rings {
  display: flex;
  justify-content: space-between;
  padding: 0 28px;
  position: absolute;
  top: -12px;
  left: 0;
  right: 0;
  pointer-events: none;
}
.rings span {
  width: 14px;
  height: 22px;
  border-radius: 8px;
  border: 2.5px solid #6B6860;
  background: #F9F7F2;
}
table.tax-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 20px;
}
table.tax-table th {
  text-align: left;
  font-family: "JetBrains Mono", monospace;
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #6B6860;
  padding: 12px 14px;
  border-bottom: 2px solid #E5DFD2;
}
table.tax-table td {
  font-family: "Inter", sans-serif;
  padding: 15px 14px;
  border-bottom: 1px solid #EFECE4;
  color: #2C2621;
  vertical-align: middle;
}
table.tax-table tr:last-child td {
  border-bottom: none;
}
table.tax-table td.mono {
  font-family: "JetBrains Mono", monospace;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #9A2D08;
}
table.tax-table td.mono-green {
  font-family: "JetBrains Mono", monospace;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #14532D;
}
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 20px;
  border-top: 1.5px solid #E5DFD2;
  font-size: 17px;
  color: #6B6860;
  font-weight: 600;
}
.footer-cta {
  color: #D04B00;
  font-weight: 700;
}
.dots {
  display: flex;
  gap: 8px;
  align-items: center;
}
.dots span {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: #D9D2C3;
}
.dots span.active {
  width: 30px;
  background: #EA580C;
}
.note-strip {
  background: #FFF3A1;
  border: 1px solid #E8D774;
  border-left: 5px solid #D97706;
  border-radius: 6px 14px 14px 6px;
  padding: 15px 20px;
  font-size: 18px;
  line-height: 1.42;
  color: #3E3300;
}
`;

function wrapSlide({ index, total, tag, bodyHtml, footerLeft, footerRight, cls = "" }) {
  const dots = Array.from({ length: total }, (_, i) =>
    i + 1 === index ? `<span class="active"></span>` : `<span></span>`
  ).join("");
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>${SHARED_CSS}</style>
</head>
<body>
  <div class="slide ${cls}">
    <div class="top-accent"></div>
    <div>
      <div class="topbar">
        <div class="brand">
          <div class="brand-icon"><img src="${BRAND_ICON}" alt="Gestor Autónomo" /></div>
          <div>
            <div class="brand-name">Gestor Autónomo</div>
            <div class="brand-sub">${tag}</div>
          </div>
        </div>
        <div class="pill-index">${String(index).padStart(2, "0")} / ${String(total).padStart(2, "0")}</div>
      </div>
    </div>
    <div style="flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 24px;">
      ${bodyHtml}
    </div>
    <div class="footer">
      <div>${footerLeft}</div>
      <div class="dots">${dots}</div>
      <div class="footer-cta">${footerRight}</div>
    </div>
  </div>
</body>
</html>`;
}

function buildPost01(shots) {
  const total = 7;
  const tag = "Manifiesto de obra";
  return [
    // Slide 1: Portada
    wrapSlide({
      index: 1,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Fontanería · Electricidad · Reformas",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker"><span class="dot"></span>Por qué existe esta app</div>
        <h1>La oficina del autónomo no debería empezar <span class="hl-peach">a las 21:00</span>.</h1>
        <p class="lead" style="max-width: 860px;">Gestor Autónomo nace para quienes trabajan en obra, furgoneta y piso de cliente, no para pasarse la noche peleando con hojas de cálculo.</p>
        <div class="chips" style="margin-top: 8px;">
          <span class="chip green">Sin cobertura</span>
          <span class="chip peach">Voz a PDF</span>
          <span class="chip yellow">Hucha Fiscal</span>
        </div>
      `,
    }),
    // Slide 2: El problema real
    wrapSlide({
      index: 2,
      total,
      tag,
      footerLeft: "La realidad del día a día",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker amber"><span class="dot"></span>Lo que nos pasa siempre</div>
        <h2>Entre una avería y otra, el papeleo <span class="accent">se acumula</span>.</h2>
        <div class="bullet-list" style="margin-top: 8px;">
          <div class="paper-card holes" style="display:flex; gap:18px; align-items:center;">
            <div class="paper-holes"><span></span><span></span></div>
            <span class="bullet-badge">01</span>
            <div>
              <h3>Notas sueltas en el móvil</h3>
              <p class="lead" style="font-size:21px; margin-top:4px;">Precios en chats, horas de memoria y tickets doblados en la guantera.</p>
            </div>
          </div>
          <div class="paper-card holes" style="display:flex; gap:18px; align-items:center;">
            <div class="paper-holes"><span></span><span></span></div>
            <span class="bullet-badge amber">02</span>
            <div>
              <h3>Sótanos y garajes sin señal</h3>
              <p class="lead" style="font-size:21px; margin-top:4px;">Cuando más necesitas apuntar un gasto o una hora, las apps online se cuelgan.</p>
            </div>
          </div>
          <div class="paper-card holes" style="display:flex; gap:18px; align-items:center;">
            <div class="paper-holes"><span></span><span></span></div>
            <span class="bullet-badge green">03</span>
            <div>
              <h3>Sustazo cada trimestre</h3>
              <p class="lead" style="font-size:21px; margin-top:4px;">Mirar el banco y no saber cuánto es tuyo y cuánto corresponde a Hacienda.</p>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 3: Home Hub real
    wrapSlide({
      index: 3,
      total,
      tag,
      footerLeft: "Captura real de la app",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="split">
          <div class="split-text">
            <div class="kicker green"><span class="dot"></span>Pensada para la calle</div>
            <h2>Tu jornada y tu dinero, <span class="hl-green">de un vistazo</span>.</h2>
            <p class="lead" style="font-size:22px;">Abres la app y ves al instante tu dinero libre real, lo que debes apartar para Hacienda y todas tus herramientas de obra.</p>
            <div class="paper-card" style="padding:20px 22px;">
              <div class="bullet-list" style="gap:14px;">
                <div class="bullet" style="font-size:20px;"><span class="bullet-badge green">✓</span><span>Clientes, obras, presupuestos y facturas en un mismo sitio.</span></div>
                <div class="bullet" style="font-size:20px;"><span class="bullet-badge">✓</span><span>Botón grande de <strong>Voz</strong> pensado para usarlo con una mano.</span></div>
              </div>
            </div>
          </div>
          <div class="split-phone">
            <div class="phone-frame" style="width: 378px; height: 798px;">
              <div class="phone-screen" style="width: 100%; height: 100%;">
                <img src="${shots.home_hub}" alt="Pantalla de inicio" />
              </div>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 4: Voz a PDF (natural, sin advertencia legal de WhatsApp)
    wrapSlide({
      index: 4,
      total,
      tag,
      footerLeft: "Captura real · PDF generado",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="split">
          <div class="split-phone">
            <div class="phone-frame" style="width: 374px; height: 788px;">
              <div class="phone-screen" style="width: 100%; height: 100%;">
                <img src="${shots.quote_pdf_preview}" alt="Presupuesto en PDF" />
              </div>
            </div>
          </div>
          <div class="split-text">
            <div class="kicker"><span class="dot"></span>Del dictado al PDF</div>
            <h2>Dictas el trabajo. <span class="accent">Revisas y sacas el PDF.</span></h2>
            <p class="lead" style="font-size:22px;">Indicas cliente, partidas, precios e IVA. La app te prepara el borrador y tú revisas y confirmas antes de guardar.</p>
            <div class="paper-card postit-peach paper-curl" style="padding:20px 24px;">
              <div class="washi peach"></div>
              <div style="font-size:21px; font-weight:700; color:#4A2500;">Listo para enviar</div>
              <div style="font-size:19px; line-height:1.4; color:#3D2614; margin-top:6px;">Generas el PDF y lo compartes al momento desde tu móvil.</div>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 5: Hucha Fiscal real
    wrapSlide({
      index: 5,
      total,
      tag,
      footerLeft: "Captura real · Hucha Fiscal",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="split">
          <div class="split-text">
            <div class="kicker amber"><span class="dot"></span>Cero sustos en el trimestre</div>
            <h2>Separa lo tuyo de lo de <span class="hl-yellow">Hacienda</span>.</h2>
            <p class="lead" style="font-size:22px;">Cada factura cobrada y cada ticket de ferretería actualizan al momento tu dinero libre frente a la reserva de IVA + IRPF.</p>
            <div class="paper-card postit-yellow paper-curl" style="padding:20px 24px;">
              <div class="washi"></div>
              <div style="font-size:21px; font-weight:700; color:#3E3300;">Números claros cada semana</div>
              <div style="font-size:19px; line-height:1.4; color:#3E3300; margin-top:6px;">Ves de un vistazo cuánto llevas facturado, cobrado y gastado sin esperar al cierre.</div>
            </div>
          </div>
          <div class="split-phone">
            <div class="phone-frame" style="width: 378px; height: 798px;">
              <div class="phone-screen" style="width: 100%; height: 100%;">
                <img src="${shots.fiscal_dashboard}" alt="Hucha fiscal" />
              </div>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 6: Enfoque positivo del día a día (reemplaza LÍMITES REALES)
    wrapSlide({
      index: 6,
      total,
      tag,
      footerLeft: "Hecha para trabajar sin trabas",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker green"><span class="dot"></span>Cómo trabaja en tu día a día</div>
        <h2>Rápida, directa y <span class="hl-green">siempre en tu bolsillo</span>.</h2>
        <div class="bullet-list" style="margin-top: 6px; gap: 18px;">
          <div class="paper-card postit-green paper-curl" style="display:flex; gap:20px; align-items:center;">
            <div class="washi green"></div>
            <span class="bullet-badge green" style="background:#FFFDF7;">01</span>
            <div>
              <h3>100% en tu móvil, sin depender de cobertura</h3>
              <p class="lead" style="font-size:21px; margin-top:4px; color:#1B3A24;">Apuntas gastos, horas y presupuestos aunque estés en un garaje, sótano o cuarto de calderas.</p>
            </div>
          </div>
          <div class="paper-card postit-yellow paper-curl" style="display:flex; gap:20px; align-items:center;">
            <div class="washi"></div>
            <span class="bullet-badge amber" style="background:#FFFDF7;">02</span>
            <div>
              <h3>Tus datos se quedan en tu dispositivo</h3>
              <p class="lead" style="font-size:21px; margin-top:4px; color:#3E3300;">Clientes, obras y facturas guardados en tu teléfono, sin cuentas complicadas ni esperas.</p>
            </div>
          </div>
          <div class="paper-card postit-peach paper-curl" style="display:flex; gap:20px; align-items:center;">
            <div class="washi peach"></div>
            <span class="bullet-badge" style="background:#FFFDF7;">03</span>
            <div>
              <h3>Actas técnicas firmadas en pantalla</h3>
              <p class="lead" style="font-size:21px; margin-top:4px; color:#4A2500;">Recoges la firma del instalador y del cliente en el momento y te llevas el acta lista en PDF.</p>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 7: Cierre cercano y natural
    wrapSlide({
      index: 7,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Gestor Autónomo · España",
      footerRight: "Guárdalo 📌",
      bodyHtml: `
        <div style="display:flex; flex-direction:column; align-items:flex-start; gap:24px;">
          <div class="brand-icon" style="width:94px; height:94px; border-radius:26px; padding:10px; box-shadow:0 10px 26px rgba(44,38,33,0.12);">
            <img src="${BRAND_ICON}" alt="Gestor Autónomo" />
          </div>
          <h1>Menos papeleo de noche.<br/><span class="accent">Más control en obra.</span></h1>
          <p class="lead" style="max-width:860px;">Si trabajas en fontanería, electricidad, climatización o reformas y te has visto reflejado, síguenos: esta semana enseñamos demos reales paso a paso.</p>
          <div class="paper-card postit-yellow paper-curl" style="width:100%; padding:24px 28px;">
            <div class="washi"></div>
            <div style="font-size:23px; font-weight:700; color:#3E3300;">Pruébala en tu próxima jornada</div>
            <div style="font-size:20px; color:#3E3300; margin-top:6px; line-height:1.42;">Funciona por suscripción con <strong>7 días de prueba gratis</strong>. Disponible en Android y en versión web instalable para iPhone y ordenador.</div>
          </div>
        </div>
      `,
    }),
  ];
}

function buildPost03(shots) {
  const total = 6;
  const tag = "Calendario fiscal · AEAT";
  return [
    // Slide 1: Portada (con Mod. 180)
    wrapSlide({
      index: 1,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Territorio Común (AEAT) · 4T 2026",
      footerRight: "Guárdalo →",
      bodyHtml: `
        <div class="kicker amber"><span class="dot"></span>Guía práctica · España</div>
        <h1>Calendario fiscal de <span class="hl-yellow">enero 2027</span> para autónomos.</h1>
        <p class="lead" style="max-width:860px;">Fechas clave del cierre del <strong>4T 2026</strong> y resúmenes anuales según el Calendario del Contribuyente 2027 de la AEAT.</p>
        <div class="chips" style="margin-top:8px;">
          <span class="chip yellow">Mod. 111</span>
          <span class="chip yellow">Mod. 115</span>
          <span class="chip peach">Mod. 303</span>
          <span class="chip peach">Mod. 130 / 131</span>
          <span class="chip green">Mod. 390</span>
          <span class="chip green">Mod. 190</span>
          <span class="chip blue">Mod. 180</span>
        </div>
      `,
    }),
    // Slide 2: 111 y 115
    wrapSlide({
      index: 2,
      total,
      tag,
      footerLeft: "Retenciones · 4T 2026",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker amber"><span class="dot"></span>Primera quincena</div>
        <h2>Modelos <span class="hl-yellow">111 y 115</span><br/>(Retenciones 4T 2026)</h2>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:24px;">
          <div class="paper-card postit-yellow paper-curl">
            <div class="washi"></div>
            <div class="date-hero">
              <span class="day amber">15</span>
              <span class="meta">ENE · Viernes</span>
            </div>
            <h3>Domiciliación</h3>
            <p class="lead" style="font-size:20px; margin-top:8px; color:#3E3300;">Último día para presentar domiciliando el pago en tu cuenta bancaria.</p>
          </div>
          <div class="paper-card postit-peach paper-curl">
            <div class="washi peach"></div>
            <div class="date-hero">
              <span class="day">20</span>
              <span class="meta">ENE · Miércoles</span>
            </div>
            <h3>Plazo final</h3>
            <p class="lead" style="font-size:20px; margin-top:8px; color:#4A2500;">Límite general de presentación si no domicilias el recibo.</p>
          </div>
        </div>
        <div class="paper-card holes" style="margin-top:4px;">
          <div class="paper-holes"><span></span><span></span></div>
          <div class="bullet-list" style="gap:16px;">
            <div class="bullet" style="font-size:21px;"><span class="bullet-badge amber">111</span><span>Retenciones de <strong>nóminas</strong> o facturas recibidas de otros profesionales con IRPF.</span></div>
            <div class="bullet" style="font-size:21px;"><span class="bullet-badge amber">115</span><span>Retenciones por <strong>alquiler de local, nave u oficina</strong> sujeta a retención.</span></div>
          </div>
        </div>
      `,
    }),
    // Slide 3: 303 y 130/131 (domiciliación corregida a miércoles 27 ENE)
    wrapSlide({
      index: 3,
      total,
      tag,
      footerLeft: "IVA e IRPF trimestral · 4T 2026",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker"><span class="dot"></span>Segunda quincena</div>
        <h2>Modelos <span class="hl-peach">303, 130 y 131</span><br/>(Cierre trimestral)</h2>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:24px;">
          <div class="paper-card postit-peach paper-curl">
            <div class="washi peach"></div>
            <div class="date-hero">
              <span class="day">27</span>
              <span class="meta">ENE · Miércoles</span>
            </div>
            <h3>Domiciliación</h3>
            <p class="lead" style="font-size:20px; margin-top:8px; color:#4A2500;">Último día para domiciliar el cargo automático en el banco en el 4T 2026.</p>
          </div>
          <div class="paper-card postit-green paper-curl">
            <div class="washi green"></div>
            <div class="date-hero">
              <span class="day green">01</span>
              <span class="meta">FEB · Lunes</span>
            </div>
            <h3>Plazo final*</h3>
            <p class="lead" style="font-size:20px; margin-top:8px; color:#1B3A24;">El <strong>30 ene 2027 cae en sábado</strong>, así que el plazo pasa al lunes 1 de febrero.</p>
          </div>
        </div>
        <div class="note-strip">
          <strong>*Por qué cierra el 27 y el 1:</strong> al pasar el cierre nominal del 30 de enero (sábado) al lunes 1 de febrero, la domiciliación bancaria también se amplía hasta el miércoles 27 de enero.
        </div>
      `,
    }),
    // Slide 4: Resúmenes anuales 390, 190 y 180
    wrapSlide({
      index: 4,
      total,
      tag,
      footerLeft: "Resúmenes anuales 2026",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker green"><span class="dot"></span>Informativas anuales</div>
        <h2>Modelos <span class="hl-green">390, 190 y 180</span><br/>(Resumen anual 2026)</h2>
        <div class="paper-card postit-green paper-curl" style="display:flex; align-items:center; gap:26px;">
          <div class="washi green"></div>
          <div class="date-hero" style="margin-bottom:0; flex-direction:column; align-items:center; min-width:154px; gap:4px; padding:16px 20px;">
            <span class="day green" style="font-size:52px;">01</span>
            <span class="meta" style="font-size:17px;">FEB · LUNES</span>
          </div>
          <div>
            <h3>Se trasladan del fin de semana</h3>
            <p class="lead" style="font-size:21px; margin-top:6px; color:#1B3A24;">Mod. <strong>390</strong> (30 ene, sábado), Mod. <strong>190</strong> y Mod. <strong>180</strong> (31 ene, domingo) cierran todos el <strong>lunes 1 de febrero de 2027</strong>.</p>
          </div>
        </div>
        <div class="paper-card holes">
          <div class="paper-holes"><span></span><span></span><span></span></div>
          <div class="bullet-list" style="gap:16px;">
            <div class="bullet" style="font-size:21px;"><span class="bullet-badge green">390</span><span>Resumen anual de IVA. Debe cuadrar con la suma de tus cuatro 303 de 2026.</span></div>
            <div class="bullet" style="font-size:21px;"><span class="bullet-badge amber">190</span><span>Resumen anual de retenciones vinculadas al Modelo 111 (nóminas y profesionales).</span></div>
            <div class="bullet" style="font-size:21px;"><span class="bullet-badge blue">180</span><span>Resumen anual de retenciones por alquileres vinculado al Modelo 115.</span></div>
          </div>
        </div>
      `,
    }),
    // Slide 5: Checklist + captura real actualizada (día 27 + "facturas emitidas y gastos del 4T")
    wrapSlide({
      index: 5,
      total,
      tag,
      footerLeft: "Captura real · Pestaña Hacienda",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="split">
          <div class="split-text">
            <div class="kicker amber"><span class="dot"></span>Checklist antes de cerrar</div>
            <h2>No llegues al día 27 <span class="accent">buscando tickets</span>.</h2>
            <div class="paper-card" style="padding:22px 24px;">
              <div class="bullet-list" style="gap:16px;">
                <div class="bullet" style="font-size:20px;"><span class="bullet-badge amber">1</span><span>Revisa tus <strong>facturas emitidas y gastos del 4T</strong>.</span></div>
                <div class="bullet" style="font-size:20px;"><span class="bullet-badge amber">2</span><span>Apunta tickets de suministros y ferretería con base e IVA separados.</span></div>
                <div class="bullet" style="font-size:20px;"><span class="bullet-badge amber">3</span><span>Activa tus modelos en <strong>Gestor Autónomo</strong> para ver las fechas en tu calendario.</span></div>
              </div>
            </div>
            <div class="note-strip" style="font-size:17px;">
              Fechas orientativas para Territorio Común. Revisa festivos locales y confirma siempre con tu gestoría.
            </div>
          </div>
          <div class="split-phone">
            <div class="phone-frame" style="width: 374px; height: 788px;">
              <div class="phone-screen" style="width: 100%; height: 100%;">
                <img src="${shots.tax_calendar_jan2027}" alt="Calendario Hacienda enero 2027" />
              </div>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 6: Tabla resumen guardable (27 ene + Mod. 180 + pie SOLO fiscal)
    wrapSlide({
      index: 6,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Guarda esta tabla para enero",
      footerRight: "Compártelo 📌",
      bodyHtml: `
        <div class="kicker amber"><span class="dot"></span>Resumen rápido · 4T 2026</div>
        <h2>Tu chuleta de <span class="hl-yellow">enero 2027</span>.</h2>
        <div class="paper-card" style="padding: 16px 20px; padding-top: 28px; margin-top: 18px;">
          <div class="rings"><span></span><span></span><span></span><span></span><span></span><span></span></div>
          <table class="tax-table">
            <thead>
              <tr><th>Modelo</th><th>Concepto</th><th>Domiciliación</th><th>Plazo final</th></tr>
            </thead>
            <tbody>
              <tr><td class="mono">111 / 115</td><td>Retenciones y alquileres</td><td>15 ene (vie)</td><td class="mono">20 ene (mié)</td></tr>
              <tr><td class="mono">303</td><td>IVA 4T 2026</td><td>27 ene (mié)</td><td class="mono-green">1 feb (lun)*</td></tr>
              <tr><td class="mono">130 / 131</td><td>IRPF 4T 2026</td><td>27 ene (mié)</td><td class="mono-green">1 feb (lun)*</td></tr>
              <tr><td class="mono">390</td><td>Resumen anual IVA</td><td>—</td><td class="mono-green">1 feb (lun)*</td></tr>
              <tr><td class="mono">190</td><td>Resumen anual retenc.</td><td>—</td><td class="mono-green">1 feb (lun)*</td></tr>
              <tr><td class="mono">180</td><td>Resumen anual alquileres</td><td>—</td><td class="mono-green">1 feb (lun)*</td></tr>
            </tbody>
          </table>
        </div>
        <div class="note-strip">
          *En 2027 el 30 de enero cae en sábado y el 31 en domingo, por lo que estos plazos se trasladan al siguiente día hábil (lunes 1 de febrero) en Territorio Común (AEAT).
        </div>
      `,
    }),
  ];
}

function buildPost05(shots) {
  const total = 4;
  const tag = "Comunidad · Oficios";
  return [
    // Slide 1: Pregunta directa
    wrapSlide({
      index: 1,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Construyendo desde la calle",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker"><span class="dot"></span>Te queremos escuchar</div>
        <h1>¿Qué es lo que más <span class="hl-peach">tiempo te roba</span> cada semana?</h1>
        <p class="lead" style="max-width:860px;">Estamos afinando <strong>Gestor Autónomo</strong> con gente que trabaja de verdad en obra, averías y reformas, no con suposiciones de oficina.</p>
        <div class="chips">
          <span class="chip peach">Presupuestos</span>
          <span class="chip yellow">Tickets y gastos</span>
          <span class="chip green">Partes y horas</span>
          <span class="chip blue">Actas técnicas</span>
        </div>
      `,
    }),
    // Slide 2: Qué puedes probar hoy (sin jerga y sin aviso CIE)
    wrapSlide({
      index: 2,
      total,
      tag,
      footerLeft: "Captura real · Detalle presupuesto",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="split">
          <div class="split-phone">
            <div class="phone-frame" style="width: 374px; height: 788px;">
              <div class="phone-screen" style="width: 100%; height: 100%;">
                <img src="${shots.quote_detail}" alt="Detalle de presupuesto" />
              </div>
            </div>
          </div>
          <div class="split-text">
            <div class="kicker green"><span class="dot"></span>Lo que ya puedes probar hoy</div>
            <h2>Una base real, <span class="hl-green">lista para obra</span>.</h2>
            <div class="paper-card" style="padding:22px 24px;">
              <div class="bullet-list" style="gap:16px;">
                <div class="bullet" style="font-size:21px;"><span class="bullet-badge green">✓</span><span>Dictar presupuestos y compartir el PDF al momento desde tu móvil</span></div>
                <div class="bullet" style="font-size:21px;"><span class="bullet-badge amber">✓</span><span>Apuntar gastos y horas aunque no tengas cobertura</span></div>
                <div class="bullet" style="font-size:21px;"><span class="bullet-badge blue">✓</span><span>Actas técnicas de trabajo con firma en pantalla</span></div>
              </div>
            </div>
          </div>
        </div>
      `,
    }),
    // Slide 3: Dinos qué mejorarías
    wrapSlide({
      index: 3,
      total,
      tag,
      footerLeft: "Mejoras abiertas a comentarios",
      footerRight: "Desliza →",
      bodyHtml: `
        <div class="kicker amber"><span class="dot"></span>Déjalo en comentarios</div>
        <h2>Si te bajas la app, <span class="hl-yellow">dinos sin filtro</span> qué falta.</h2>
        <div style="display:flex; flex-direction:column; gap:18px;">
          <div class="paper-card holes">
            <div class="paper-holes"><span></span><span></span></div>
            <h3>1. ¿Qué tarea te hace perder más tiempo?</h3>
            <p class="lead" style="font-size:21px; margin-top:6px;">¿Pasar horas de una obra a factura? ¿Encontrar un ticket? ¿Calcular el desplazamiento?</p>
          </div>
          <div class="paper-card holes">
            <div class="paper-holes"><span></span><span></span></div>
            <h3>2. ¿Cuál es tu oficio?</h3>
            <p class="lead" style="font-size:21px; margin-top:6px;">Cuéntanos si eres fontanero, electricista, clima, albañilería, pintura o mantenimiento.</p>
          </div>
          <div class="paper-card holes">
            <div class="paper-holes"><span></span><span></span></div>
            <h3>3. ¿Qué quitarías o simplificarías?</h3>
            <p class="lead" style="font-size:21px; margin-top:6px;">A veces menos botones en pantalla valen más que diez funciones escondidas.</p>
          </div>
        </div>
      `,
    }),
    // Slide 4: Invitación cercana y directa (sin lista legalista de lo que no tiene)
    wrapSlide({
      index: 4,
      total,
      tag,
      cls: "ruled",
      footerLeft: "Gestor Autónomo · Comunidad",
      footerRight: "Comenta 👇",
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:26px; align-items:flex-start;">
          <div class="brand-icon" style="width:88px; height:88px; border-radius:24px; padding:10px; box-shadow:0 10px 26px rgba(44,38,33,0.12);">
            <img src="${BRAND_ICON}" alt="Gestor Autónomo" />
          </div>
          <h1>Pruébala en tu próxima obra y <span class="accent">cuéntanos qué mejorar</span>.</h1>
          <p class="lead" style="max-width:860px;">Funciona por suscripción con <strong>7 días de prueba gratis</strong>. Disponible en Android y en versión web instalable para iPhone y ordenador.</p>
          <div class="paper-card postit-green paper-curl" style="width:100%; padding:26px 30px;">
            <div class="washi green"></div>
            <div style="font-size:24px; font-weight:700; color:#14532D;">Te leemos aquí abajo</div>
            <div style="font-size:21px; color:#1B3A24; margin-top:8px; line-height:1.42;">Déjanos tu oficio y una mejora concreta que te ahorraría tiempo cada semana.</div>
          </div>
        </div>
      `,
    }),
  ];
}

async function renderSet(page, postFolder, htmlSlides) {
  const outDir = path.join(BASE_DIR, postFolder);
  fs.mkdirSync(outDir, { recursive: true });
  for (let i = 0; i < htmlSlides.length; i++) {
    const outPath = path.join(outDir, `slide_${String(i + 1).padStart(2, "0")}.png`);
    await page.setContent(htmlSlides[i], { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: outPath, type: "png" });
    console.log(`  -> ${postFolder}/slide_${String(i + 1).padStart(2, "0")}.png`);
  }
}

async function main() {
  const shots = {
    home_hub: loadShot("home_hub.png"),
    fiscal_dashboard: loadShot("fiscal_dashboard.png"),
    tax_calendar_jan2027: loadShot("tax_calendar_jan2027.png"),
    quote_detail: loadShot("quote_detail.png"),
    quote_pdf_preview: loadShot("quote_pdf_preview.png"),
    voice_dictation: loadShot("voice_dictation.png"),
  };

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1350 },
      deviceScaleFactor: 1,
    });

    console.log("[render_carousels] Renderizando Post 1 (7 diapositivas · estilo papel cálido)...");
    await renderSet(page, "post_01", buildPost01(shots));

    console.log("[render_carousels] Renderizando Post 3 (6 diapositivas · estilo papel cálido)...");
    await renderSet(page, "post_03", buildPost03(shots));

    console.log("[render_carousels] Renderizando Post 5 (4 diapositivas · estilo papel cálido)...");
    await renderSet(page, "post_05", buildPost05(shots));

    console.log("[render_carousels] OK: 17 PNG en 1080x1350 exportados.");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[render_carousels] ERROR:", err);
  process.exit(1);
});
