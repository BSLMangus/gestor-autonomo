import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createCdpRecorder } from "./cdp_recorder.mjs";
import { injectMobileStatusBar, setMobileStatusBarOffline } from "./mobile_status_bar.mjs";
import { startStaticServer } from "./static_server.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const SEED_PROFILE_DIR = path.join(BASE_DIR, ".pw_profile_seed");
const DEFAULT_OUT = path.join(BASE_DIR, "post_04", "demo_reel_04_raw.mp4");
const DEFAULT_META = path.join(BASE_DIR, "post_04", "demo_reel_04_meta.json");

const TICKET_DATA = {
  supplier: "Almacén Fontanería Turia",
  base: "45.00",
  vat: "9.45",
  total: "54.45",
  totalEs: "54,45",
};

function parseArgs(argv) {
  const args = {
    offlineAtMs: 3000,
    expenseStartMs: 4800,
    hoursStartMs: 13500,
    totalMs: 25500,
    out: DEFAULT_OUT,
    meta: DEFAULT_META,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--offline-at-ms" && next) {
      args.offlineAtMs = Number(next);
      i++;
    } else if (a === "--expense-start-ms" && next) {
      args.expenseStartMs = Number(next);
      i++;
    } else if (a === "--hours-start-ms" && next) {
      args.hoursStartMs = Number(next);
      i++;
    } else if (a === "--total-ms" && next) {
      args.totalMs = Number(next);
      i++;
    } else if (a === "--out" && next) {
      args.out = path.resolve(next);
      i++;
    } else if (a === "--meta" && next) {
      args.meta = path.resolve(next);
      i++;
    }
  }
  return args;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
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
      for (const el of Array.from(document.querySelectorAll("div"))) {
        const txt = el.innerText || "";
        if (txt.length > 140) continue;
        if (txt.includes("Ticket de gasto archivado") || txt.includes("Presupuesto guardado")) {
          const btn = Array.from(el.querySelectorAll("button")).find((b) => !b.innerText.trim());
          if (btn) btn.click();
        }
      }
    })
    .catch(() => {});
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(SEED_PROFILE_DIR)) {
    throw new Error(
      `No existe el perfil semilla en ${SEED_PROFILE_DIR}. Ejecuta primero seed_and_capture.mjs.`
    );
  }

  const runId = `reel04_${Date.now()}`;
  const tmpProfileDir = path.join(BASE_DIR, `.pw_tmp_${runId}`);
  const tmpFramesDir = path.join(BASE_DIR, `.pw_frames_${runId}`);
  fs.cpSync(SEED_PROFILE_DIR, tmpProfileDir, { recursive: true });
  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.mkdirSync(path.dirname(args.meta), { recursive: true });

  const server = await startStaticServer({ port: 4277 });
  const errors = [];
  let context = null;

  try {
    context = await chromium.launchPersistentContext(tmpProfileDir, {
      headless: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      args: ["--lang=es-ES"],
      extraHTTPHeaders: { "Accept-Language": "es-ES,es;q=0.9" },
    });
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (
        url.startsWith(`${server.baseUrl}/`) ||
        url.startsWith("blob:") ||
        url.startsWith("data:")
      ) {
        await route.continue();
        return;
      }
      await route.abort();
    });

    const page = context.pages()[0] || (await context.newPage());
    page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));

    await page.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByTestId("home-hub-view").waitFor({ state: "visible", timeout: 25_000 });
    await waitForServiceWorker(page);
    await dismissToasts(page);
    await injectMobileStatusBar(page, { timeText: "09:41" });
    await sleep(300);

    // Iniciar grabación CDP retina (780x1688 full-frame, sin franja gris)
    const recorder = createCdpRecorder(page, {
      width: 780,
      height: 1688,
      quality: 92,
      tmpDir: tmpFramesDir,
    });
    await recorder.start();

    const logicalStartAt = performance.now();
    const elapsed = () => performance.now() - logicalStartAt;

    const events = {
      trimStartMs: 0,
      homeReadyMs: 0,
      offlineActivatedMs: null,
      expenseFlowStartMs: null,
      expenseSavedMs: null,
      hoursFlowStartMs: null,
      hoursSavedMs: null,
      totalLogicalMs: null,
    };

    // 1. Activar modo offline REAL en Playwright + cambiar barra de estado a Modo avión · Sin conexión
    await sleep(args.offlineAtMs - elapsed());
    await context.setOffline(true);
    await setMobileStatusBarOffline(page);
    const offlineStateBefore = await page.evaluate(() => navigator.onLine);
    events.offlineActivatedMs = Math.round(elapsed());

    // 2. Registrar gasto real (Base 45,00 € · IVA 9,45 € · Total 54,45 €) estando SIN CONEXIÓN
    await sleep(args.expenseStartMs - elapsed());
    events.expenseFlowStartMs = Math.round(elapsed());
    await page.getByTestId("home-card-fiscal").click();
    await page.getByTestId("fiscal-dashboard-view").waitFor({ state: "visible" });
    await sleep(600);

    await page.getByTestId("fiscal-manual-ticket-btn").click();
    await page.getByTestId("ticket-ocr-validator-widget").waitFor({ state: "visible" });
    await sleep(350);

    // Proveedor: tecleo natural
    const suppInput = page.getByTestId("ticket-supplier-input");
    await suppInput.click();
    await suppInput.fill("");
    await suppInput.pressSequentially(TICKET_DATA.supplier, { delay: 28 });
    await sleep(250);

    // Campos numéricos controlados React: fill() atómico para evitar corrupción de decimales (0,02 €)
    const baseInput = page.getByTestId("ticket-base-input");
    const vatInput = page.getByTestId("ticket-vat-input");
    const totalInput = page.getByTestId("ticket-total-input");

    await baseInput.click();
    await baseInput.fill(TICKET_DATA.base);
    await sleep(350);

    await vatInput.click();
    await vatInput.fill(TICKET_DATA.vat);
    await sleep(350);

    await totalInput.click();
    await totalInput.fill(TICKET_DATA.total);
    await sleep(500);

    const readBase = await baseInput.inputValue();
    const readVat = await vatInput.inputValue();
    const readTotal = await totalInput.inputValue();
    const readDisplay = (await page.getByTestId("ticket-total-display").textContent())?.trim() || "";

    if (readTotal !== TICKET_DATA.total || !readDisplay.includes(TICKET_DATA.totalEs)) {
      throw new Error(
        `BUG IMPORTE TICKET: esperado total=${TICKET_DATA.total} (${TICKET_DATA.totalEs}), obtenido input=${readTotal}, display="${readDisplay}", base=${readBase}, vat=${readVat}`
      );
    }

    await page.getByTestId("ticket-approve-btn").click();
    await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden", timeout: 10_000 });
    events.expenseSavedMs = Math.round(elapsed());

    // Desplazar suavemente para mostrar el ticket de 54,45 € recién guardado (sin tiempos muertos largos)
    await sleep(500);
    await page
      .getByTestId("fiscal-dashboard-view")
      .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }))
      .catch(() => {});
    await sleep(1100);

    const fiscalText = await page.getByTestId("fiscal-dashboard-view").innerText().catch(() => "");
    const visibleInFiscalList =
      fiscalText.includes("Turia") && fiscalText.includes(TICKET_DATA.totalEs);

    // 3. Registrar horas de jornada en Agenda estando SIN CONEXIÓN
    await sleep(args.hoursStartMs - elapsed());
    events.hoursFlowStartMs = Math.round(elapsed());
    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-hub-view").waitFor({ state: "visible" });
    await sleep(400);

    await page.getByTestId("home-card-calendar").click();
    await page.getByTestId("calendar-schedule-view").waitFor({ state: "visible" });
    await sleep(600);

    const logBtn = page.getByTestId("calendar-log-workday-btn");
    if ((await logBtn.count()) > 0) {
      await logBtn.click();
      await page.getByTestId("schedule-worklog-widget").waitFor({ state: "visible" });
      await sleep(450);
      await page.getByTestId("schedule-delta-1000").click();
      await sleep(400);
      const notesInput = page.getByTestId("schedule-notes-input");
      if ((await notesInput.count()) > 0) {
        await notesInput.click();
        await sleep(250);
        const zoomDialog = page.getByTestId("zoom-editor-dialog");
        if (await zoomDialog.isVisible().catch(() => false)) {
          const zta = page.getByTestId("zoom-editor-textarea");
          await zta.fill("");
          await zta.pressSequentially("Válvula corte sótano -1 (sin cobertura)", { delay: 26 });
          await sleep(300);
          await page.getByTestId("zoom-editor-confirm-btn").click();
          await zoomDialog.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
        } else {
          await notesInput.fill("Válvula corte sótano -1 (sin cobertura)");
        }
      }
      await sleep(500);
      await page.getByTestId("schedule-daily-save-btn").click();
      await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden", timeout: 10_000 });
      events.hoursSavedMs = Math.round(elapsed());
    } else {
      await page.getByTestId("calendar-add-appointment-btn").click();
      await sleep(450);
      const noteArea = page.locator("textarea, input[placeholder*='medición'], input[placeholder*='Nota']").last();
      if ((await noteArea.count()) > 0) {
        await noteArea.fill("Válvula corte sótano -1 (sin cobertura)");
      }
      await page.getByTestId("calendar-modal-submit-btn").click();
      await sleep(500);
      events.hoursSavedMs = Math.round(elapsed());
    }

    // Mantener el vídeo hasta totalMs exacto (audio limpio + 600 ms) para no quedar más corto que la voz
    const remaining = args.totalMs - elapsed();
    if (remaining > 0) {
      await sleep(remaining);
    }

    const offlineStateAfter = await page.evaluate(() => navigator.onLine);
    const finalBodyText = await page.evaluate(() => document.body.innerText).catch(() => "");
    events.totalLogicalMs = Math.round(elapsed());

    const encodeInfo = await recorder.stopAndEncode(args.out, events.totalLogicalMs);
    await context.close();
    context = null;

    const meta = {
      reel: "reel_04",
      captureMethod: "cdp_screencast",
      videoSize: { width: 780, height: 1688 },
      deviceScaleFactor: 2,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      requested: {
        offlineAtMs: args.offlineAtMs,
        expenseStartMs: args.expenseStartMs,
        hoursStartMs: args.hoursStartMs,
        totalMs: args.totalMs,
      },
      events,
      encodeInfo,
      offlineVerified: offlineStateBefore === false && offlineStateAfter === false,
      navigatorOnLineBefore: offlineStateBefore,
      navigatorOnLineAfter: offlineStateAfter,
      ticketCheck: {
        supplier: TICKET_DATA.supplier,
        base: readBase,
        vat: readVat,
        total: readTotal,
        totalDisplay: readDisplay,
        visibleInFiscalList,
        valid:
          readTotal === TICKET_DATA.total &&
          readDisplay.includes(TICKET_DATA.totalEs) &&
          visibleInFiscalList,
      },
      finalScreenMentionsNote: /sótano|válvula|sin cobertura/i.test(finalBodyText),
      outputVideo: args.out,
      errors,
    };
    fs.writeFileSync(args.meta, JSON.stringify(meta, null, 2), "utf-8");

    console.log("[record_reel_04] OK:", JSON.stringify(meta, null, 2));
  } finally {
    if (context) await context.close().catch(() => {});
    await server.close();
    fs.rmSync(tmpProfileDir, { recursive: true, force: true });
    if (fs.existsSync(tmpFramesDir)) fs.rmSync(tmpFramesDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[record_reel_04] ERROR:", err);
  process.exit(1);
});
