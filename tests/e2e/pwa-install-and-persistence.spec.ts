import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 360, height: 780 },
});

test.describe("PWA Fase 1 y Fase 2 — Manifest, SW offline, banner de instalación y aviso de copia", () => {
  test("sirve manifest válido, registra Service Worker, muestra banner beforeinstallprompt sin overflow y persiste sesión offline en OPFS", async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        externalRequests.push(url);
        await route.abort();
        return;
      }
      await route.continue();
    });

    // 1. Verificar manifest.webmanifest
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      id?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ sizes?: string; purpose?: string }>;
    };
    expect(manifest.id).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons?.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons?.some((i) => i.sizes === "512x512")).toBe(true);
    expect(manifest.icons?.some((i) => i.purpose === "maskable")).toBe(true);

    // 2. Cargar app y verificar meta tags iOS + Service Worker registrado
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });

    const appleCapable = await page
      .locator('meta[name="apple-mobile-web-app-capable"]')
      .getAttribute("content");
    expect(appleCapable).toBe("yes");

    const swReady = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active || reg.installing || reg.waiting);
    });
    expect(swReady).toBe(true);

    // 3. Crear cuenta y completar onboarding mínimo
    await page.getByTestId("auth-name-input").fill("Reformas PWA");
    await page.getByTestId("auth-email-input").fill("pwa@gestorautonomo.es");
    await page.getByTestId("auth-password-input").fill("ClavePwa2026");
    await page.getByTestId("auth-password-confirm-input").fill("ClavePwa2026");
    await page.getByTestId("auth-submit-btn").click();

    await expect(page.getByTestId("onboarding-wizard")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("onboarding-emitter-nif").fill("12345678Z");
    await page.getByTestId("onboarding-emitter-phone").fill("+34600112233");
    await page.getByTestId("onboarding-emitter-address").fill("C/ Prueba PWA 1, Madrid");
    await page.getByTestId("onboarding-emitter-iban").fill("ES9121000418450200051332");
    await page.getByTestId("onboarding-next-btn").click();
    await expect(page.getByTestId("onboarding-step-2")).toBeVisible();
    await page.getByTestId("onboarding-finish-btn").click();

    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });

    // 4. Disparar evento sintético beforeinstallprompt y comprobar banner sin overflow en 360px
    await page.evaluate(() => {
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string; platform: string }>;
      };
      ev.prompt = async () => undefined;
      ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
      window.dispatchEvent(ev);
    });

    const installBanner = page.getByTestId("pwa-install-banner");
    await expect(installBanner).toBeVisible();
    await expect(page.getByTestId("pwa-install-btn")).toBeVisible();

    const overflowMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflowMetrics.scrollWidth).toBeLessThanOrEqual(overflowMetrics.innerWidth);

    await page.getByTestId("pwa-install-dismiss-btn").click();
    await expect(installBanner).toBeHidden();

    // 5. Esperar a que el Service Worker controle la página y probar recarga offline manteniendo datos OPFS
    await page.evaluate(async () => {
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 4000);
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
    });

    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 20_000 });
    await context.setOffline(false);

    // 6. Verificar Ajustes en Web: sin botón Google Play y con aclaración de copia cifrada sin adjuntos
    await page.getByTestId("open-threads-drawer-btn").click();
    await page.getByTestId("drawer-nav-settings").click();
    await expect(page.getByTestId("settings-view")).toBeVisible();
    await expect(page.getByTestId("settings-manage-subscription-btn")).toHaveCount(0);
    await expect(page.getByTestId("settings-backup-scope-note")).toContainText(
      "no incluye los archivos adjuntos de la carpeta Documentos"
    );

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("/?install=1 actualiza reactivamente con beforeinstallprompt, gestiona cancelación e instalación, limpia URL y oculta el banner estándar", async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        externalRequests.push(url);
        await route.abort();
        return;
      }
      await route.continue();
    });

    // 1. Abrir con ?install=1 y sin beforeinstallprompt -> guía manual sin overflow
    await page.goto("/?install=1&utm_source=landing#/inicio", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });

    const sheet = page.getByTestId("pwa-install-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-install-mode", "manual_fallback");
    await expect(page.getByTestId("pwa-sheet-manual-guide")).toBeVisible();

    const overflowManual = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflowManual.scrollWidth).toBeLessThanOrEqual(overflowManual.innerWidth);

    // 2. Disparar beforeinstallprompt con outcome="dismissed" -> actualiza a CTA 1 toque
    await page.evaluate(() => {
      (window as unknown as { __promptCalls: number }).__promptCalls = 0;
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string; platform: string }>;
      };
      ev.prompt = async () => {
        (window as unknown as { __promptCalls: number }).__promptCalls += 1;
      };
      ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
      window.dispatchEvent(ev);
    });

    await expect(sheet).toHaveAttribute("data-install-mode", "prompt");
    await expect(page.getByTestId("pwa-sheet-install-btn")).toBeVisible();

    // Pulsar instalar y cancelar diálogo -> vuelve limpiamente a manual_fallback sin botón muerto
    await page.getByTestId("pwa-sheet-install-btn").click();
    expect(
      await page.evaluate(() => (window as unknown as { __promptCalls: number }).__promptCalls)
    ).toBe(1);
    await expect(sheet).toHaveAttribute("data-install-mode", "manual_fallback");
    await expect(page.getByTestId("pwa-sheet-manual-guide")).toBeVisible();

    // 3. Cerrar manualmente -> limpia ?install=1 preservando utm_source y hash, no reaparece al recargar
    await page.getByTestId("pwa-sheet-continue-btn").click();
    await expect(sheet).toHaveCount(0);

    const urlAfterClose = await page.evaluate(() => ({
      search: window.location.search,
      hash: window.location.hash,
    }));
    expect(urlAfterClose).toEqual({ search: "?utm_source=landing", hash: "#/inicio" });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });
    await expect(sheet).toHaveCount(0);

    // 4. Flujo de instalación aceptada vía /?install=1 -> invoca prompt(), cierra y limpia URL
    await page.goto("/?install=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });
    await expect(sheet).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as { __acceptedPromptCalls: number }).__acceptedPromptCalls = 0;
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string; platform: string }>;
      };
      ev.prompt = async () => {
        (window as unknown as { __acceptedPromptCalls: number }).__acceptedPromptCalls += 1;
      };
      ev.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(ev);
    });

    await expect(page.getByTestId("pwa-sheet-install-btn")).toBeVisible();
    await page.getByTestId("pwa-sheet-install-btn").click();
    expect(
      await page.evaluate(
        () => (window as unknown as { __acceptedPromptCalls: number }).__acceptedPromptCalls
      )
    ).toBe(1);
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.location.search)).toBe("");

    // 5. En sesión iniciada con /?install=1 abierto, PwaInstallBanner permanece oculto
    await page.getByTestId("auth-name-input").fill("Reformas Install");
    await page.getByTestId("auth-email-input").fill("install@gestorautonomo.es");
    await page.getByTestId("auth-password-input").fill("ClaveInstall2026");
    await page.getByTestId("auth-password-confirm-input").fill("ClaveInstall2026");
    await page.getByTestId("auth-submit-btn").click();

    await expect(page.getByTestId("onboarding-wizard")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("onboarding-emitter-nif").fill("12345678Z");
    await page.getByTestId("onboarding-emitter-phone").fill("+34600112233");
    await page.getByTestId("onboarding-emitter-address").fill("C/ Install 1, Madrid");
    await page.getByTestId("onboarding-emitter-iban").fill("ES9121000418450200051332");
    await page.getByTestId("onboarding-next-btn").click();
    await page.getByTestId("onboarding-finish-btn").click();
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });

    await page.goto("/?install=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 20_000 });
    await expect(sheet).toBeVisible();
    await page.evaluate(() => {
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string; platform: string }>;
      };
      ev.prompt = async () => undefined;
      ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
      window.dispatchEvent(ev);
    });
    await expect(sheet).toHaveAttribute("data-install-mode", "prompt");
    await expect(page.getByTestId("pwa-install-banner")).toHaveCount(0);

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("/?install=1 en modo standalone limpia el parámetro silenciosamente y no muestra ningún aviso", async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        externalRequests.push(url);
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.addInitScript(() => {
      const origMatchMedia = window.matchMedia?.bind(window);
      window.matchMedia = (query: string) => {
        if (query === "(display-mode: standalone)") {
          return {
            matches: true,
            media: query,
            onchange: null,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            addListener: () => undefined,
            removeListener: () => undefined,
            dispatchEvent: () => false,
          } as MediaQueryList;
        }
        return origMatchMedia
          ? origMatchMedia(query)
          : ({
              matches: false,
              media: query,
              onchange: null,
              addEventListener: () => undefined,
              removeEventListener: () => undefined,
              addListener: () => undefined,
              removeListener: () => undefined,
              dispatchEvent: () => false,
            } as MediaQueryList);
      };
    });

    await page.goto("/?install=1&ref=qr#/inicio", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });

    await expect(page.getByTestId("pwa-install-sheet")).toHaveCount(0);
    await expect(page.getByTestId("pwa-install-banner")).toHaveCount(0);

    const urlInfo = await page.evaluate(() => ({
      search: window.location.search,
      hash: window.location.hash,
    }));
    expect(urlInfo).toEqual({ search: "?ref=qr", hash: "#/inicio" });

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("/?install=1 en iOS Safari muestra guía de 2 pasos con apunte de app web y aviso de 7 días", async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        externalRequests.push(url);
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      });
      Object.defineProperty(navigator, "maxTouchPoints", {
        configurable: true,
        value: 5,
      });
    });

    await page.goto("/?install=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });

    const sheet = page.getByTestId("pwa-install-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-install-mode", "ios_safari");
    const guide = page.getByTestId("pwa-sheet-ios-safari-guide");
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("Compartir");
    await expect(guide).toContainText("Añadir a pantalla de inicio");
    await expect(guide).toContainText("Abrir como app web");
    await expect(guide).toContainText("7 días");

    const overflowMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflowMetrics.scrollWidth).toBeLessThanOrEqual(overflowMetrics.innerWidth);

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("/?install=1 en navegador embebido/no-Safari de iOS permite copiar el enlace para Safari", async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        externalRequests.push(url);
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 352.0.0.29.96",
      });
      Object.defineProperty(navigator, "maxTouchPoints", {
        configurable: true,
        value: 5,
      });
      (window as unknown as { __copiedText: string | null }).__copiedText = null;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            (window as unknown as { __copiedText: string | null }).__copiedText = text;
          },
        },
      });
    });

    await page.goto("/?install=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });

    const sheet = page.getByTestId("pwa-install-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-install-mode", "ios_non_safari");
    await expect(page.getByTestId("pwa-sheet-ios-non-safari-guide")).toContainText("Safari");

    await page.getByTestId("pwa-sheet-copy-safari-link-btn").click();
    await expect(page.getByTestId("pwa-sheet-copy-feedback")).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __copiedText: string | null }).__copiedText)
    ).toBe("https://app.gestorautonomo.com/?install=1");

    const overflowMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflowMetrics.scrollWidth).toBeLessThanOrEqual(overflowMetrics.innerWidth);

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
