import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import type { LocalInferenceAdapterImpl } from "../../agent/inference/localInferenceAdapter";
import { isFirebaseAuthConfigured } from "../../core/auth/firebaseAuthService";
import { exportBackupFile } from "../../core/backup/backupFileExporter";
import { BackupService } from "../../core/backup/backupService";
import { ResetService } from "../../core/backup/resetService";
import {
  getRevenueCatConfig,
  type SubscriptionStatus,
} from "../../core/billing/subscriptionService";
import { TEXT_LIMITS } from "../../core/contracts/textLimits";
import type {
  AppSettingsRecord,
  DocumentImportReviewDraft,
  LocalAccountRecord,
  LocalFileBridge,
  MemoryCoordinator,
  PdfColorPaletteId,
  SeriesType,
  SqliteExecutor,
} from "../../core/contracts/types";
import { SettingsRepository } from "../../core/db/repositories/settingsRepo";
import { resizeLogoFileToDataUrl } from "../../core/files/logoImageHelper";
import { getFiscalYearFromIso, getLocalTodayIso } from "../../core/fiscal/dateQuarter";
import type { DocumentScannerService } from "../../core/hardware/documentScannerService";
import type { VoiceInputAdapter } from "../../core/hardware/voiceAdapter";
import { BACK_PRIORITY } from "../../core/navigation/routes";
import type { OcrPort } from "../../core/ports/mediaPorts";
import { ConfirmDeleteDialog } from "../../ui/ConfirmDeleteDialog";
import { useZoomTextEditor } from "../../ui/zoomTextEditorContext";
import { ZoomableTextField } from "../../ui/ZoomableTextField";
import {
  ApkUpdaterService,
  type AvailableUpdateInfo,
  type InstalledAppVersion,
} from "../../core/updates/apkUpdaterService";
import type { CapacitorLlmAdapter } from "../llm/capacitorLlmAdapter";
import type { MediaPipeLlmAdapter } from "../llm/mediaPipeAdapter";
import { PricingCatalogPanel } from "../pricing/PricingCatalogPanel";
import { PdfPalettePicker } from "../pdf/PdfPalettePicker";
import { isIosSafariBrowser } from "../pwa/pwaEnvironment";
import { UpdateBanner } from "../updates/UpdateBanner";
import { QuoteDefaultsCard } from "./QuoteDefaultsCard";
import { InstallerActaSettingsCard } from "./InstallerActaSettingsCard";
import { isUsingDevSuperAdminPin, verifySuperAdminPin } from "./superAdminAuth";
import { SuperAdminLlmPanel } from "./SuperAdminLlmPanel";
import { TaxCalendarSettingsCard } from "./TaxCalendarSettingsCard";
import { OfflineVoiceSettingsCard } from "../voice/OfflineVoiceSettingsCard";
import { useOfflineVoice } from "../voice/offlineVoiceContext";

interface SettingsSheetProps {
  executor: SqliteExecutor;
  inferenceAdapter: LocalInferenceAdapterImpl;
  mediaPipeAdapter: MediaPipeLlmAdapter;
  capacitorLlmAdapter: CapacitorLlmAdapter;
  memoryCoordinator: MemoryCoordinator;
  ocrPort: OcrPort;
  voiceAdapter?: VoiceInputAdapter;
  refreshTick: number;
  activeSection: "general" | "personalizacion";
  activeAccount: LocalAccountRecord | null;
  onSelectSection: (section: "general" | "personalizacion") => void;
  onOpenDocumentImport: (draft: DocumentImportReviewDraft, currentHourlyRateCents: number) => void;
  superAdminUnlocked: boolean;
  onSetSuperAdminUnlocked: (unlocked: boolean) => void;
  onDataRebuilt: (options?: { resetRoute?: boolean }) => Promise<void>;
  onReopenOnboarding: () => Promise<void>;
  onLogout: () => Promise<void>;
  subscriptionStatus?: SubscriptionStatus | null;
  onManageSubscription?: () => void;
  storageMode?: "capacitor_wal" | "web_opfs_worker" | "memory";
  storagePersisted?: boolean | null;
  isStandalonePwa?: boolean;
  onDeleteAccount?: (input: {
    password?: string;
    wipeLocalBusinessData: boolean;
  }) => Promise<void>;
  apkUpdaterService?: ApkUpdaterService;
  documentScannerService?: DocumentScannerService;
  fileBridge?: LocalFileBridge;
  onUpdateFound?: (update: AvailableUpdateInfo) => void;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
}

export function SettingsSheet({
  executor,
  inferenceAdapter,
  mediaPipeAdapter,
  capacitorLlmAdapter,
  memoryCoordinator,
  ocrPort,
  voiceAdapter,
  refreshTick,
  activeSection,
  activeAccount,
  onSelectSection,
  onOpenDocumentImport,
  superAdminUnlocked,
  onSetSuperAdminUnlocked,
  onDataRebuilt,
  onReopenOnboarding,
  onLogout,
  subscriptionStatus,
  onManageSubscription,
  storageMode,
  storagePersisted,
  isStandalonePwa,
  onDeleteAccount,
  apkUpdaterService,
  documentScannerService,
  fileBridge,
  onUpdateFound,
  registerBackHandler,
}: SettingsSheetProps) {
  const fiscalYear = getFiscalYearFromIso(getLocalTodayIso());
  const [emitterName, setEmitterName] = useState("");
  const [emitterNif, setEmitterNif] = useState("");
  const [emitterAddr, setEmitterAddr] = useState("");
  const [emitterPhone, setEmitterPhone] = useState("");
  const [emitterEmail, setEmitterEmail] = useState("");
  const [emitterIban, setEmitterIban] = useState("");
  const [emitterBankName, setEmitterBankName] = useState("");
  const [emitterLogoDataUrl, setEmitterLogoDataUrl] = useState<string | null>(null);
  const [pdfColorPalette, setPdfColorPalette] = useState<PdfColorPaletteId>("pastel");
  const [showPaletteRegenerateDialog, setShowPaletteRegenerateDialog] = useState(false);
  const [paletteBusy, setPaletteBusy] = useState(false);
  const [defaultVatRate, setDefaultVatRate] = useState("21");
  const [irpfReserveRate, setIrpfReserveRate] = useState("20");
  const [loadedSettings, setLoadedSettings] = useState<AppSettingsRecord | null>(null);

  const [seqPRE, setSeqPRE] = useState("0");
  const [seqANT, setSeqANT] = useState("0");
  const [seqFAC, setSeqFAC] = useState("0");
  const [seqOBR, setSeqOBR] = useState("0");
  const [seqACT, setSeqACT] = useState("0");

  const [backupPassword, setBackupPassword] = useState("");
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    kind: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState("");
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const tapTimestampsRef = useRef<number[]>([]);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmStartCleanOpen, setConfirmStartCleanOpen] = useState(false);
  const [startCleanDialogError, setStartCleanDialogError] = useState<string | null>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [importDialogError, setImportDialogError] = useState<string | null>(null);

  const updater = useRef<ApkUpdaterService>(apkUpdaterService ?? new ApkUpdaterService()).current;
  const offlineVoice = useOfflineVoice();
  const { enabled: expandLongTextInputs, setEnabled: setExpandLongTextInputs } = useZoomTextEditor();
  const [savingExpandToggle, setSavingExpandToggle] = useState(false);
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckInfo, setUpdateCheckInfo] = useState<string | null>(null);
  const [foundUpdateInSettings, setFoundUpdateInSettings] = useState<AvailableUpdateInfo | null>(
    null
  );
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState("");
  const [requireReauthPassword, setRequireReauthPassword] = useState(false);
  const [wipeLocalOnAccountDelete, setWipeLocalOnAccountDelete] = useState(true);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const revenueCatCfg = getRevenueCatConfig();
  const firebaseEnabled = isFirebaseAuthConfigured();
  const isNative = Capacitor.isNativePlatform();
  const webManagementUrl =
    !isNative && subscriptionStatus?.managementUrl && /^https:\/\//i.test(subscriptionStatus.managementUrl.trim())
      ? subscriptionStatus.managementUrl.trim()
      : null;

  useEffect(() => {
    let active = true;
    void updater.getInstalledVersion().then((ver) => {
      if (active && ver) setInstalledVersion(ver);
    });
    return () => {
      active = false;
    };
  }, [updater]);

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setUpdateCheckInfo(null);
    try {
      const res = await updater.checkForUpdate();
      if (res.status === "unsupported") {
        setUpdateCheckInfo("La comprobación automática de APK se ejecuta en la app Android.");
        return;
      }
      if (res.status === "available") {
        setFoundUpdateInSettings(res.update);
        onUpdateFound?.(res.update);
        return;
      }
      if (res.status === "up_to_date") {
        setFoundUpdateInSettings(null);
        setUpdateCheckInfo(
          `Tu app está en la última versión (v${res.installedVersionName}).`
        );
        return;
      }
      setUpdateCheckInfo(
        "No se pudo comprobar (sin conexión o sin versión publicada todavía)."
      );
    } finally {
      setCheckingUpdates(false);
    }
  };

  const loadSettings = async () => {
    const repo = new SettingsRepository(executor);
    const [settings, sequences] = await Promise.all([
      repo.getAppSettings(),
      repo.listSequences(fiscalYear),
    ]);
    setEmitterName(settings.emitter_name);
    setEmitterNif(settings.emitter_nif);
    setEmitterAddr(settings.emitter_fiscal_address);
    setEmitterPhone(settings.emitter_phone);
    setEmitterEmail(settings.emitter_email);
    setEmitterIban(settings.emitter_iban);
    setEmitterBankName(settings.emitter_bank_name);
    setEmitterLogoDataUrl(settings.emitter_logo_data_url);
    setPdfColorPalette(settings.pdf_color_palette);
    setDefaultVatRate(String(settings.default_vat_rate));
    setIrpfReserveRate(String(settings.irpf_reserve_rate));
    setLoadedSettings(settings);

    const mapSeq = new Map<SeriesType, number>();
    for (const s of sequences) mapSeq.set(s.series_type, s.last_seq);
    setSeqPRE(String(mapSeq.get("PRE") ?? 0));
    setSeqANT(String(mapSeq.get("ANT") ?? 0));
    setSeqFAC(String(mapSeq.get("FAC") ?? 0));
    setSeqOBR(String(mapSeq.get("OBR") ?? 0));
    setSeqACT(String(mapSeq.get("ACT") ?? 0));
  };

  useEffect(() => {
    void loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [executor, refreshTick]);

  useEffect(() => {
    if (!showAdminModal || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      setShowAdminModal(false);
      return true;
    });
  }, [showAdminModal, registerBackHandler]);

  useEffect(() => {
    if (!showPaletteRegenerateDialog || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      if (paletteBusy) return true;
      setShowPaletteRegenerateDialog(false);
      return true;
    });
  }, [showPaletteRegenerateDialog, paletteBusy, registerBackHandler]);

  useEffect(() => {
    if (!showDeleteAccountModal || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      if (deletingAccount) return true;
      setShowDeleteAccountModal(false);
      return true;
    });
  }, [showDeleteAccountModal, deletingAccount, registerBackHandler]);

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount || deletingAccount) return;
    setDeleteAccountError(null);
    setDeletingAccount(true);
    try {
      await onDeleteAccount({
        password: deleteAccountPassword.trim() || undefined,
        wipeLocalBusinessData: true,
      });
      setShowDeleteAccountModal(false);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.startsWith("REAUTH_REQUIRED:")) {
        setRequireReauthPassword(true);
        setDeleteAccountError(raw.replace(/^REAUTH_REQUIRED:\s*/i, ""));
      } else {
        setDeleteAccountError(raw);
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleSelectPdfPalette = async (nextPalette: PdfColorPaletteId) => {
    if (nextPalette === pdfColorPalette || paletteBusy || busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPaletteBusy(true);
    try {
      const settingsRepo = new SettingsRepository(executor);
      const updated = await settingsRepo.updatePdfColorPalette(nextPalette);
      setPdfColorPalette(updated.pdf_color_palette);
      setLoadedSettings(updated);
      const existingCount = await settingsRepo.countExistingDocuments();
      if (existingCount > 0) {
        setShowPaletteRegenerateDialog(true);
      } else {
        setStatusMsg("Paleta de colores PDF guardada.");
        await onDataRebuilt({ resetRoute: false });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPaletteBusy(false);
    }
  };

  const handleConfirmRegeneratePdfs = async () => {
    setErrorMsg(null);
    setPaletteBusy(true);
    try {
      const settingsRepo = new SettingsRepository(executor);
      await settingsRepo.invalidateAllCachedDocumentPdfs(fileBridge);
      setShowPaletteRegenerateDialog(false);
      setStatusMsg(
        "Paleta actualizada. Se regenerarán todos los documentos PDF existentes con el nuevo diseño."
      );
      await onDataRebuilt({ resetRoute: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPaletteBusy(false);
    }
  };

  const handleOnlyNewPdfs = async () => {
    setShowPaletteRegenerateDialog(false);
    setStatusMsg(
      "Paleta guardada. Los nuevos documentos PDF usarán el nuevo diseño y los anteriores se mantienen intactos."
    );
    await onDataRebuilt({ resetRoute: false });
  };

  const handleSaveEmitter = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await new SettingsRepository(executor).updateEmitterProfile({
        emitter_name: emitterName,
        emitter_nif: emitterNif,
        emitter_fiscal_address: emitterAddr,
        emitter_phone: emitterPhone,
        emitter_email: emitterEmail,
        emitter_iban: emitterIban,
        emitter_bank_name: emitterBankName,
        emitter_logo_data_url: emitterLogoDataUrl,
      });
      await onDataRebuilt({ resetRoute: false });
      setStatusMsg("Perfil fiscal emisor guardado.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogoFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const nextUrl = await resizeLogoFileToDataUrl(file);
      setEmitterLogoDataUrl(nextUrl);
      await new SettingsRepository(executor).updateEmitterProfile({
        emitter_name: emitterName,
        emitter_nif: emitterNif,
        emitter_fiscal_address: emitterAddr,
        emitter_phone: emitterPhone,
        emitter_email: emitterEmail,
        emitter_iban: emitterIban,
        emitter_bank_name: emitterBankName,
        emitter_logo_data_url: nextUrl,
      });
      setStatusMsg("Logotipo actualizado para tus PDFs.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTaxSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const vat = Number.parseFloat(defaultVatRate.replace(",", "."));
      const irpf = Number.parseFloat(irpfReserveRate.replace(",", "."));
      await new SettingsRepository(executor).updateTaxSettings({
        default_vat_rate: Number.isFinite(vat) ? vat : 21,
        irpf_reserve_rate: Number.isFinite(irpf) ? irpf : 20,
      });
      await loadSettings();
      setStatusMsg("Impuestos por defecto guardados.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSequences = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await new SettingsRepository(executor).configureSequences(fiscalYear, {
        PRE: Number.parseInt(seqPRE, 10) || 0,
        ANT: Number.parseInt(seqANT, 10) || 0,
        FAC: Number.parseInt(seqFAC, 10) || 0,
        OBR: Number.parseInt(seqOBR, 10) || 0,
        ACT: Number.parseInt(seqACT, 10) || 0,
      });
      setStatusMsg(`Contadores de serie ${fiscalYear} actualizados.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBackupFeedback(null);
    setExportingBackup(true);
    setBusy(true);
    try {
      const envelope = await new BackupService(executor).exportBackupJson(
        backupPassword.trim() || undefined
      );
      const fileName = `gestor-autonomo-backup-${getLocalTodayIso()}.json`;
      const exportRes = await exportBackupFile(JSON.stringify(envelope, null, 2), fileName);
      if (exportRes.channel === "native_share" && exportRes.canceled) {
        setBackupFeedback({
          kind: "info",
          text: "Exportación cancelada. Pulsa de nuevo para guardarla en Drive, Archivos o WhatsApp.",
        });
      } else if (exportRes.channel === "native_share") {
        const msg = envelope.encrypted
          ? `Copia cifrada (${exportRes.fileName}) preparada para guardar o compartir.`
          : `Copia de seguridad (${exportRes.fileName}) preparada para guardar o compartir.`;
        setStatusMsg(msg);
        setBackupFeedback({ kind: "success", text: msg });
      } else {
        const msg = envelope.encrypted
          ? "Copia cifrada AES-256-GCM exportada localmente."
          : "Copia de seguridad exportada localmente.";
        setStatusMsg(msg);
        setBackupFeedback({ kind: "success", text: msg });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setBackupFeedback({ kind: "error", text: msg });
    } finally {
      setExportingBackup(false);
      setBusy(false);
    }
  };

  const handleCancelImportDialog = () => {
    if (busy) return;
    setPendingImportFile(null);
    setImportDialogError(null);
    if (importFileInputRef.current) {
      importFileInputRef.current.value = "";
    }
  };

  const handleImportBackup = async (file: File) => {
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBackupFeedback(null);
    setImportDialogError(null);
    setBusy(true);
    try {
      const raw = await file.text();
      const res = await new BackupService(executor).importBackupJson(
        raw,
        backupPassword.trim() || undefined
      );
      await loadSettings();
      await onDataRebuilt({ resetRoute: true });
      setPendingImportFile(null);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = "";
      }
      const msg = `Copia restaurada: ${res.restoredCounts.jobs ?? 0} obras, ${res.restoredCounts.invoices ?? 0} facturas.`;
      setStatusMsg(msg);
      setBackupFeedback({ kind: "success", text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setImportDialogError(msg);
      setBackupFeedback({ kind: "error", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleStartClean = async () => {
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setStartCleanDialogError(null);
    setBusy(true);
    try {
      await new ResetService(executor).startFromScratch({ PRE: 0, ANT: 0, FAC: 0, OBR: 0, ACT: 0 });
      await fileBridge?.deleteDocumentDirectory("documentos").catch(() => undefined);
      await offlineVoice.clearAllNotes().catch(() => undefined);
      await loadSettings();
      await onDataRebuilt({ resetRoute: true });
      setConfirmStartCleanOpen(false);
      setStatusMsg("Base de datos reiniciada en limpio con contadores a 0.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setStartCleanDialogError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVersionTap = () => {
    if (superAdminUnlocked) return;
    const now = Date.now();
    const recent = tapTimestampsRef.current.filter((t) => now - t <= 4000);
    recent.push(now);
    tapTimestampsRef.current = recent;
    if (recent.length >= 7) {
      tapTimestampsRef.current = [];
      setAdminPinInput("");
      setAdminAuthError(null);
      setShowAdminModal(true);
    }
  };

  const handleAdminUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError(null);
    const ok = await verifySuperAdminPin(adminPinInput);
    if (!ok) {
      setAdminAuthError("PIN incorrecto.");
      return;
    }
    setAdminPinInput("");
    setShowAdminModal(false);
    onSetSuperAdminUnlocked(true);
  };

  return (
    <div data-testid="settings-view" className="flex flex-1 flex-col overflow-y-auto no-scrollbar p-4 space-y-4 text-xs font-sans cotton-paper bg-[#F9F7F2] text-[#2C2621]">
      {/* Selector superior: General | Personalización */}
      <div className="grid grid-cols-2 gap-2 rounded-full border border-[#E5DFD2] bg-[#EFECE4] p-1">
        <button
          type="button"
          data-testid="settings-tab-general"
          onClick={() => onSelectSection("general")}
          className={`min-h-[44px] max-h-[48px] rounded-full text-xs font-semibold cursor-pointer transition-colors ${
            activeSection === "general" ? "bg-[#4B7094] text-[#FFFDF9]" : "text-[#6B6860]"
          }`}
        >
          General y Fiscal
        </button>
        <button
          type="button"
          data-testid="settings-tab-personalizacion"
          onClick={() => onSelectSection("personalizacion")}
          className={`min-h-[44px] max-h-[48px] rounded-full text-xs font-semibold cursor-pointer transition-colors ${
            activeSection === "personalizacion" ? "bg-[#4B7094] text-[#FFFDF9]" : "text-[#6B6860]"
          }`}
        >
          Tarifario
        </button>
      </div>

      {activeSection === "personalizacion" ? (
        <PricingCatalogPanel
          executor={executor}
          ocrPort={ocrPort}
          refreshTick={refreshTick}
          voiceAdapter={voiceAdapter}
          inferenceAdapter={inferenceAdapter}
          documentScannerService={documentScannerService}
          fileBridge={fileBridge}
          registerBackHandler={registerBackHandler}
          onOpenDocumentImport={onOpenDocumentImport}
          onDataChanged={async () => {
            await loadSettings();
            await onDataRebuilt({ resetRoute: false });
          }}
        />
      ) : (
        <>
          {errorMsg && (
        <div role="alert" className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 font-semibold text-[#5A121C]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          data-testid="settings-status-banner"
          className="rounded-xl status-emerald p-2.5 font-semibold"
        >
          {statusMsg}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSaveEmitter(e)}
        className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5"
      >
        <div className="text-sm font-bold text-[#2C2621]">Mis datos de facturación</div>
        <input
          type="text"
          placeholder="Nombre / Razón social"
          value={emitterName}
          onChange={(e) => setEmitterName(e.target.value)}
          className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="NIF/CIF"
            value={emitterNif}
            onChange={(e) => setEmitterNif(e.target.value.toUpperCase())}
            className="min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 font-mono tabular-nums text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
          />
          <input
            type="tel"
            placeholder="Teléfono"
            value={emitterPhone}
            onChange={(e) => setEmitterPhone(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 font-mono tabular-nums text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
          />
        </div>
        <ZoomableTextField
          as="input"
          multiline={false}
          maxLength={TEXT_LIMITS.ADDRESS}
          zoomLabel="Domicilio fiscal completo"
          placeholder="Domicilio fiscal completo"
          value={emitterAddr}
          onValueChange={setEmitterAddr}
          className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
        />
        <input
          type="email"
          data-testid="settings-emitter-email-input"
          placeholder="Email profesional (opcional)"
          value={emitterEmail}
          onChange={(e) => setEmitterEmail(e.target.value)}
          className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            data-testid="settings-emitter-iban-input"
            placeholder="Cuenta bancaria IBAN (opcional)"
            value={emitterIban}
            onChange={(e) => setEmitterIban(e.target.value.toUpperCase())}
            className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 font-mono tabular-nums text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
          />
          <input
            type="text"
            data-testid="settings-emitter-bank-input"
            placeholder="Entidad bancaria (ej. CaixaBank, BBVA)"
            value={emitterBankName}
            onChange={(e) => setEmitterBankName(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
          />
        </div>
        <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#2C2621]">
              Logotipo para presupuestos y facturas PDF
            </span>
            {emitterLogoDataUrl && (
              <button
                type="button"
                data-testid="settings-remove-logo-btn"
                onClick={() => setEmitterLogoDataUrl(null)}
                className="inline-flex min-h-[44px] items-center -my-2 px-2 text-xs font-semibold text-[#DC2626] cursor-pointer"
              >
                Quitar logo
              </button>
            )}
          </div>
          {emitterLogoDataUrl ? (
            <img
              src={emitterLogoDataUrl}
              alt="Logotipo del emisor"
              className="max-h-12 max-w-[140px] rounded bg-[#FFFDF7] p-1 border border-[#E5DFD2] object-contain"
            />
          ) : (
            <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-dashed border-[#E5DFD2] bg-[#FFFDF7] px-3 text-[11px] font-semibold text-[#2C2621]">
              Subir logotipo (PNG / JPG)
              <input
                type="file"
                data-testid="settings-emitter-logo-input"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  void handleLogoFileSelected(file);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>
          )}
        </div>
        <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-2">
          <div>
            <div className="text-[11px] font-semibold text-[#2C2621]">
              Paleta de colores para todos los documentos PDF
            </div>
            <p className="mt-0.5 text-[10px] text-[#6B6860]">
              Se aplicará a presupuestos, facturas, actas y partes de trabajo.
            </p>
          </div>
          <PdfPalettePicker
            compact
            value={pdfColorPalette}
            onChange={(next) => void handleSelectPdfPalette(next)}
            disabled={busy || paletteBusy}
            testIdPrefix="settings-pdf-palette"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] max-h-[48px] w-full rounded-xl bg-[#EA580C] hover:bg-[#D04B00] font-bold text-white cursor-pointer transition-colors"
        >
          Guardar mis datos
        </button>
      </form>

      <form
        onSubmit={(e) => void handleSaveTaxSettings(e)}
        className="ruled-notebook rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5"
      >
        <div>
          <div className="text-sm font-bold text-[#2C2621]">
            Impuestos por defecto (IVA e IRPF)
          </div>
          <p className="mt-0.5 text-[11px] text-[#6B6860]">
            IVA predeterminado para nuevos presupuestos y porcentaje de reserva de IRPF en la Hucha Fiscal.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-1">
            <label
              htmlFor="tax-default-vat"
              className="block text-[11px] font-bold text-[#2C2621]"
            >
              IVA por defecto (%)
            </label>
            <input
              id="tax-default-vat"
              data-testid="settings-default-vat-input"
              type="number"
              step="0.5"
              min="0"
              max="100"
              value={defaultVatRate}
              onChange={(e) => setDefaultVatRate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 font-mono-nums text-xs font-bold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            />
          </div>
          <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-1">
            <label
              htmlFor="tax-irpf-rate"
              className="block text-[11px] font-bold text-[#2C2621]"
            >
              Reserva IRPF (%)
            </label>
            <input
              id="tax-irpf-rate"
              data-testid="settings-irpf-rate-input"
              type="number"
              step="0.5"
              min="0"
              max="100"
              value={irpfReserveRate}
              onChange={(e) => setIrpfReserveRate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 font-mono-nums text-xs font-bold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            />
          </div>
        </div>
        <button
          type="submit"
          data-testid="settings-save-tax-btn"
          disabled={busy}
          className="min-h-[44px] w-full rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer"
        >
          Guardar impuestos
        </button>
      </form>

      <QuoteDefaultsCard
        executor={executor}
        settings={loadedSettings}
        onSettingsUpdated={async (updated) => {
          setLoadedSettings(updated);
          await onDataRebuilt({ resetRoute: false });
        }}
      />

      <InstallerActaSettingsCard
        executor={executor}
        settings={loadedSettings}
        activeAccountEmail={activeAccount?.email ?? ""}
        registerBackHandler={registerBackHandler}
        onSettingsUpdated={async (updated) => {
          setLoadedSettings(updated);
          await onDataRebuilt({ resetRoute: false });
        }}
      />

      <TaxCalendarSettingsCard
        executor={executor}
        settings={loadedSettings}
        onSettingsUpdated={async (updated) => {
          setLoadedSettings(updated);
          await onDataRebuilt({ resetRoute: false });
        }}
      />

      <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-[#2C2621]">Comodidad de escritura</div>
            <div className="mt-0.5 text-[11px] font-semibold text-[#2C2621]">
              Ampliar campos largos al escribir
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B6860]">
              Al tocar descripciones de partidas, notas o direcciones, el campo se amplía en una
              tarjeta flotante para escribir más cómodo.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={expandLongTextInputs}
            aria-label="Ampliar campos largos al escribir"
            data-testid="settings-expand-inputs-toggle"
            disabled={busy || savingExpandToggle}
            onClick={async () => {
              setErrorMsg(null);
              setSavingExpandToggle(true);
              try {
                const next = !expandLongTextInputs;
                await setExpandLongTextInputs(next);
                setStatusMsg(
                  next
                    ? "Ampliación de campos largos activada."
                    : "Ampliación de campos largos desactivada."
                );
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : String(err));
              } finally {
                setSavingExpandToggle(false);
              }
            }}
            className="inline-flex min-h-[44px] min-w-[48px] shrink-0 items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <span
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                expandLongTextInputs ? "bg-[#EA580C]" : "bg-[#E5DFD2]"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-[#FFFDF7] shadow transition-transform ${
                  expandLongTextInputs ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {!Capacitor.isNativePlatform() && <OfflineVoiceSettingsCard />}

      <form
        onSubmit={(e) => void handleSaveSequences(e)}
        className="ruled-notebook rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5"
      >
        <div>
          <div className="text-sm font-bold text-[#2C2621]">
            Contadores correlativos (<span className="font-mono-nums">{fiscalYear}</span>)
          </div>
          <p className="mt-0.5 text-[11px] text-[#6B6860]">
            Último número usado este año en cada tipo de documento. El siguiente sumará 1 automáticamente.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            {
              code: "PRE",
              name: "Presupuestos",
              desc: `Ej. PRE-${fiscalYear}-001`,
              val: seqPRE,
              set: setSeqPRE,
            },
            {
              code: "ANT",
              name: "Facturas de anticipo",
              desc: `Adelantos 40 % (ANT-${fiscalYear}-001)`,
              val: seqANT,
              set: setSeqANT,
            },
            {
              code: "FAC",
              name: "Facturas finales",
              desc: `Liquidaciones (FAC-${fiscalYear}-001)`,
              val: seqFAC,
              set: setSeqFAC,
            },
            {
              code: "OBR",
              name: "Obras / Expedientes",
              desc: `Trabajos abiertos (OBR-${fiscalYear}-001)`,
              val: seqOBR,
              set: setSeqOBR,
            },
            {
              code: "ACT",
              name: "Actas técnicas",
              desc: `Puesta en marcha (ACT-${fiscalYear}-001)`,
              val: seqACT,
              set: setSeqACT,
            },
          ].map((s) => (
            <div
              key={s.code}
              className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-1"
            >
              <label
                htmlFor={`seq-${s.code}`}
                className="block text-[11px] font-bold text-[#2C2621]"
              >
                <span className="font-mono">{s.code}</span> · {s.name}
              </label>
              <div className="font-mono text-[10px] text-[#6B6860]">{s.desc}</div>
              <input
                id={`seq-${s.code}`}
                type="number"
                min="0"
                value={s.val}
                onChange={(e) => s.set(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 font-mono-nums text-xs font-bold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              />
            </div>
          ))}
        </div>
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] w-full rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer"
        >
          Actualizar numeración
        </button>
      </form>

      <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-[#2C2621]">
            Copia de seguridad de tus datos
          </div>
          {!Capacitor.isNativePlatform() && storagePersisted === true && (
            <span
              data-testid="settings-storage-persisted-badge"
              className="rounded-full px-2.5 py-0.5 text-[10px] font-bold status-emerald"
            >
              Almacenamiento persistente
            </span>
          )}
        </div>
        <p
          data-testid="settings-backup-scope-note"
          className="text-[11px] leading-snug text-[#6B6860]"
        >
          La copia de seguridad cifrada guarda los datos de la base de datos (clientes, obras,
          presupuestos, facturas, tickets, agenda y actas); <strong>no incluye los archivos
          adjuntos de la carpeta Documentos</strong>.
        </p>
        {!Capacitor.isNativePlatform() && storageMode === "memory" && (
          <div
            role="alert"
            data-testid="settings-memory-storage-warning"
            className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 text-[11px] font-semibold text-[#5A121C]"
          >
            Este navegador está operando temporalmente en memoria. Cierra pestañas duplicadas o
            sal del modo privado y exporta una copia cifrada para no perder tus datos de la base
            de datos (sin adjuntos de Documentos).
          </div>
        )}
        {!Capacitor.isNativePlatform() &&
          storageMode !== "memory" &&
          isIosSafariBrowser() &&
          !isStandalonePwa && (
            <div
              data-testid="settings-ios-safari-storage-warning"
              className="rounded-xl border border-[#D97706]/35 bg-[#FFF3A1]/70 p-2.5 text-[11px] leading-snug text-[#3E3300]"
            >
              <strong>Aviso para Safari en iOS:</strong> si no instalas la app en tu pantalla de
              inicio (Compartir → «Añadir a pantalla de inicio»), Safari puede borrar los datos
              locales tras 7 días sin uso. Haz copias cifradas periódicas (solo base de datos, sin
              archivos adjuntos de Documentos).
            </div>
          )}
        <input
          type="password"
          data-testid="backup-password-input"
          placeholder="Contraseña opcional para proteger la copia"
          value={backupPassword}
          onChange={(e) => setBackupPassword(e.target.value)}
          className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="export-backup-btn"
            disabled={busy}
            onClick={() => void handleExportBackup()}
            className="min-h-[44px] rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer disabled:opacity-50"
          >
            {exportingBackup ? "Exportando..." : "Exportar copia"}
          </button>
          <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621]">
            Importar copia
            <input
              ref={importFileInputRef}
              type="file"
              data-testid="import-backup-input"
              accept="application/json,.json"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) {
                  setImportDialogError(null);
                  setPendingImportFile(file);
                }
              }}
            />
          </label>
        </div>
        {backupFeedback && (
          <div
            data-testid="backup-inline-feedback"
            role={backupFeedback.kind === "error" ? "alert" : "status"}
            className={`rounded-xl p-2.5 text-[11px] font-semibold break-words ${
              backupFeedback.kind === "error"
                ? "border border-[#DC2626]/30 bg-[#FAD2D8] text-[#5A121C]"
                : backupFeedback.kind === "success"
                  ? "status-emerald"
                  : "border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621]"
            }`}
          >
            {backupFeedback.text}
          </div>
        )}
      </div>

      {updater.isSupported() && (
        <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[#2C2621]">Actualizaciones de la app</div>
              <div className="font-mono text-[11px] text-[#6B6860]">
                {installedVersion
                  ? `Versión instalada: v${installedVersion.versionName} (compilación ${installedVersion.versionCode})`
                  : "Versión instalada: v1.0.0"}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="settings-check-updates-btn"
            disabled={busy || checkingUpdates}
            onClick={() => void handleCheckUpdates()}
            className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621] cursor-pointer"
          >
            {checkingUpdates ? "Comprobando actualizaciones..." : "Buscar actualizaciones"}
          </button>
          {updateCheckInfo && (
            <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 text-[11px] text-[#2C2621]">
              {updateCheckInfo}
            </div>
          )}
          {foundUpdateInSettings && (
            <UpdateBanner
              update={foundUpdateInSettings}
              updaterService={updater}
              onDismiss={
                foundUpdateInSettings.mandatory
                  ? undefined
                  : () => setFoundUpdateInSettings(null)
              }
            />
          )}
        </div>
      )}

      <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#2C2621]">Cuenta y suscripción</div>
            {activeAccount && (
              <div className="truncate text-[11px] text-[#6B6860]">
                {activeAccount.display_name} · {activeAccount.email}
              </div>
            )}
          </div>
          {subscriptionStatus && subscriptionStatus.source !== "unconfigured" && (
            <span
              data-testid="settings-subscription-badge"
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                subscriptionStatus.isActive ? "status-emerald" : "status-tangerine"
              }`}
            >
              {subscriptionStatus.isPromotional
                ? "Acceso especial"
                : subscriptionStatus.isTrial
                  ? "Prueba 7 días"
                  : subscriptionStatus.isActive
                    ? "Activa"
                    : "Inactiva"}
            </span>
          )}
        </div>

        {subscriptionStatus &&
          subscriptionStatus.source !== "unconfigured" &&
          subscriptionStatus.expirationDateMs && (
            <div className="text-[11px] text-[#6B6860]">
              {subscriptionStatus.willRenew ? "Próxima renovación:" : "Acceso válido hasta:"}{" "}
              <span className="font-semibold text-[#2C2621]">
                {new Date(subscriptionStatus.expirationDateMs).toLocaleDateString("es-ES")}
              </span>
            </div>
          )}

        {isNative && onManageSubscription && (
          <button
            type="button"
            data-testid="settings-manage-subscription-btn"
            disabled={busy}
            onClick={onManageSubscription}
            className="min-h-[44px] w-full rounded-xl border border-[#EA580C]/40 bg-[#FFF4EC] font-bold text-[#9A3412] hover:bg-[#FFE8D6] cursor-pointer transition-colors"
          >
            Gestionar o cancelar suscripción en Google Play
          </button>
        )}

        {!isNative && webManagementUrl && (
          <a
            href={webManagementUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="settings-manage-subscription-btn"
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#EA580C]/40 bg-[#FFF4EC] font-bold text-[#9A3412] hover:bg-[#FFE8D6] cursor-pointer transition-colors"
          >
            Gestionar o cancelar suscripción
          </a>
        )}

        {!isNative &&
          !webManagementUrl &&
          subscriptionStatus &&
          subscriptionStatus.source !== "unconfigured" &&
          subscriptionStatus.isActive && (
            <div
              data-testid="settings-manage-subscription-external-note"
              className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 text-[11px] leading-relaxed text-[#6B6860]"
            >
              Tu suscripción activa se gestiona desde su tienda original.
            </div>
          )}

        <button
          type="button"
          data-testid="settings-reopen-onboarding-btn"
          disabled={busy}
          onClick={() => void onReopenOnboarding()}
          className="min-h-[44px] max-h-[48px] w-full rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621] cursor-pointer"
        >
          Asistente de configuración inicial
        </button>
        <button
          type="button"
          data-testid="settings-logout-btn"
          disabled={busy}
          onClick={() => void onLogout()}
          className="min-h-[44px] max-h-[48px] w-full rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer"
        >
          Cerrar sesión
        </button>

        <div className="mt-3 pt-3 border-t border-dashed border-[#DC2626]/30 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#DC2626]">
            Zona peligrosa
          </div>
          <button
            type="button"
            data-testid="start-clean-btn"
            disabled={busy}
            onClick={() => {
              setStartCleanDialogError(null);
              setConfirmStartCleanOpen(true);
            }}
            className="min-h-[44px] max-h-[48px] w-full rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] font-bold text-[#5A121C] cursor-pointer"
          >
            Empezar en limpio
          </button>

          {onDeleteAccount && activeAccount && (
            <button
              type="button"
              data-testid="settings-delete-account-btn"
              disabled={busy}
              onClick={() => {
                setDeleteAccountError(null);
                setDeleteAccountPassword("");
                setRequireReauthPassword(false);
                setWipeLocalOnAccountDelete(true);
                setShowDeleteAccountModal(true);
              }}
              className="min-h-[44px] max-h-[48px] w-full rounded-xl border border-[#DC2626]/30 bg-transparent text-xs font-bold text-[#DC2626] hover:bg-[#FAD2D8]/50 cursor-pointer transition-colors"
            >
              Eliminar cuenta permanentemente
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-[#6B6860]">
          <a
            href={revenueCatCfg.privacyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center px-1.5 underline hover:text-[#2C2621]"
          >
            Privacidad
          </a>
          <span>·</span>
          <a
            href={revenueCatCfg.termsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center px-1.5 underline hover:text-[#2C2621]"
          >
            Términos
          </a>
          <span>·</span>
          <a
            href={revenueCatCfg.deleteAccountUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center px-1.5 underline hover:text-[#2C2621]"
          >
            Ayuda borrado web
          </a>
        </div>
      </div>

      {superAdminUnlocked && (
        <SuperAdminLlmPanel
          executor={executor}
          inferenceAdapter={inferenceAdapter}
          mediaPipeAdapter={mediaPipeAdapter}
          capacitorLlmAdapter={capacitorLlmAdapter}
          memoryCoordinator={memoryCoordinator}
          onLockAdminSession={() => onSetSuperAdminUnlocked(false)}
        />
      )}

      {showAdminModal && (
        <div
          data-testid="superadmin-login-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/55 p-4"
        >
          <form
            onSubmit={(e) => void handleAdminUnlockSubmit(e)}
            className="clipboard-panel w-full max-w-xs rounded-2xl p-4 space-y-3"
          >
            <div className="text-sm font-bold text-[#2C2621]">Acceso Super Admin</div>
            <p className="text-[11px] text-[#6B6860]">
              Introduce el PIN de administrador para configurar modelos locales.
              {isUsingDevSuperAdminPin() ? " (PIN dev por defecto: 246800)" : ""}
            </p>
            {adminAuthError && (
              <div role="alert" className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2 text-[11px] font-semibold text-[#5A121C]">
                {adminAuthError}
              </div>
            )}
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              data-testid="superadmin-pin-input"
              placeholder="PIN de administrador"
              value={adminPinInput}
              onChange={(e) => setAdminPinInput(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 font-mono-nums text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="superadmin-pin-submit"
                className="min-h-[44px] flex-1 rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer"
              >
                Entrar
              </button>
            </div>
          </form>
        </div>
      )}

      {showDeleteAccountModal && (
        <div
          data-testid="delete-account-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/55 p-4"
        >
          <form
            onSubmit={(e) => void handleConfirmDeleteAccount(e)}
            className="clipboard-panel w-full max-w-sm rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3"
          >
            <h3 id="delete-account-title" className="text-sm font-bold text-[#5A121C]">
              Eliminar cuenta permanentemente
            </h3>
            <p className="text-xs leading-relaxed text-[#6B6860]">
              Esta acción eliminará tu cuenta de acceso ({activeAccount?.email}).
              {isNative && onManageSubscription && (
                <>
                  {" "}
                  Recuerda que{" "}
                  <strong className="text-[#2C2621]">
                    eliminar tu cuenta no cancela automáticamente una suscripción activa en Google Play
                  </strong>
                  ; si aún la tienes activa, cancélala antes.
                </>
              )}
              {!isNative && subscriptionStatus?.isActive && (
                <>
                  {" "}
                  Recuerda que{" "}
                  <strong className="text-[#2C2621]">
                    eliminar tu cuenta no cancela automáticamente tu suscripción activa
                  </strong>
                  {webManagementUrl
                    ? "; si aún la tienes activa, cancélala antes."
                    : "; cancélala antes desde su tienda original."}
                </>
              )}
            </p>
            {isNative && onManageSubscription && (
              <button
                type="button"
                disabled={deletingAccount}
                onClick={onManageSubscription}
                className="min-h-[44px] w-full rounded-xl border border-[#EA580C]/40 bg-[#FFF4EC] px-3 text-xs font-bold text-[#9A3412] cursor-pointer"
              >
                Abrir Google Play para cancelar suscripción
              </button>
            )}
            {!isNative && webManagementUrl && (
              <a
                href={webManagementUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#EA580C]/40 bg-[#FFF4EC] px-3 text-xs font-bold text-[#9A3412] cursor-pointer"
              >
                Gestionar o cancelar suscripción
              </a>
            )}
            <label className="flex items-start gap-2 rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8]/50 p-2.5 text-xs text-[#5A121C]">
              <input
                type="checkbox"
                checked={wipeLocalOnAccountDelete}
                disabled
                readOnly
                className="mt-0.5"
              />
              <span>
                Eliminar cuenta borra <strong>obligatoriamente</strong> todos los datos locales de este dispositivo (clientes, obras, presupuestos, facturas, tickets, actas, PDFs, documentos y notas de voz).
              </span>
            </label>
            {(requireReauthPassword || firebaseEnabled) && (
              <div>
                <label
                  htmlFor="delete-account-password"
                  className="block text-[11px] font-semibold text-[#6B6860] mb-1"
                >
                  {requireReauthPassword
                    ? "Contraseña actual (obligatoria para confirmar) *"
                    : "Contraseña actual (si se solicita reautenticación)"}
                </label>
                <input
                  id="delete-account-password"
                  data-testid="delete-account-password-input"
                  type="password"
                  required={requireReauthPassword}
                  disabled={deletingAccount}
                  value={deleteAccountPassword}
                  onChange={(e) => setDeleteAccountPassword(e.target.value)}
                  placeholder="Tu contraseña"
                  className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            )}
            {deleteAccountError && (
              <div
                role="alert"
                className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 text-[11px] font-semibold text-[#5A121C]"
              >
                {deleteAccountError}
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteAccountModal(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-xs font-bold text-[#2C2621] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="confirm-delete-account-btn"
                disabled={deletingAccount}
                className="min-h-[44px] flex-1 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {deletingAccount ? "Eliminando..." : "Eliminar cuenta"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showPaletteRegenerateDialog && (
        <div
          data-testid="palette-regenerate-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="palette-regenerate-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/55 p-4"
        >
          <div className="clipboard-panel w-full max-w-sm rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3">
            <h3
              id="palette-regenerate-title"
              className="text-sm font-bold text-[#2C2621]"
            >
              ¿Actualizar documentos creados anteriormente?
            </h3>
            <p className="text-xs leading-relaxed text-[#6B6860]">
              ¿Quieres regenerar también la paleta de colores del resto de los documentos creados anteriormente (presupuestos, facturas y actas)? Tus importes y numeraciones fiscales no cambiarán.
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                data-testid="palette-regenerate-confirm-btn"
                disabled={paletteBusy}
                onClick={() => void handleConfirmRegeneratePdfs()}
                className="min-h-[44px] w-full rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 font-bold text-white cursor-pointer disabled:opacity-50 transition-colors"
              >
                {paletteBusy ? "Actualizando..." : "Sí, actualizar todos"}
              </button>
              <button
                type="button"
                data-testid="palette-regenerate-only-new-btn"
                disabled={paletteBusy}
                onClick={() => void handleOnlyNewPdfs()}
                className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] hover:bg-[#EFECE4] px-3 font-bold text-[#2C2621] cursor-pointer disabled:opacity-50 transition-colors"
              >
                No, solo los nuevos
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={confirmStartCleanOpen}
        title="¿Empezar en limpio y borrar todos los datos?"
        description="Se eliminarán permanentemente todos tus clientes, obras, presupuestos, facturas, tickets, actas, documentos adjuntos y notas de voz locales, y los contadores volverán a 0. Esta acción no se puede deshacer."
        warningNote="Si quieres conservar tu contabilidad actual, pulsa Cancelar y exporta primero una copia de seguridad."
        confirmLabel="Sí, empezar en limpio"
        errorMsg={startCleanDialogError}
        busy={busy}
        dialogTestId="settings-start-clean-confirm-dialog"
        confirmTestId="settings-start-clean-confirm-btn"
        cancelTestId="settings-start-clean-cancel-btn"
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!busy) {
            setConfirmStartCleanOpen(false);
            setStartCleanDialogError(null);
          }
        }}
        onConfirm={handleStartClean}
      />

      <ConfirmDeleteDialog
        open={pendingImportFile !== null}
        title="¿Restaurar copia y sobrescribir los datos actuales?"
        description={`Vas a importar "${pendingImportFile?.name ?? "copia.json"}". Todos tus clientes, obras, presupuestos, facturas, tickets, actas y agenda actuales serán reemplazados por el contenido de esta copia.`}
        warningNote="Esta acción sobrescribe tu base de datos actual y no se puede deshacer. Si la copia está cifrada, asegúrate de haber escrito su contraseña antes de confirmar."
        confirmLabel="Sí, restaurar copia"
        errorMsg={importDialogError}
        busy={busy}
        dialogTestId="settings-import-backup-confirm-dialog"
        confirmTestId="settings-import-backup-confirm-btn"
        cancelTestId="settings-import-backup-cancel-btn"
        registerBackHandler={registerBackHandler}
        onCancel={handleCancelImportDialog}
        onConfirm={() => {
          if (pendingImportFile) return handleImportBackup(pendingImportFile);
        }}
      />

      <div className="pt-2 pb-4 text-center">
        <button
          type="button"
          data-testid="settings-version-trigger"
          onClick={handleVersionTap}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 font-mono text-[10px] font-medium text-[#6B6860] select-none cursor-pointer"
        >
          <img
            src="/icons/brand-icon.png"
            alt="Logo Gestor Autónomo"
            className="h-4 w-4 rounded-sm object-contain"
          />
          <span>Gestor Autónomo · v{installedVersion?.versionName ?? "1.0.0"}</span>
        </button>
      </div>
        </>
      )}
    </div>
  );
}
