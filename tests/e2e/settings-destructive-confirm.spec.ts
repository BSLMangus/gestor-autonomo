import { expect, test, type BrowserContext, type Page } from "@playwright/test";

test.use({
  viewport: { width: 360, height: 780 },
});

async function setupOfflineAndOnboard(page: Page, context: BrowserContext) {
  const externalRequests: string[] = [];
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
      externalRequests.push(url);
      await route.abort();
      return;
    }
    await route.continue();
  });

  await page.clock.install({ time: new Date("2026-11-22T10:00:00") });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  await expect(page.getByTestId("auth-screen")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("auth-name-input").fill("Reformas Prueba Confirmación");
  await page.getByTestId("auth-email-input").fill("confirm@obralocal.es");
  await page.getByTestId("auth-password-input").fill("ClaveConfirm2026");
  await page.getByTestId("auth-password-confirm-input").fill("ClaveConfirm2026");
  await page.getByTestId("auth-submit-btn").click();

  await expect(page.getByTestId("onboarding-wizard")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("onboarding-emitter-nif").fill("12345678Z");
  await page.getByTestId("onboarding-emitter-phone").fill("+34600112233");
  await page.getByTestId("onboarding-emitter-address").fill("C/ Mayor 10, 28013 Madrid");
  await page.getByTestId("onboarding-emitter-iban").fill("ES9121000418450200051332");
  await page.getByTestId("onboarding-next-btn").click();

  await expect(page.getByTestId("onboarding-step-2")).toBeVisible();
  await page.getByTestId("onboarding-finish-btn").click();
  await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });

  return { externalRequests, pageErrors };
}

async function createClient(page: Page, name: string) {
  await page.getByTestId("home-card-clients").click();
  await expect(page.getByTestId("clients-view")).toBeVisible();
  await page.getByTestId("clients-new-btn").click();
  await expect(page.getByTestId("client-profile-widget")).toBeVisible();
  await page.getByTestId("client-widget-name-input").fill(name);
  await page.getByTestId("client-widget-save-btn").click();
  await expect(page.getByTestId("generative-widget-overlay")).toBeHidden();
  await page.getByTestId("global-nav-home-btn").click();
  await expect(page.getByTestId("home-hub-view")).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByTestId("open-threads-drawer-btn").click();
  await expect(page.getByTestId("app-navigation-drawer")).toBeVisible();
  await page.getByTestId("drawer-nav-settings").click();
  await expect(page.getByTestId("settings-view")).toBeVisible();
}

test.describe("P0-2 — Confirmación obligatoria en acciones destructivas de Ajustes", () => {
  test("«Empezar en limpio» exige confirmación con ConfirmDeleteDialog y cancelar conserva los datos", async ({
    page,
    context,
  }) => {
    const { externalRequests, pageErrors } = await setupOfflineAndOnboard(page, context);

    await createClient(page, "Cliente Antes De Limpiar");
    await expect(page.getByTestId("home-card-clients")).toContainText("1 fichas y obras");

    await openSettings(page);

    // Pulsar «Empezar en limpio» debe abrir el alertdialog sin borrar todavía
    await page.getByTestId("start-clean-btn").click();
    const confirmDialog = page.getByTestId("settings-start-clean-confirm-dialog");
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toHaveAttribute("role", "alertdialog");
    await expect(page.getByTestId("settings-view")).toBeVisible();

    // Cancelar cierra el diálogo y conserva los datos intactos
    await page.getByTestId("settings-start-clean-cancel-btn").click();
    await expect(confirmDialog).toBeHidden();
    await page.getByTestId("global-nav-home-btn").click();
    await expect(page.getByTestId("home-hub-view")).toBeVisible();
    await expect(page.getByTestId("home-card-clients")).toContainText("1 fichas y obras");

    // Volver a pulsar y confirmar sí ejecuta el reinicio en limpio
    await openSettings(page);
    await page.getByTestId("start-clean-btn").click();
    await expect(confirmDialog).toBeVisible();
    await page.getByTestId("settings-start-clean-confirm-btn").click();

    await expect(confirmDialog).toBeHidden();
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("home-card-clients")).toContainText("0 fichas y obras");

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("«Importar copia» exige confirmación, cancelar limpia el input y permite re-seleccionar el mismo JSON", async ({
    page,
    context,
  }, testInfo) => {
    const { externalRequests, pageErrors } = await setupOfflineAndOnboard(page, context);
    const backupFilePath = testInfo.outputPath("copia-real-prueba.json");

    // Crear cliente inicial y exportar copia real
    await createClient(page, "Cliente Copia Original");
    await expect(page.getByTestId("home-card-clients")).toContainText("1 fichas y obras");

    await openSettings(page);
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-backup-btn").click();
    const download = await downloadPromise;
    await download.saveAs(backupFilePath);

    // Crear un segundo cliente después de la copia
    await page.getByTestId("global-nav-home-btn").click();
    await expect(page.getByTestId("home-hub-view")).toBeVisible();
    await createClient(page, "Cliente Nuevo Tras Backup");
    await expect(page.getByTestId("home-card-clients")).toContainText("2 fichas y obras");

    // Seleccionar la copia debe abrir el diálogo con el nombre del archivo sin sobrescribir la BD
    await openSettings(page);
    const fileInput = page.getByTestId("import-backup-input");
    const confirmDialog = page.getByTestId("settings-import-backup-confirm-dialog");

    await fileInput.setInputFiles(backupFilePath);
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toHaveAttribute("role", "alertdialog");
    await expect(confirmDialog).toContainText("copia-real-prueba.json");

    // Cancelar cierra el diálogo y limpia input.value
    await page.getByTestId("settings-import-backup-cancel-btn").click();
    await expect(confirmDialog).toBeHidden();
    const inputValueAfterCancel = await fileInput.evaluate((el) => (el as HTMLInputElement).value);
    expect(inputValueAfterCancel).toBe("");

    // Sin salir de Ajustes, re-seleccionar exactamente el mismo archivo vuelve a abrir el diálogo
    await fileInput.setInputFiles(backupFilePath);
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toContainText("copia-real-prueba.json");

    // Cancelar de nuevo conserva intactos los 2 clientes
    await page.getByTestId("settings-import-backup-cancel-btn").click();
    await expect(confirmDialog).toBeHidden();
    await page.getByTestId("global-nav-home-btn").click();
    await expect(page.getByTestId("home-hub-view")).toBeVisible();
    await expect(page.getByTestId("home-card-clients")).toContainText("2 fichas y obras");

    // Volver a seleccionar y confirmar restaura la copia (1 cliente original)
    await openSettings(page);
    await fileInput.setInputFiles(backupFilePath);
    await expect(confirmDialog).toBeVisible();
    await page.getByTestId("settings-import-backup-confirm-btn").click();

    await expect(confirmDialog).toBeHidden();
    await expect(page.getByTestId("home-hub-view")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("home-card-clients")).toContainText("1 fichas y obras");

    await page.getByTestId("home-card-clients").click();
    await expect(page.getByTestId("clients-view")).toBeVisible();
    await expect(page.getByTestId("clients-view")).toContainText("Cliente Copia Original");
    await expect(page.getByTestId("clients-view")).not.toContainText("Cliente Nuevo Tras Backup");

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
