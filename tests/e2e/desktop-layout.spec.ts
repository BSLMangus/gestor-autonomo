import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 1280, height: 800 },
});

test.describe("Layout de escritorio (>= 768px) — Web PWA 1280x800", () => {
  test("renderiza sidebar fija izquierda, ancho completo, cabecera con Voz/Subir documento, overlays centrados y navegación fluida", async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(`PAGEERROR: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        pageErrors.push(`CONSOLE_ERR: ${msg.text()}`);
      }
    });

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const allowed =
        url.startsWith("http://127.0.0.1:4273/") ||
        url.startsWith("http://localhost:4273/") ||
        url.startsWith("blob:") ||
        url.startsWith("data:");
      if (!allowed) {
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // 1. Registro local
    await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("auth-name-input").fill("Reformas Escritorio");
    await page.getByTestId("auth-email-input").fill("desktop@obralocal.es");
    await page.getByTestId("auth-password-input").fill("ClaveDesk2026");
    await page.getByTestId("auth-password-confirm-input").fill("ClaveDesk2026");
    await page.getByTestId("auth-submit-btn").click();

    // 2. Onboarding ensanchado en desktop (md:max-w-xl ~576px) sin overflow
    await expect(page.getByTestId("onboarding-step-1")).toBeVisible({ timeout: 10_000 });
    const onboardingMainBox = await page.locator('[data-testid="onboarding-wizard"] main').boundingBox();
    expect(onboardingMainBox).not.toBeNull();
    expect(onboardingMainBox!.width).toBeGreaterThanOrEqual(520);
    expect(onboardingMainBox!.width).toBeLessThanOrEqual(600);
    const onboardingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    );
    expect(onboardingOverflow).toBe(true);

    await page.getByTestId("onboarding-emitter-nif").fill("12345678Z");
    await page.getByTestId("onboarding-next-btn").click();
    await expect(page.getByTestId("onboarding-step-2")).toBeVisible();
    await page.getByTestId("onboarding-finish-btn").click();

    // 3. Shell principal a ancho completo + sidebar fija + barra inferior oculta
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });

    const shellBox = await page.getByTestId("app-shell-root").boundingBox();
    expect(shellBox).not.toBeNull();
    expect(shellBox!.width).toBeGreaterThanOrEqual(1240);

    const sidebar = page.getByTestId("desktop-navigation-sidebar");
    await expect(sidebar).toBeVisible();
    const sidebarBox = await sidebar.boundingBox();
    expect(sidebarBox).not.toBeNull();
    expect(sidebarBox!.x).toBeLessThanOrEqual(2);
    expect(sidebarBox!.width).toBeGreaterThanOrEqual(250);
    expect(sidebarBox!.width).toBeLessThanOrEqual(280);

    await expect(page.getByTestId("global-bottom-nav")).toBeHidden();
    await expect(page.getByTestId("open-threads-drawer-btn")).toBeHidden();

    // 4. Botones de cabecera desktop: Voz y Subir documento abren overlays centrados y acotados
    const voiceBtn = page.getByTestId("desktop-header-voice-btn");
    await expect(voiceBtn).toBeVisible();
    await voiceBtn.click();
    const voiceOverlay = page.getByTestId("global-voice-overlay");
    await expect(voiceOverlay).toBeVisible();
    const voicePanelBox = await voiceOverlay.locator(".clipboard-panel").boundingBox();
    expect(voicePanelBox).not.toBeNull();
    expect(voicePanelBox!.width).toBeLessThanOrEqual(560);
    await page.getByTestId("voice-overlay-close-btn").click();
    await expect(voiceOverlay).toBeHidden();

    const captureBtn = page.getByTestId("global-header-capture-btn");
    await expect(captureBtn).toBeVisible();
    await expect(captureBtn).toContainText("Subir documento");
    await expect(captureBtn).not.toContainText("Capturar");
    await captureBtn.click();
    const cameraSheet = page.getByTestId("global-camera-choice-sheet");
    await expect(cameraSheet).toBeVisible();
    const cameraPanelBox = await cameraSheet.locator(".clipboard-panel").boundingBox();
    expect(cameraPanelBox).not.toBeNull();
    expect(cameraPanelBox!.width).toBeLessThanOrEqual(560);

    // Microcopy de escritorio sin términos de cámara móvil
    await expect(cameraSheet).toContainText("¿Qué quieres subir?");
    await expect(cameraSheet).toContainText(
      "Todo se procesa y guarda en local en tu ordenador"
    );
    await expect(cameraSheet).not.toContainText("Capturar");
    await expect(cameraSheet).not.toContainText("Escanear");
    await expect(cameraSheet).not.toContainText("Hacer foto");
    await expect(page.getByTestId("camera-choice-document-btn")).toContainText(
      "Subir documento o factura"
    );
    await expect(page.getByTestId("camera-choice-ticket-btn")).toHaveCount(0);
    await expect(page.getByTestId("camera-choice-sitelog-btn")).toContainText(
      "Subir imagen para Diario de Obra"
    );

    // Zona drag & drop visible y validación de formato no compatible
    const dropzone = page.getByTestId("camera-choice-dropzone");
    await expect(dropzone).toBeVisible();
    await dropzone.evaluate((el) => {
      const dt = new DataTransfer();
      dt.items.add(new File(["hola"], "notas.txt", { type: "text/plain" }));
      el.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
      el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    const dropError = page.getByTestId("camera-choice-drop-error");
    await expect(dropError).toBeVisible();
    await expect(dropError).toContainText("Formato no compatible");
    await expect(cameraSheet).toBeVisible();

    await page.getByTestId("camera-choice-cancel-btn").click();
    await expect(cameraSheet).toBeHidden();

    // 5. Navegación vía sidebar a Chat (ancho acotado <= 800px)
    await page.getByTestId("sidebar-nav-chat").click();
    const chatTimeline = page.getByTestId("chat-timeline");
    await expect(chatTimeline).toBeVisible();
    const chatBox = await chatTimeline.boundingBox();
    expect(chatBox).not.toBeNull();
    expect(chatBox!.width).toBeLessThanOrEqual(800);
    await expect(page.getByTestId("desktop-header-back-btn")).toBeVisible();

    // 6. Navegación a Ajustes
    await page.getByTestId("sidebar-nav-settings").click();
    const settingsView = page.getByTestId("settings-view");
    await expect(settingsView).toBeVisible();
    const settingsBox = await settingsView.boundingBox();
    expect(settingsBox).not.toBeNull();
    expect(settingsBox!.width).toBeLessThanOrEqual(920);

    // 7. Navegación a Documentos (sidebar limpia, selector Nuevo documento + Subir documento)
    await expect(page.getByTestId("sidebar-nav-quotes")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-nav-actas")).toHaveCount(0);
    await page.getByTestId("sidebar-nav-documents").click();
    await expect(page.getByTestId("documents-page")).toBeVisible();
    const docsNewBtn = page.getByTestId("documents-fab-new-btn");
    await expect(docsNewBtn).toBeVisible();
    await expect(docsNewBtn).toContainText("Nuevo documento");
    const docsFab = page.getByTestId("documents-fab-scan-btn");
    await expect(docsFab).toContainText("Subir documento");
    await expect(docsFab).not.toContainText("Escanear");
    const fabBox = await docsFab.boundingBox();
    expect(fabBox).not.toBeNull();
    expect(fabBox!.x + fabBox!.width).toBeGreaterThanOrEqual(1200);
    expect(fabBox!.x + fabBox!.width).toBeLessThanOrEqual(1280);

    // 7b. Carpeta vacía en Facturas muestra «Nueva factura» + «Subir archivo» (sin «Escanear») y modal vacío con CTA
    await page.getByTestId("documents-folder-card-facturas").click();
    await expect(page.getByTestId("documents-folder-page-facturas")).toBeVisible();
    await expect(page.getByTestId("folder-primary-action-btn")).toContainText("Nueva factura");
    await expect(page.getByTestId("folder-fab-scan-btn")).toContainText("Subir archivo");
    await expect(page.getByTestId("folder-fab-scan-btn")).not.toContainText("Escanear");
    await expect(page.getByTestId("folder-empty-primary-btn")).toContainText("Nueva factura");
    await expect(page.getByTestId("folder-empty-scan-btn")).toContainText("Subir archivo");
    await expect(page.getByTestId("folder-empty-scan-btn")).not.toContainText("Escanear");

    await page.getByTestId("folder-primary-action-btn").click();
    await expect(page.getByTestId("new-invoice-picker-modal")).toBeVisible();
    await expect(page.getByTestId("new-invoice-picker-empty")).toBeVisible();
    await expect(page.getByTestId("new-invoice-create-quote-btn")).toContainText(
      "Crear presupuesto nuevo para facturar"
    );
    await page.getByTestId("new-invoice-picker-close-btn").click();
    await expect(page.getByTestId("new-invoice-picker-modal")).toBeHidden();

    // 7c. Hucha Fiscal en escritorio oculta «Escanear ticket» y muestra «Añadir ticket»
    await page.getByTestId("sidebar-nav-fiscal").click();
    await expect(page.getByTestId("fiscal-dashboard-view")).toBeVisible();
    await expect(page.getByTestId("fiscal-scan-ticket-btn")).toHaveCount(0);
    await expect(page.getByTestId("fiscal-manual-ticket-btn")).toBeVisible();
    await expect(page.getByTestId("fiscal-manual-ticket-btn")).toContainText("Añadir ticket");

    // 8. Vuelta a Inicio y comprobación final de overflow y errores
    await page.getByTestId("sidebar-nav-home").click();
    await expect(page.getByTestId("home-hub-view")).toBeVisible();

    const homeBox = await page.getByTestId("home-hub-view").boundingBox();
    expect(homeBox).not.toBeNull();
    expect(homeBox!.width).toBeGreaterThanOrEqual(900);

    const noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    );
    expect(noHorizontalOverflow).toBe(true);
    expect(pageErrors).toEqual([]);
  });
});
