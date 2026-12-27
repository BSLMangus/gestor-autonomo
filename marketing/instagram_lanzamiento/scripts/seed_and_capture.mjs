import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { startStaticServer } from "./static_server.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const SEED_PROFILE_DIR = path.join(BASE_DIR, ".pw_profile_seed");
const TEMP_CAPTURE_PROFILE_DIR = path.join(BASE_DIR, ".pw_profile_capture_tmp");
const SHOTS_DIR = path.join(BASE_DIR, "assets", "screenshots");

const DICTATION_PHRASE =
  "Presupuesto para Elena Morales: 1 sustitución de termo eléctrico de 80 litros a 290 euros, 2 llaves de corte a 35 euros y mano de obra con desplazamiento a 110 euros, IVA al 21%";

function resetDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true });
}

function copyDirRecursive(src, dst) {
  resetDir(dst);
  fs.cpSync(src, dst, { recursive: true });
}

function attachNetworkGuard(context, allowedOrigin) {
  const externalBlocked = [];
  context.route("**/*", async (route) => {
    const url = route.request().url();
    if (
      url.startsWith(`${allowedOrigin}/`) ||
      url.startsWith("blob:") ||
      url.startsWith("data:")
    ) {
      await route.continue();
      return;
    }
    externalBlocked.push(url);
    await route.abort();
  });
  return externalBlocked;
}

function installSpeechMock() {
  return () => {
    const win = window;
    win.__activeMockRec = null;
    win.__mockRecCount = 0;

    win.SpeechRecognition = class MockSpeechRecognition {
      constructor() {
        this.lang = "es-ES";
        this.continuous = false;
        this.interimResults = false;
        this.maxAlternatives = 1;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
      }
      start() {
        win.__mockRecCount = (win.__mockRecCount || 0) + 1;
        win.__activeMockRec = this;
      }
      stop() {
        if (win.__activeMockRec === this) {
          win.__activeMockRec = null;
        }
        this.onend?.();
      }
      abort() {
        if (win.__activeMockRec === this) {
          win.__activeMockRec = null;
        }
      }
    };
    win.webkitSpeechRecognition = win.SpeechRecognition;

    win.__emitSpeech = (text, isFinal) => {
      const rec = win.__activeMockRec;
      if (!rec?.onresult) return;
      rec.onresult({
        resultIndex: 0,
        results: [{ isFinal, 0: { transcript: text } }],
      });
    };
  };
}

async function waitForServiceWorker(page) {
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return;
    try {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 4500);
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }
    } catch {
      // ignore
    }
  });
}

async function dismissToasts(page) {
  await page
    .evaluate(() => {
      const keywords = [
        "Ticket de gasto archivado",
        "Presupuesto guardado",
        "Factura guardada",
        "guardado",
        "actualizado",
        "archivado",
      ];
      for (const el of Array.from(document.querySelectorAll("div"))) {
        const cls = typeof el.className === "string" ? el.className : "";
        if (!cls.includes("bg-[#D4EDDA]") && !cls.includes("rounded-2xl")) continue;
        const txt = el.innerText || "";
        if (txt.length > 160) continue;
        if (keywords.some((k) => txt.includes(k))) {
          const closeBtns = Array.from(el.querySelectorAll("button"));
          const xBtn = closeBtns.find((b) => !b.innerText.trim() || b.getAttribute("aria-label")?.toLowerCase().includes("cerrar"));
          if (xBtn) xBtn.click();
        }
      }
    })
    .catch(() => {});
  await page.waitForTimeout(250);
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  resetDir(SEED_PROFILE_DIR);

  const server = await startStaticServer({ port: 4277 });
  console.log(`[seed_and_capture] Servidor estático en ${server.baseUrl}`);

  const pageErrors = [];
  let context = null;

  try {
    context = await chromium.launchPersistentContext(SEED_PROFILE_DIR, {
      headless: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      acceptDownloads: true,
    });

    const externalBlocked = attachNetworkGuard(context, server.baseUrl);
    const page = context.pages()[0] || (await context.newPage());
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        pageErrors.push(`CONSOLE_ERR: ${msg.text()}`);
      }
    });

    await page.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByTestId("auth-screen").waitFor({ state: "visible", timeout: 25_000 });
    await waitForServiceWorker(page);

    console.log("[seed_and_capture] 1. Creando cuenta local (Javier Navarro · Instalaciones)...");
    await page.getByTestId("auth-name-input").fill("Javier Navarro · Instalaciones");
    await page.getByTestId("auth-email-input").fill("javier@ejemplo.es");
    await page.getByTestId("auth-password-input").fill("ClaveJavier2027");
    await page.getByTestId("auth-password-confirm-input").fill("ClaveJavier2027");
    await page.getByTestId("auth-submit-btn").click();

    console.log("[seed_and_capture] 2. Completando onboarding con datos ficticios...");
    await page.getByTestId("onboarding-wizard").waitFor({ state: "visible", timeout: 15_000 });
    await page.getByTestId("onboarding-emitter-nif").fill("00000000T");
    await page.getByTestId("onboarding-emitter-phone").fill("+34600000100");
    await page.getByTestId("onboarding-emitter-address").fill("C/ Ejemplo 42, 46000 Valencia");
    await page.getByTestId("onboarding-emitter-iban").fill("ES9121000418450200051332");
    await page.getByTestId("onboarding-next-btn").click();

    await page.getByTestId("onboarding-step-2").waitFor({ state: "visible", timeout: 10_000 });
    await page.getByTestId("onboarding-hourly-rate-input").fill("42.00");
    await page.getByTestId("onboarding-vat-input").fill("21");
    await page.getByTestId("onboarding-irpf-input").fill("15");

    const tplBtns = page.locator('[data-testid^="onboarding-activate-tpl-"]');
    const tplCount = await tplBtns.count();
    for (let i = 0; i < Math.min(2, tplCount); i++) {
      await tplBtns.nth(i).click();
    }
    await page.getByTestId("onboarding-finish-btn").click();
    await page.getByTestId("home-hub-view").waitFor({ state: "visible", timeout: 20_000 });

    console.log("[seed_and_capture] 3. Sembrando 3 clientes ficticios...");
    const clients = [
      {
        name: "Elena Morales Ruiz",
        phone: "600000123",
        nif: "00000001R",
        address: "Av. del Puerto 18, 4ºB, 46000 Valencia",
      },
      {
        name: "Comunidad C/ Sueca 19",
        phone: "600000124",
        nif: "H00000000",
        address: "C/ de Sueca 19, 46000 Valencia",
      },
      {
        name: "Bar La Esquina SL",
        phone: "600000125",
        nif: "B00000000",
        address: "Pl. Mayor 8, 46000 Valencia",
      },
    ];

    await page.getByTestId("home-card-clients").click();
    await page.getByTestId("clients-view").waitFor({ state: "visible" });
    for (const c of clients) {
      await page.getByTestId("clients-new-btn").click();
      await page.getByTestId("client-profile-widget").waitFor({ state: "visible" });
      await page.getByTestId("client-widget-name-input").fill(c.name);
      await page.getByTestId("client-widget-phone-input").fill(c.phone);
      await page.getByTestId("client-widget-nif-input").fill(c.nif);
      await page.getByTestId("client-widget-address-input").fill(c.address);
      await page.getByTestId("client-widget-save-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden" });
    }

    async function createAndPayQuote({ title, clientMatch, lines }) {
      await page.getByTestId("global-nav-home-btn").click();
      await page.getByTestId("home-card-quotes").click();
      await page.getByTestId("documents-folder-page-presupuestos").waitFor({ state: "visible" });
      await page.getByTestId("quotes-new-btn").click();
      await page.getByTestId("quote-builder-widget").waitFor({ state: "visible" });
      await page.getByTestId("quote-job-title-input").fill(title);
      await page.getByTestId("quote-client-mode-existing").click();
      const opts = await page.getByTestId("quote-client-select").locator("option").allTextContents();
      const idx = opts.findIndex((t) => t.includes(clientMatch));
      await page.getByTestId("quote-client-select").selectOption({ index: idx >= 0 ? idx : 1 });

      for (let i = 0; i < lines.length; i++) {
        await page.getByTestId("quote-add-line").click();
        await page.getByLabel(`Descripción partida ${i + 1}`).fill(lines[i].desc);
        await page.getByTestId(`quote-line-price-${i}`).fill(lines[i].price);
      }

      await page.getByTestId("quote-approve-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden" });

      const qCard = page.locator('[data-testid^="quote-card-"]', { hasText: title.slice(0, 18) }).first();
      await qCard.click();
      await page.getByTestId("quote-detail-view").waitFor({ state: "visible" });
      await page.getByTestId("quote-detail-accept-btn").click();
      await page.waitForTimeout(350);
      await page.getByTestId("quote-detail-invoice-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "visible" });
      await page.getByTestId("gate3-approve-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden" });

      const linkedInv = page.locator('[data-testid^="quote-detail-invoice-"]').first();
      await linkedInv.waitFor({ state: "visible", timeout: 10_000 });
      await linkedInv.click();
      await page.getByTestId("document-preview-modal").waitFor({ state: "visible", timeout: 15_000 });
      await page.getByTestId("doc-preview-detail-btn").click();
      await page.getByTestId("invoice-detail-view").waitFor({ state: "visible" });
      await page.getByTestId("invoice-detail-toggle-paid-btn").click();
      await page.waitForTimeout(350);
    }

    console.log("[seed_and_capture] 4. Creando factura cobrada 1 (Comunidad C/ Sueca 19 · 3.012,90 €)...");
    await createAndPayQuote({
      title: "Renovación montante y grupo de presión",
      clientMatch: "Sueca",
      lines: [
        { desc: "Sustitución grupo de presión doble bomba", price: "1650.00" },
        { desc: "Renovación válvulas y colector cuarto bombas", price: "840.00" },
      ],
    });

    console.log("[seed_and_capture] 5. Creando factura cobrada 2 (Bar La Esquina SL · 2.855,60 €)...");
    await createAndPayQuote({
      title: "Reforma cuadro eléctrico y líneas cocina",
      clientMatch: "Esquina",
      lines: [
        { desc: "Cuadro trifásico, diferenciales y protecciones", price: "1380.00" },
        { desc: "Líneas dedicadas cocina, alumbrado y pruebas", price: "980.00" },
      ],
    });

    console.log("[seed_and_capture] 6. Creando presupuesto abierto 3 (Elena Morales Ruiz)...");
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-card-quotes").click();
    await page.getByTestId("documents-folder-page-presupuestos").waitFor({ state: "visible" });
    await page.getByTestId("quotes-new-btn").click();
    await page.getByTestId("quote-builder-widget").waitFor({ state: "visible" });
    await page.getByTestId("quote-job-title-input").fill("Adecuación cuadro secundario y termo cocina");
    await page.getByTestId("quote-client-mode-existing").click();
    {
      const opts = await page.getByTestId("quote-client-select").locator("option").allTextContents();
      const idx = opts.findIndex((t) => t.includes("Elena"));
      await page.getByTestId("quote-client-select").selectOption({ index: idx >= 0 ? idx : 1 });
    }
    await page.getByTestId("quote-add-line").click();
    await page.getByLabel("Descripción partida 1").fill("Sustitución cuadro secundario y 6 puntos de luz");
    await page.getByTestId("quote-line-price-0").fill("480.00");
    await page.getByTestId("quote-add-line").click();
    await page.getByLabel("Descripción partida 2").fill("Instalación termo eléctrico 100L y llaves de corte");
    await page.getByTestId("quote-line-price-1").fill("390.00");
    await page.getByTestId("quote-approve-btn").click();
    await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden" });

    const q3Card = page.locator('[data-testid^="quote-card-"]', { hasText: "cuadro secundario" }).first();
    await q3Card.click();
    await page.getByTestId("quote-detail-view").waitFor({ state: "visible" });
    await dismissToasts(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS_DIR, "quote_detail.png") });
    console.log("  -> quote_detail.png");

    console.log("[seed_and_capture] 7. Sembrando 3 tickets de gasto realistas (1.089,00 €)...");
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-card-fiscal").click();
    await page.getByTestId("fiscal-dashboard-view").waitFor({ state: "visible" });

    const tickets = [
      { supplier: "Suministros Eléctricos Levante SL", base: "420.00", vat: "88.20", total: "508.20" },
      { supplier: "Almacén Fontanería Turia", base: "360.00", vat: "75.60", total: "435.60" },
      { supplier: "Ferretería Industrial Ruzafa", base: "120.00", vat: "25.20", total: "145.20" },
    ];
    for (const t of tickets) {
      await page.getByTestId("fiscal-manual-ticket-btn").click();
      await page.getByTestId("ticket-ocr-validator-widget").waitFor({ state: "visible" });
      await page.getByTestId("ticket-supplier-input").fill(t.supplier);
      await page.getByTestId("ticket-base-input").fill(t.base);
      await page.getByTestId("ticket-vat-input").fill(t.vat);
      await page.getByTestId("ticket-total-input").fill(t.total);
      await page.getByTestId("ticket-approve-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden" });
    }
    await dismissToasts(page);
    await page.getByTestId("fiscal-dashboard-view").evaluate((el) => el.scrollTo({ top: 0 }));
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS_DIR, "fiscal_dashboard.png") });
    const huchaVal = await page.getByTestId("dashboard-untouchable").textContent().catch(() => "");
    const libreVal = await page.getByTestId("dashboard-available").textContent().catch(() => "");
    console.log(`  -> fiscal_dashboard.png (Hucha=${huchaVal?.trim()} | Libre=${libreVal?.trim()})`);

    console.log("[seed_and_capture] 8. Activando modelos AEAT 111, 115, 303, 130, 131, 390, 190 y 180...");
    await page.getByTestId("open-threads-drawer-btn").click();
    await page.getByTestId("app-navigation-drawer").waitFor({ state: "visible" });
    await page.getByTestId("drawer-nav-settings").click();
    await page.getByTestId("settings-view").waitFor({ state: "visible" });
    await page.getByTestId("settings-tax-calendar-card").waitFor({ state: "visible" });
    for (const code of ["111", "115", "303", "130", "131", "390", "190", "180"]) {
      const btn = page.getByTestId(`settings-tax-model-toggle-${code}`);
      const pressed = await btn.getAttribute("aria-pressed");
      if (pressed !== "true") {
        await btn.click();
        await page.waitForTimeout(200);
      }
    }

    console.log("[seed_and_capture] 9. Planificando cita hoy en Agenda y Calendario...");
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-card-calendar").click();
    await page.getByTestId("calendar-schedule-view").waitFor({ state: "visible" });
    await page.getByTestId("calendar-add-appointment-btn").click();
    await page.waitForTimeout(300);

    const noteArea = page.locator("textarea, input[placeholder*='medición'], input[placeholder*='Nota']").last();
    if ((await noteArea.count()) > 0) {
      await noteArea.fill("Revisión bomba y válvula en sótano -1");
    }
    await page.getByTestId("calendar-modal-submit-btn").click();
    await dismissToasts(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS_DIR, "calendar_worklog.png") });
    console.log("  -> calendar_worklog.png");

    // Captura de Home Hub poblado
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-hub-view").waitFor({ state: "visible" });
    await dismissToasts(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS_DIR, "home_hub.png") });
    console.log("  -> home_hub.png");

    // Captura de Calendario Fiscal enero 2027 (Año 2027, mostrando Mod. 303 con domiciliación 2027-01-27 y Mod. 180 activo)
    await page.getByTestId("home-card-calendar").click();
    await page.getByTestId("calendar-schedule-view").waitFor({ state: "visible" });
    await page.getByTestId("calendar-tab-hacienda").click();
    await page.getByTestId("calendar-hacienda-view").waitFor({ state: "visible" });
    for (let i = 0; i < 3; i++) {
      const txt = await page.getByTestId("calendar-hacienda-view").textContent();
      if (txt && /\b2027\b/.test(txt) && /4T 2026/.test(txt)) break;
      const nextYearBtn = page.getByRole("button", { name: "Año siguiente" });
      if ((await nextYearBtn.count()) > 0) {
        await nextYearBtn.click();
        await page.waitForTimeout(250);
      } else break;
    }
    await dismissToasts(page);
    const mod303Card = page.getByTestId("tax-obligation-303_2026_T4");
    await mod303Card.scrollIntoViewIfNeeded().catch(() => {});
    const mod303Txt = await mod303Card.textContent().catch(() => "");
    console.log(`  [tax check] 303_2026_T4="${mod303Txt?.replace(/\s+/g, " ").trim()}"`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS_DIR, "tax_calendar_jan2027.png") });
    console.log("  -> tax_calendar_jan2027.png");

    // Volver a Home antes de cerrar y congelar perfil semilla
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-hub-view").waitFor({ state: "visible" });
    await waitForServiceWorker(page);
    await page.waitForTimeout(700);

    if (externalBlocked.length > 0) {
      console.warn("[seed_and_capture] Requests externas bloqueadas:", externalBlocked);
    }
    await context.close();
    context = null;

    // FASE B: Copia temporal para voice_dictation.png y quote_pdf_preview.png
    console.log("[seed_and_capture] 10. Capturando voice_dictation.png y quote_pdf_preview.png en copia temporal...");
    copyDirRecursive(SEED_PROFILE_DIR, TEMP_CAPTURE_PROFILE_DIR);
    context = await chromium.launchPersistentContext(TEMP_CAPTURE_PROFILE_DIR, {
      headless: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      acceptDownloads: true,
    });
    await context.addInitScript(installSpeechMock());
    attachNetworkGuard(context, server.baseUrl);
    const page2 = context.pages()[0] || (await context.newPage());
    await page2.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
    await page2.getByTestId("home-hub-view").waitFor({ state: "visible", timeout: 25_000 });
    await page2.waitForTimeout(400);

    await page2.getByTestId("global-nav-voice-btn").click();
    await page2.getByTestId("global-voice-overlay").waitFor({ state: "visible" });
    await page2.waitForTimeout(300);

    await page2.evaluate((phrase) => {
      window.__emitSpeech(phrase, false);
    }, DICTATION_PHRASE);
    await page2.waitForTimeout(350);
    await page2.screenshot({ path: path.join(SHOTS_DIR, "voice_dictation.png") });
    console.log("  -> voice_dictation.png");

    await page2.evaluate((phrase) => {
      window.__emitSpeech(phrase, true);
    }, DICTATION_PHRASE);
    await page2.waitForTimeout(200);
    await page2.getByTestId("voice-overlay-submit-btn").click();
    await page2.getByTestId("quote-builder-widget").waitFor({ state: "visible", timeout: 15_000 });
    await page2.waitForTimeout(450);

    await page2.screenshot({ path: path.join(SHOTS_DIR, "quote_builder_from_voice.png") });
    console.log("  -> quote_builder_from_voice.png");

    await page2.getByTestId("quote-approve-btn").click();
    await page2.getByTestId("generative-widget-overlay").waitFor({ state: "hidden", timeout: 15_000 });
    await page2.getByTestId("global-nav-home-btn").click();
    await page2.getByTestId("home-card-quotes").click();
    await page2.getByTestId("documents-folder-page-presupuestos").waitFor({ state: "visible" });
    const newQuoteCard = page2
      .locator('[data-testid^="quote-card-"]', { hasText: /Presupuesto trabajos Elena|PRE-2026-004/i })
      .first();
    await newQuoteCard.waitFor({ state: "visible", timeout: 10_000 });
    await newQuoteCard.click();
    await page2.getByTestId("quote-detail-view").waitFor({ state: "visible" });
    await page2.getByTestId("quote-detail-open-pdf-btn").click();
    await page2.getByTestId("document-preview-modal").waitFor({ state: "visible", timeout: 15_000 });
    await page2.getByTestId("doc-preview-page-1").waitFor({ state: "visible", timeout: 15_000 });
    await page2.waitForTimeout(700);
    await page2.screenshot({ path: path.join(SHOTS_DIR, "quote_pdf_preview.png") });
    console.log("  -> quote_pdf_preview.png");

    await context.close();
    context = null;
    fs.rmSync(TEMP_CAPTURE_PROFILE_DIR, { recursive: true, force: true });

    if (pageErrors.length > 0) {
      console.warn("[seed_and_capture] Page/console errors:", pageErrors);
    } else {
      console.log("[seed_and_capture] OK: 0 errores de página/consola.");
    }
  } finally {
    if (context) await context.close().catch(() => {});
    await server.close();
  }
}

main().catch((err) => {
  console.error("[seed_and_capture] ERROR:", err);
  process.exit(1);
});
