import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createCdpRecorder } from "./cdp_recorder.mjs";
import { injectMobileStatusBar } from "./mobile_status_bar.mjs";
import { startStaticServer } from "./static_server.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const SEED_PROFILE_DIR = path.join(BASE_DIR, ".pw_profile_seed");
const DEFAULT_OUT = path.join(BASE_DIR, "post_02", "demo_reel_02_raw.mp4");
const DEFAULT_META = path.join(BASE_DIR, "post_02", "demo_reel_02_meta.json");
const DEFAULT_PHRASE =
  "Presupuesto para Elena Morales: 1 sustitución de termo eléctrico de 80 litros a 290 euros, 2 llaves de corte a 35 euros y mano de obra con desplazamiento a 110 euros, IVA al 21%";

function parseArgs(argv) {
  const args = {
    startMs: 3600,
    durationMs: 11200,
    approveMs: null,
    pdfMs: null,
    totalMs: 28500,
    phrase: DEFAULT_PHRASE,
    out: DEFAULT_OUT,
    meta: DEFAULT_META,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--start-ms" && next) {
      args.startMs = Number(next);
      i++;
    } else if (a === "--duration-ms" && next) {
      args.durationMs = Number(next);
      i++;
    } else if (a === "--approve-ms" && next) {
      args.approveMs = Number(next);
      i++;
    } else if (a === "--pdf-ms" && next) {
      args.pdfMs = Number(next);
      i++;
    } else if (a === "--total-ms" && next) {
      args.totalMs = Number(next);
      i++;
    } else if (a === "--phrase" && next) {
      args.phrase = next;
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

  const runId = `reel02_${Date.now()}`;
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
    await context.addInitScript(installSpeechMock());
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
    await dismissToasts(page);
    await injectMobileStatusBar(page, { timeText: "09:41" });
    await sleep(350);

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
      voiceOpenMs: null,
      dictationStartMs: null,
      dictationEndMs: null,
      submitMs: null,
      builderVisibleMs: null,
      approvedMs: null,
      pdfVisibleMs: null,
      totalLogicalMs: null,
    };

    // 1. Abrir overlay de voz ligeramente antes de startMs para que ya esté escuchando
    const openAt = Math.max(400, args.startMs - 800);
    await sleep(openAt - elapsed());
    await page.getByTestId("global-nav-voice-btn").click();
    await page.getByTestId("global-voice-overlay").waitFor({ state: "visible" });
    events.voiceOpenMs = Math.round(elapsed());

    // 2. Esperar hasta startMs exacto y empezar a inyectar palabras progresivamente
    await sleep(args.startMs - elapsed());
    events.dictationStartMs = Math.round(elapsed());

    const words = args.phrase.trim().split(/\s+/);
    const totalChars = words.reduce((s, w) => s + Math.max(2, w.length), 0);
    let accChars = 0;
    for (let i = 0; i < words.length; i++) {
      accChars += Math.max(2, words[i].length);
      const partial = words.slice(0, i + 1).join(" ");
      const isLast = i === words.length - 1;
      await page.evaluate(
        ({ text, isFinal }) => {
          window.__emitSpeech?.(text, isFinal);
        },
        { text: partial, isFinal: isLast }
      );
      const targetMs = args.startMs + Math.round((accChars / totalChars) * args.durationMs);
      await sleep(targetMs - elapsed());
    }
    events.dictationEndMs = Math.round(elapsed());

    // 3. Pequeña pausa visual y enviar dictado al parser local -> QuoteBuilderWidget
    await sleep(250);
    await page.getByTestId("voice-overlay-submit-btn").click();
    events.submitMs = Math.round(elapsed());

    await page.getByTestId("quote-builder-widget").waitFor({ state: "visible", timeout: 15_000 });
    events.builderVisibleMs = Math.round(elapsed());

    const parsedLines = await page.locator('[data-testid^="quote-line-price-"]').count();
    const parsedTotal = (await page.getByTestId("quote-total-display").textContent())?.trim() || "";

    // Mostrar el presupuesto estructurado durante la frase de revisión ("Revisas las partidas, confirmas...")
    const targetApproveMs =
      args.approveMs != null ? args.approveMs : Math.round(elapsed() + 2600);
    const waitToScroll = Math.min(1200, Math.max(300, (targetApproveMs - elapsed()) * 0.45));
    await sleep(waitToScroll);
    await page
      .getByTestId("quote-builder-widget")
      .evaluate((el) => {
        const scroller = el.closest(".overflow-y-auto") || el;
        scroller.scrollTo({ top: Math.min(280, scroller.scrollHeight), behavior: "smooth" });
      })
      .catch(() => {});
    if (targetApproveMs - elapsed() > 0) {
      await sleep(targetApproveMs - elapsed());
    }

    // 4. Guardar presupuesto definitivo y abrir su PDF real al 100% (SIN zoom 125%)
    await page.getByTestId("quote-approve-btn").click();
    await page.getByTestId("generative-widget-overlay").waitFor({ state: "hidden", timeout: 15_000 });
    events.approvedMs = Math.round(elapsed());

    await page.getByTestId("global-nav-home-btn").click();
    await page.getByTestId("home-card-quotes").click();
    await page.getByTestId("documents-folder-page-presupuestos").waitFor({ state: "visible" });
    await sleep(250);

    const newCard = page
      .locator('[data-testid^="quote-card-"]', { hasText: /Presupuesto trabajos Elena|PRE-2026-004/i })
      .first();
    await newCard.waitFor({ state: "visible", timeout: 10_000 });
    await newCard.click();
    await page.getByTestId("quote-detail-view").waitFor({ state: "visible" });

    if (args.pdfMs != null && args.pdfMs - elapsed() > 250) {
      await sleep(args.pdfMs - elapsed() - 250);
    } else {
      await sleep(250);
    }

    await page.getByTestId("quote-detail-open-pdf-btn").click();
    await page.getByTestId("document-preview-modal").waitFor({ state: "visible", timeout: 15_000 });
    await page.getByTestId("doc-preview-page-1").waitFor({ state: "visible", timeout: 15_000 });
    events.pdfVisibleMs = Math.round(elapsed());

    // Mantener el PDF completo al 100% hasta totalMs (sin zoom-in)
    const remaining = args.totalMs - elapsed();
    if (remaining > 0) {
      await sleep(remaining);
    }

    events.totalLogicalMs = Math.round(elapsed());
    const encodeInfo = await recorder.stopAndEncode(args.out, events.totalLogicalMs);

    await context.close();
    context = null;

    const meta = {
      reel: "reel_02",
      captureMethod: "cdp_screencast",
      videoSize: { width: 780, height: 1688 },
      deviceScaleFactor: 2,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      pdfZoom: "100%",
      requested: {
        startMs: args.startMs,
        durationMs: args.durationMs,
        totalMs: args.totalMs,
        phrase: args.phrase,
      },
      events,
      encodeInfo,
      parserCheck: {
        linesCount: parsedLines,
        totalDisplay: parsedTotal,
      },
      outputVideo: args.out,
      errors,
    };
    fs.writeFileSync(args.meta, JSON.stringify(meta, null, 2), "utf-8");

    console.log("[record_reel_02] OK:", JSON.stringify(meta, null, 2));
  } finally {
    if (context) await context.close().catch(() => {});
    await server.close();
    fs.rmSync(tmpProfileDir, { recursive: true, force: true });
    if (fs.existsSync(tmpFramesDir)) fs.rmSync(tmpFramesDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[record_reel_02] ERROR:", err);
  process.exit(1);
});
