import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DemoSeeder } from "./agent/demoSeeder";
import type { GraphRunner, StorageMode } from "./agent/graphRunner";
import type { LocalInferenceAdapterImpl } from "./agent/inference/localInferenceAdapter";
import type { SeedOverrides } from "./agent/ports";
import { deleteFirebaseAccount, isFirebaseAuthConfigured, logoutFirebase } from "./core/auth/firebaseAuthService";
import { wipeAllLocalDeviceFilesAndState } from "./core/backup/localWipeHelper";
import {
  isSubscriptionEnforcementActive,
  SubscriptionService,
  type SubscriptionStatus,
} from "./core/billing/subscriptionService";
import { DOCUMENT_SCANNER_UI_ENABLED } from "./core/config/featureFlags";
import { parseQuoteAttachmentsJson } from "./core/contracts/schemas";
import { TEXT_LIMITS } from "./core/contracts/textLimits";
import type {
  ActiveWidgetEnvelope,
  AiContentReportReason,
  CameraCaptureResult,
  ChatMessageRecord,
  ChatThreadRecord,
  DocumentCategory,
  DocumentImportReviewDraft,
  DocumentoWithRelations,
  EspecialidadActa,
  HumanDecision,
  InterruptPayload,
  LocalAccountRecord,
  LocalFileBridge,
  MemoryCoordinator,
  PendingGate,
  QuickAction,
  RecoveredDraft,
  RestoredCaptureEvent,
  SqliteExecutor,
  TicketCaptureSource,
  TurnExecutionResult,
} from "./core/contracts/types";
import { ActasRepository } from "./core/db/repositories/actasRepo";
import { AiReportsRepository } from "./core/db/repositories/aiReportsRepo";
import { AuthRepository } from "./core/db/repositories/authRepo";
import { CatalogRepository } from "./core/db/repositories/catalogRepo";
import { ChatRepository } from "./core/db/repositories/chatRepo";
import { ClientsRepository } from "./core/db/repositories/clientsRepo";
import { InvoicesRepository } from "./core/db/repositories/invoicesRepo";
import { JobsRepository } from "./core/db/repositories/jobsRepo";
import { QuotesRepository } from "./core/db/repositories/quotesRepo";
import { SettingsRepository } from "./core/db/repositories/settingsRepo";
import type { DocumentOpenerService } from "./core/files/documentOpener";
import { formatLocalDateTimeIso, getLocalTodayIso } from "./core/fiscal/dateQuarter";
import {
  parseQuotePaymentMethodsJson,
  parseQuotePaymentScheduleJson,
} from "./core/fiscal/fiscalEngine";
import {
  registerTaxNotificationClickListener,
  syncTaxLocalNotifications,
} from "./core/fiscal/taxLocalNotifications";
import type { CameraAdapter } from "./core/hardware/cameraAdapter";
import type { DocumentScannerService } from "./core/hardware/documentScannerService";
import type { VoiceInputAdapter } from "./core/hardware/voiceAdapter";
import {
  BACK_PRIORITY,
  getRouteTitle,
  parseHashToRoute,
  routeToHash,
  useAppRouter,
  type AppRoute,
} from "./core/navigation/routes";
import type { OcrPort, PdfPort, WatermarkPort } from "./core/ports/mediaPorts";
import { sanitizeQuoteItemDescription } from "./core/text/quoteDescriptionSanitizer";
import { ApkUpdaterService, type AvailableUpdateInfo } from "./core/updates/apkUpdaterService";
import { AuthScreen } from "./features/auth/AuthScreen";
import { PaywallScreen } from "./features/billing/PaywallScreen";
import { ChatTimelineView } from "./features/chat/ChatTimelineView";
import {
  GenerativeWidgetOverlay,
  type ProtagonistOverlayState,
} from "./features/chat/widgets/GenerativeWidgetOverlay";
import { getOverlayMetaForWidget, type WidgetRuntimeContext } from "./features/chat/widgets/widgetTypes";
import { ClientProfileView } from "./features/clients/ClientProfileView";
import { ClientsView } from "./features/clients/ClientsView";
import { CalendarScheduleView } from "./features/calendar/CalendarScheduleView";
import { FiscalDashboardView } from "./features/fiscal/FiscalDashboardView";
import { TicketDetailView } from "./features/fiscal/TicketDetailView";
import { HomeHubView } from "./features/home/HomeHubView";
import { InspectorView } from "./features/inspector/InspectorView";
import { InvoiceDetailView } from "./features/invoices/InvoiceDetailView";
import { JobsView } from "./features/jobs/JobsView";
import type { CapacitorLlmAdapter } from "./features/llm/capacitorLlmAdapter";
import type { MediaPipeLlmAdapter } from "./features/llm/mediaPipeAdapter";
import { OnboardingWizard } from "./features/onboarding/OnboardingWizard";
import {
  DocumentPreviewModal,
  type DocumentPreviewRequest,
} from "./features/pdf/DocumentPreviewModal";
import { CarpetaDocumentosPage } from "./features/documents/CarpetaDocumentosPage";
import { getDocumentCategoryMeta } from "./features/documents/documentCategories";
import {
  DocumentPreviewModal as ScannedDocumentPreviewModal,
  type ScannedDocumentDraft,
} from "./features/documents/DocumentPreviewModal";
import { DocumentStorageService } from "./features/documents/documentStorageService";
import { DocumentosPage } from "./features/documents/DocumentosPage";
import { DocumentViewerModal } from "./features/documents/DocumentViewerModal";
import { NewInvoicePickerModal } from "./features/documents/NewInvoicePickerModal";
import { analyzeDocumentsForCatalog } from "./features/pricing/documentImportPipeline";
import { PricingCatalogView } from "./features/pricing/PricingCatalogView";
import { MaterialsCatalogView } from "./features/materials/MaterialsCatalogView";
import { QuoteDetailView } from "./features/quotes/QuoteDetailView";
import { ActaPuestaEnMarchaView } from "./features/actas/ActaPuestaEnMarchaView";
import { SettingsSheet } from "./features/settings/SettingsSheet";
import type { SiteLogService } from "./features/sitelog/siteLogService";
import { usePwaInstallPrompt } from "./features/pwa/usePwaInstallPrompt";
import { UpdateBanner } from "./features/updates/UpdateBanner";
import { AppDesktopSidebar, AppNavigationDrawer } from "./ui/AppNavigationDrawer";
import { BottomQuickBar } from "./ui/BottomQuickBar";
import { ConfirmDeleteDialog } from "./ui/ConfirmDeleteDialog";
import { GlobalCameraChoiceSheet } from "./ui/GlobalCameraChoiceSheet";
import { GlobalVoiceOverlay } from "./ui/GlobalVoiceOverlay";
import { GuardBanners } from "./ui/GuardBanners";
import { MobileShell } from "./ui/MobileShell";
import { PwaInstallBanner } from "./ui/PwaInstallBanner";
import { PwaInstallSheet } from "./ui/PwaInstallSheet";
import { ZoomTextEditorProvider } from "./ui/ZoomTextEditorProvider";
import { OfflineVoiceProvider } from "./features/voice/offlineVoiceContext";
import { OfflineVoiceNotesBanner } from "./features/voice/OfflineVoiceNotesBanner";

export interface AppRuntime {
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  memoryCoordinator: MemoryCoordinator;
  inferenceAdapter: LocalInferenceAdapterImpl;
  mediaPipeAdapter: MediaPipeLlmAdapter;
  capacitorLlmAdapter: CapacitorLlmAdapter;
  ocrPort: OcrPort;
  pdfPort: PdfPort;
  watermarkPort: WatermarkPort;
  documentOpener: DocumentOpenerService;
  cameraAdapter: CameraAdapter;
  documentScannerService?: DocumentScannerService;
  documentStorageService?: DocumentStorageService;
  voiceAdapter: VoiceInputAdapter;
  siteLogService: SiteLogService;
  graphRunner: GraphRunner;
  demoSeeder: DemoSeeder;
  storageMode: StorageMode;
  storagePersisted?: boolean | null;
  isStandalonePwa?: boolean;
  initialStorageError: string | null;
  initialRecoveredDrafts: RecoveredDraft[];
  consumePendingCameraRestores?: () => RestoredCaptureEvent[];
  onCameraRestoredSubscribe?: (cb: (event: RestoredCaptureEvent) => void) => () => void;
}

interface ToastNotification {
  message: string;
  pdfAction?: {
    pdfUri: string | null;
    docKind: "quote" | "invoice" | "acta";
    docId: string;
  };
  documentAction?: {
    doc: DocumentoWithRelations;
  };
}

function buildEnvelopeFromInterrupt(interrupt: InterruptPayload): ActiveWidgetEnvelope {
  if (interrupt.ui_widget_type === "QuoteBuilderWidget") {
    return {
      ui_widget_type: "QuoteBuilderWidget",
      widget_payload: {
        ...interrupt.proposed_payload,
        subtotal_cents: 0,
        vat_cents: 0,
        total_cents: 0,
      },
    };
  }
  if (interrupt.ui_widget_type === "TicketOcrValidatorWidget") {
    return {
      ui_widget_type: "TicketOcrValidatorWidget",
      widget_payload: {
        ...interrupt.proposed_payload,
        ocr_fallback_reason: null,
      },
    };
  }
  if (interrupt.gate_id === "gate_3_invoice") {
    return {
      ui_widget_type: "JobLifecycleActionWidget",
      widget_payload: {
        job_id: interrupt.proposed_payload.job_id,
        quote_id: interrupt.proposed_payload.quote_id,
        invoice_id: null,
        mode: "preview_gate_3",
        pdf_uri: null,
        gate_3_draft: interrupt.proposed_payload,
      },
    };
  }
  return {
    ui_widget_type: "JobLifecycleActionWidget",
    widget_payload: {
      job_id: interrupt.proposed_payload.document_id,
      quote_id:
        interrupt.proposed_payload.document_kind === "quote"
          ? interrupt.proposed_payload.document_id
          : null,
      invoice_id:
        interrupt.proposed_payload.document_kind === "invoice"
          ? interrupt.proposed_payload.document_id
          : null,
      mode: "preview_gate_4",
      pdf_uri: null,
      gate_4_draft: interrupt.proposed_payload,
    },
  };
}

export function App({ runtime }: { runtime: AppRuntime }) {
  const {
    executor,
    fileBridge,
    memoryCoordinator,
    inferenceAdapter,
    mediaPipeAdapter,
    capacitorLlmAdapter,
    ocrPort,
    pdfPort,
    documentOpener,
    cameraAdapter,
    documentScannerService,
    voiceAdapter,
    siteLogService,
    graphRunner,
  } = runtime;

  const authRepo = useMemo(() => new AuthRepository(executor), [executor]);
  const aiReportsRepo = useMemo(() => new AiReportsRepository(executor), [executor]);
  const chatRepo = useMemo(() => new ChatRepository(executor), [executor]);
  const settingsRepo = useMemo(() => new SettingsRepository(executor), [executor]);
  const apkUpdaterService = useMemo(() => new ApkUpdaterService(), []);
  const subscriptionService = useMemo(() => new SubscriptionService(), []);
  const documentStorageService = useMemo(
    () =>
      runtime.documentStorageService ??
      new DocumentStorageService(executor, fileBridge, documentScannerService, memoryCoordinator),
    [runtime.documentStorageService, executor, fileBridge, documentScannerService, memoryCoordinator]
  );

  const [authLoading, setAuthLoading] = useState(true);
  const [hasExistingAccounts, setHasExistingAccounts] = useState(false);
  const [activeAccount, setActiveAccount] = useState<LocalAccountRecord | null>(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [reportedMessageIds, setReportedMessageIds] = useState<Set<string>>(() => new Set());
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdateInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const lastUpdateCheckAtRef = useRef<number>(0);

  const { route, navigate, goBack, goBackOrFallback, canGoBack, registerBackHandler } = useAppRouter({ name: "home" });
  const pwaInstall = usePwaInstallPrompt();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [voiceOverlayOpen, setVoiceOverlayOpen] = useState(false);
  const [cameraChoiceOpen, setCameraChoiceOpen] = useState(false);
  const [newInvoicePickerOpen, setNewInvoicePickerOpen] = useState(false);
  const [restoredOnboardingImportUris, setRestoredOnboardingImportUris] = useState<string[]>([]);

  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const selectAndSetActiveThreadId = useCallback((tid: string | null) => {
    activeThreadIdRef.current = tid;
    setActiveThreadId(tid);
  }, []);

  const [activeThread, setActiveThread] = useState<ChatThreadRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [checkpointStatus, setCheckpointStatus] = useState<"idle" | "interrupted">("idle");
  const [activeInterrupt, setActiveInterrupt] = useState<InterruptPayload | null>(null);

  const [protagonistOverlay, setProtagonistOverlay] = useState<ProtagonistOverlayState | null>(
    null
  );
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const [docPreviewRequest, setDocPreviewRequest] = useState<DocumentPreviewRequest | null>(null);
  const [scannedDraft, setScannedDraft] = useState<ScannedDocumentDraft | null>(null);
  const scannedDraftRef = useRef<ScannedDocumentDraft | null>(null);
  scannedDraftRef.current = scannedDraft;
  const [viewingDocumentId, setViewingDocumentId] = useState<string | null>(null);
  const [busyDocCapture, setBusyDocCapture] = useState(false);
  const [toastSharing, setToastSharing] = useState(false);

  const [recoveredDrafts, setRecoveredDrafts] = useState<RecoveredDraft[]>(
    runtime.initialRecoveredDrafts
  );
  const [storageError] = useState<string | null>(runtime.initialStorageError);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(
    runtime.storagePersisted ?? null
  );
  const [uiError, setUiError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());
  const [superAdminUnlocked, setSuperAdminUnlocked] = useState(false);
  const [threadPendingDelete, setThreadPendingDelete] = useState<{
    thread: ChatThreadRecord;
    source: "drawer" | "header";
  } | null>(null);
  const [deletingThread, setDeletingThread] = useState(false);
  const [deleteThreadError, setDeleteThreadError] = useState<string | null>(null);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const showCleanToast = useCallback((nextToast: ToastNotification) => {
    setToast(nextToast);
  }, []);

  useEffect(() => {
    if (!toast || toastSharing) return;
    const timer = setTimeout(() => {
      setToast(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [toast, toastSharing]);

  const loadThreadsAndActive = useCallback(
    async (explicitThreadId?: string | null) => {
      const [allThreads, drafts] = await Promise.all([
        chatRepo.listThreads(),
        settingsRepo.listActiveRecoveredDrafts(),
      ]);
      setThreads(allThreads);
      setRecoveredDrafts(drafts);

      const targetId =
        explicitThreadId === null ? null : (explicitThreadId ?? activeThreadIdRef.current);

      if (!targetId) {
        selectAndSetActiveThreadId(null);
        setActiveThread(null);
        setMessages([]);
        setCheckpointStatus("idle");
        setActiveInterrupt(null);
        return null;
      }

      const st = await graphRunner.getThreadState(targetId);
      selectAndSetActiveThreadId(st.thread.thread_id);
      setActiveThread(st.thread);
      setMessages(st.messages);
      setCheckpointStatus(st.checkpointStatus);
      setActiveInterrupt(st.activeInterrupt);
      return st;
    },
    [chatRepo, settingsRepo, graphRunner, selectAndSetActiveThreadId]
  );

  useEffect(() => {
    void loadThreadsAndActive(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!apkUpdaterService.isSupported()) return;
    let active = true;
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

    const runSilentCheck = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastUpdateCheckAtRef.current < SIX_HOURS_MS) return;
      lastUpdateCheckAtRef.current = now;
      const res = await apkUpdaterService.checkForUpdate();
      if (!active) return;
      if (res.status === "available") {
        setAvailableUpdate(res.update);
        setUpdateDismissed(false);
      }
    };

    void runSilentCheck(true);

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void runSilentCheck(false);
      }
    })
      .then((h) => {
        if (!active) {
          void h.remove();
        } else {
          listenerHandle = h;
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      void listenerHandle?.remove();
    };
  }, [apkUpdaterService]);

  useEffect(() => {
    let active = true;
    Promise.all([
      authRepo.hasAnyAccount(),
      authRepo.getActiveAccount(),
      aiReportsRepo.listReportedMessageIds(),
    ])
      .then(([hasAny, acc, reportedIds]) => {
        if (!active) return;
        setHasExistingAccounts(hasAny);
        setActiveAccount(acc);
        setReportedMessageIds(new Set(reportedIds));
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authRepo, aiReportsRepo]);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || typeof window === "undefined") return;
    const onPersistenceChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ supported?: boolean; persisted?: boolean }>).detail;
      if (detail && typeof detail.persisted === "boolean") {
        setStoragePersisted(detail.supported === false ? null : detail.persisted);
      }
    };
    window.addEventListener("gestor-autonomo:storage-persistence-changed", onPersistenceChange);
    return () => {
      window.removeEventListener("gestor-autonomo:storage-persistence-changed", onPersistenceChange);
    };
  }, []);

  useEffect(() => {
    if (!activeAccount) {
      setSubscriptionStatus(null);
      setSubscriptionLoading(false);
      return;
    }

    const appUserId = activeAccount.firebase_uid || activeAccount.id;
    const hasFirebaseUid = Boolean(activeAccount.firebase_uid?.trim());
    const enforcementActive = isSubscriptionEnforcementActive({ hasFirebaseUid });
    let active = true;

    const syncSub = async (showLoader: boolean) => {
      if (showLoader && enforcementActive) {
        setSubscriptionLoading(true);
      }
      try {
        const status = await subscriptionService.syncForUser(appUserId, {
          email: activeAccount.email,
          isFirebaseSession: hasFirebaseUid,
        });
        if (active) setSubscriptionStatus(status);
      } finally {
        if (active) setSubscriptionLoading(false);
      }
    };

    void syncSub(true);

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    const onSubVisibilityChange = () => {
      if (document.visibilityState === "visible" && active) {
        void syncSub(false);
      }
    };
    const onSubOnline = () => {
      if (active) {
        void syncSub(false);
      }
    };
    if (enforcementActive) {
      if (Capacitor.isNativePlatform()) {
        void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive && active) {
            void syncSub(false);
          }
        })
          .then((h) => {
            if (!active) {
              void h.remove();
            } else {
              listenerHandle = h;
            }
          })
          .catch(() => undefined);
      } else {
        document.addEventListener("visibilitychange", onSubVisibilityChange);
        window.addEventListener("online", onSubOnline);
      }
    }

    return () => {
      active = false;
      void listenerHandle?.remove();
      document.removeEventListener("visibilitychange", onSubVisibilityChange);
      window.removeEventListener("online", onSubOnline);
    };
  }, [activeAccount, subscriptionService]);

  useEffect(() => {
    let active = true;
    const refreshTodayAndSync = () => {
      const latest = getLocalTodayIso();
      setTodayIso((prev) => (prev === latest ? prev : latest));
      void syncTaxLocalNotifications(executor, latest).catch(() => undefined);
    };

    refreshTodayAndSync();

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
        if (isActive && active) {
          refreshTodayAndSync();
        }
      })
        .then((h) => {
          if (!active) {
            void h.remove();
          } else {
            appStateHandle = h;
          }
        })
        .catch(() => undefined);
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && active) {
        refreshTodayAndSync();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const intervalId = window.setInterval(refreshTodayAndSync, 60 * 60 * 1000);

    return () => {
      active = false;
      void appStateHandle?.remove();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [executor, refreshTick]);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | null = null;
    void registerTaxNotificationClickListener((focusDateIso) => {
      navigate({
        name: "calendar",
        tab: "hacienda",
        ...(focusDateIso ? { focusDateIso } : {}),
      });
    })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          cleanup = fn;
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      cleanup?.();
    };
  }, [navigate]);

  const handleLogout = useCallback(async () => {
    const appUserId = activeAccount ? activeAccount.firebase_uid || activeAccount.id : null;
    setSuperAdminUnlocked(false);
    setDrawerOpen(false);
    setVoiceOverlayOpen(false);
    setCameraChoiceOpen(false);
    setNewInvoicePickerOpen(false);
    setRestoredOnboardingImportUris([]);
    setProtagonistOverlay(null);
    setOverlayError(null);
    setDocPreviewRequest(null);
    if (scannedDraftRef.current) {
      await fileBridge.deleteTempMediaBatch(scannedDraftRef.current.tempUris).catch(() => undefined);
    }
    setScannedDraft(null);
    setViewingDocumentId(null);
    await logoutFirebase();
    await subscriptionService.logoutUser();
    await authRepo.logout();
    await wipeAllLocalDeviceFilesAndState(fileBridge, { appUserId });
    setReportedMessageIds(new Set());
    selectAndSetActiveThreadId(null);
    await loadThreadsAndActive(null);
    setSubscriptionStatus(null);
    setActiveAccount(null);
    setHasExistingAccounts(await authRepo.hasAnyAccount());
    navigate({ name: "home" }, { replace: true });
  }, [
    activeAccount,
    authRepo,
    subscriptionService,
    fileBridge,
    selectAndSetActiveThreadId,
    loadThreadsAndActive,
    navigate,
  ]);

  const requestLogout = useCallback(async () => {
    setLogoutError(null);
    setConfirmLogoutOpen(true);
  }, []);

  const handleConfirmLogout = useCallback(async () => {
    if (loggingOut) return;
    setLogoutError(null);
    setLoggingOut(true);
    try {
      await handleLogout();
      setConfirmLogoutOpen(false);
    } catch (err) {
      setLogoutError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoggingOut(false);
    }
  }, [loggingOut, handleLogout]);

  const handleDeleteAccount = useCallback(
    async (input: { password?: string; wipeLocalBusinessData: boolean }) => {
      if (!activeAccount) return;
      if (isFirebaseAuthConfigured()) {
        await deleteFirebaseAccount(input.password);
      }
      const appUserId = activeAccount.firebase_uid || activeAccount.id;
      setSuperAdminUnlocked(false);
      await subscriptionService.logoutUser();
      await authRepo.deleteAccount(activeAccount.id, {
        wipeLocalBusinessData: true,
      });
      await wipeAllLocalDeviceFilesAndState(fileBridge, { appUserId });
      setReportedMessageIds(new Set());

      setDrawerOpen(false);
      setVoiceOverlayOpen(false);
      setCameraChoiceOpen(false);
      setNewInvoicePickerOpen(false);
      setRestoredOnboardingImportUris([]);
      setProtagonistOverlay(null);
      setOverlayError(null);
      setDocPreviewRequest(null);
      if (scannedDraftRef.current) {
        await fileBridge
          .deleteTempMediaBatch(scannedDraftRef.current.tempUris)
          .catch(() => undefined);
      }
      setScannedDraft(null);
      setViewingDocumentId(null);
      selectAndSetActiveThreadId(null);
      await loadThreadsAndActive(null);
      setSubscriptionStatus(null);
      setActiveAccount(null);
      setHasExistingAccounts(await authRepo.hasAnyAccount());
      navigate({ name: "home" }, { replace: true });
    },
    [
      activeAccount,
      authRepo,
      subscriptionService,
      fileBridge,
      selectAndSetActiveThreadId,
      loadThreadsAndActive,
      navigate,
    ]
  );

  const handleReportAiMessage = useCallback(
    async (input: {
      threadId: string;
      messageId: string;
      reason: AiContentReportReason;
      details: string;
      messageExcerpt: string;
    }) => {
      await aiReportsRepo.createReport({
        thread_id: input.threadId,
        message_id: input.messageId,
        reason: input.reason,
        details: input.details,
        message_excerpt: input.messageExcerpt,
      });
      setReportedMessageIds((prev) => {
        const next = new Set(prev);
        next.add(input.messageId);
        return next;
      });
      showCleanToast({
        message: "Respuesta reportada. Gracias por ayudarnos a mejorar la seguridad de la IA.",
      });
    },
    [aiReportsRepo, showCleanToast]
  );

  const handleReopenOnboarding = useCallback(async () => {
    if (!activeAccount) return;
    const updated = await authRepo.reopenOnboarding(activeAccount.id);
    setActiveAccount(updated);
  }, [authRepo, activeAccount]);

  const openWidgetInOverlay = useCallback(
    (params: {
      widget: ActiveWidgetEnvelope;
      isActiveGate: boolean;
      activePendingGate: PendingGate | null;
      source?: "thread" | "direct";
    }) => {
      const meta = getOverlayMetaForWidget(params.widget);
      setOverlayError(null);
      setProtagonistOverlay({
        kind: "a2ui",
        badge: meta.badge,
        title: meta.title,
        widget: params.widget,
        isActiveGate: params.isActiveGate,
        activePendingGate: params.activePendingGate,
        source: params.source ?? "thread",
      });
    },
    []
  );

  const openOverlayFromTurnResult = useCallback(
    (res: TurnExecutionResult) => {
      if (!res.active_widget) return;
      const pendingGate =
        res.checkpoint_status === "interrupted" && res.active_interrupt
          ? res.active_interrupt.gate_id
          : null;
      openWidgetInOverlay({
        widget: res.active_widget,
        isActiveGate: pendingGate !== null,
        activePendingGate: pendingGate,
        source: "thread",
      });
    },
    [openWidgetInOverlay]
  );

  const openDirectSiteLogWidget = useCallback((rawMediaUri: string | null, activeJobId: string | null) => {
    const envelope: ActiveWidgetEnvelope = {
      ui_widget_type: "SiteLogStampWidget",
      widget_payload: {
        candidate_job_id: activeJobId,
        category: "antes",
        note_text: "",
        raw_media_uri: rawMediaUri,
        stamp_preview_meta: {
          job_code: null,
          client_name: null,
          timestamp_iso: formatLocalDateTimeIso(Date.now()),
        },
      },
    };
    openWidgetInOverlay({
      widget: envelope,
      isActiveGate: false,
      activePendingGate: null,
      source: "direct",
    });
  }, [openWidgetInOverlay]);

  const ensureWritableThread = useCallback(
    async (preferredJobId?: string | null): Promise<{
      threadId: string;
      activeJobId: string | null;
      activeQuoteId: string | null;
    }> => {
      const currentTid = activeThreadIdRef.current;
      if (currentTid) {
        const thr = await chatRepo.getThread(currentTid);
        if (thr && thr.status !== "interrupted") {
          return {
            threadId: thr.thread_id,
            activeJobId: preferredJobId ?? thr.active_job_id,
            activeQuoteId: thr.active_quote_id,
          };
        }
      }
      const created = await graphRunner.createThread({
        title: preferredJobId ? "Presupuesto de obra" : "Nueva conversación",
        active_job_id: preferredJobId ?? null,
      });
      await loadThreadsAndActive(created.thread_id);
      return {
        threadId: created.thread_id,
        activeJobId: created.active_job_id,
        activeQuoteId: created.active_quote_id,
      };
    },
    [chatRepo, graphRunner, loadThreadsAndActive]
  );

  const runTurnAndOpenOverlay = useCallback(
    async (params: {
      text: string;
      action_type?: Parameters<GraphRunner["runTurn"]>[1]["action_type"];
      target_ids?: Parameters<GraphRunner["runTurn"]>[1]["target_ids"];
      billing_sub_intent?: Parameters<GraphRunner["runTurn"]>[1]["billing_sub_intent"];
      disambiguation_choice?: Parameters<GraphRunner["runTurn"]>[1]["disambiguation_choice"];
      quarter?: string;
      raw_media_uri?: string;
      media_kind?: "ticket_photo" | "site_photo" | "voice_transcript";
      threadTitleIfNew?: string;
      forceNewThread?: boolean;
      createFreshThread?: boolean;
      navigateToChatIfNoWidget?: boolean;
      seedOverride?: SeedOverrides;
    }): Promise<TurnExecutionResult | null> => {
      setUiError(null);
      setIsSubmitting(true);
      try {
        let targetTid =
          params.forceNewThread || params.createFreshThread ? null : activeThreadIdRef.current;
        let sessionJobId: string | null = params.target_ids?.job_id ?? null;
        let sessionQuoteId: string | null = params.target_ids?.quote_id ?? null;

        if (!params.forceNewThread && !params.createFreshThread && targetTid) {
          const thr = await chatRepo.getThread(targetTid);
          if (thr && thr.status !== "interrupted") {
            sessionJobId = sessionJobId ?? thr.active_job_id;
            sessionQuoteId = sessionQuoteId ?? thr.active_quote_id;
          } else {
            targetTid = null;
          }
        }

        if (!targetTid) {
          const created = await graphRunner.createThread({
            title: params.threadTitleIfNew ?? "Nueva conversación",
            active_job_id: sessionJobId,
          });
          targetTid = created.thread_id;
        }

        const res = await graphRunner.runTurn(
          targetTid,
          {
            client_turn_id: `turn_${crypto.randomUUID().slice(0, 10)}`,
            text: params.text,
            action_type: params.action_type ?? "free_text_or_voice",
            target_ids: params.target_ids,
            billing_sub_intent: params.billing_sub_intent,
            disambiguation_choice: params.disambiguation_choice,
            quarter: params.quarter,
            raw_media_uri: params.raw_media_uri,
            media_kind: params.media_kind,
            session_context: {
              active_job_id: sessionJobId,
              active_quote_id: sessionQuoteId,
            },
          },
          params.seedOverride
        );

        await loadThreadsAndActive(targetTid);
        setRefreshTick((t) => t + 1);

        if (params.forceNewThread || (!res.active_widget && params.navigateToChatIfNoWidget)) {
          navigate({ name: "chat" });
        }
        if (res.active_widget) {
          openOverlayFromTurnResult(res);
        }
        return res;
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [chatRepo, graphRunner, loadThreadsAndActive, openOverlayFromTurnResult, navigate]
  );

  const handleOpenDocumentImport = useCallback(
    (draft: DocumentImportReviewDraft, currentHourlyRateCents: number) => {
      setOverlayError(null);
      setProtagonistOverlay({
        kind: "document_import",
        badge: "Importador IA Offline",
        title: "Revisar tarifas y partidas extraídas",
        draft,
        currentHourlyRateCents,
      });
    },
    []
  );

  const handleScanTicketWithUris = useCallback(
    async (
      mediaUris: string[],
      preferredThreadId?: string | null,
      preferredJobId?: string | null,
      captureSource?: TicketCaptureSource
    ) => {
      const cleanUris = mediaUris.filter((u) => Boolean(u));
      if (cleanUris.length === 0) return;
      setUiError(null);
      setIsSubmitting(true);
      try {
        let targetTid: string | null = preferredThreadId ?? activeThreadIdRef.current;
        if (targetTid) {
          const thr = await chatRepo.getThread(targetTid);
          if (!thr || thr.status === "interrupted") {
            targetTid = null;
          }
        }
        if (!targetTid) {
          targetTid = (await graphRunner.createThread({ title: "Ticket escaneado" })).thread_id;
        }

        const res = await graphRunner.runTurn(targetTid, {
          client_turn_id: `turn_${crypto.randomUUID().slice(0, 10)}`,
          text: "",
          action_type: "scan_ticket",
          raw_media_uri: cleanUris[0],
          raw_media_uris: cleanUris,
          capture_source: captureSource ?? "document_scanner",
          media_kind: "ticket_photo",
          session_context: {
            active_job_id: preferredJobId ?? activeThread?.active_job_id ?? null,
            active_quote_id: null,
          },
        });
        await loadThreadsAndActive(targetTid);
        setRefreshTick((t) => t + 1);
        openOverlayFromTurnResult(res);
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSubmitting(false);
      }
    },
    [chatRepo, graphRunner, activeThread, loadThreadsAndActive, openOverlayFromTurnResult]
  );

  const handleScanTicketDocument = useCallback(
    async (
      source: "scan_ticket" | "fiscal_scan_ticket" | "chat",
      preferredJobId?: string | null
    ) => {
      setUiError(null);
      const effectiveJobId = preferredJobId ?? activeThread?.active_job_id ?? null;
      if (documentScannerService) {
        const res = await documentScannerService.scanDocument({
          source,
          threadId: activeThreadIdRef.current,
          activeJobId: effectiveJobId,
          returnRouteHash: routeToHash(route),
          pageLimit: 5,
          galleryImportAllowed: true,
          resultFormats: "JPEG",
          scannerMode: "FULL",
        });
        if (res.status === "cancelled") return;
        if (res.status === "permission_denied") {
          setUiError(
            "Permiso de cámara o galería denegado. Revisa los permisos de Gestor Autónomo en Ajustes."
          );
          return;
        }
        if (res.status === "error") {
          setUiError(res.reason);
          return;
        }
        if (res.usedFallback && Capacitor.isNativePlatform()) {
          showCleanToast({
            message:
              "Escáner documental no disponible ahora; captura realizada con cámara estándar.",
          });
        }
        const captureSource: TicketCaptureSource =
          res.engine === "document_scanner" ? "document_scanner" : "camera";
        await handleScanTicketWithUris(
          res.media_uris,
          activeThreadIdRef.current,
          effectiveJobId,
          captureSource
        );
        return;
      }

      const capture: CameraCaptureResult = await cameraAdapter.captureOrPick(
        source,
        activeThreadIdRef.current,
        effectiveJobId,
        null,
        routeToHash(route)
      );
      if (capture.status === "cancelled") return;
      if (capture.status === "permission_denied") {
        setUiError(
          "Permiso de cámara o galería denegado. Revisa los permisos de Gestor Autónomo en Ajustes."
        );
        return;
      }
      if (capture.status === "error") {
        setUiError(capture.reason);
        return;
      }
      await handleScanTicketWithUris(
        [capture.media_uri],
        activeThreadIdRef.current,
        effectiveJobId,
        "camera"
      );
    },
    [
      documentScannerService,
      cameraAdapter,
      activeThread,
      route,
      showCleanToast,
      handleScanTicketWithUris,
    ]
  );

  const handleCaptureSiteLogPhoto = useCallback(async () => {
    setUiError(null);
    const effectiveJobId = activeThread?.active_job_id ?? null;
    const capture: CameraCaptureResult = await cameraAdapter.captureOrPick(
      "site_log",
      activeThreadIdRef.current,
      effectiveJobId,
      null,
      routeToHash(route)
    );
    if (capture.status === "cancelled") return;
    if (capture.status === "permission_denied") {
      setUiError(
        "Permiso de cámara o galería denegado. Revisa los permisos de Gestor Autónomo en Ajustes."
      );
      return;
    }
    if (capture.status === "error") {
      setUiError(capture.reason);
      return;
    }
    openDirectSiteLogWidget(capture.media_uri, effectiveJobId);
  }, [cameraAdapter, activeThread, route, openDirectSiteLogWidget]);

  const handleLaunchDocumentScan = useCallback(
    async (
      preselectedCategory: DocumentCategory | null = null,
      mode: "new" | "retake" | "append" = "new"
    ) => {
      if (busyDocCapture) return;
      setUiError(null);
      setBusyDocCapture(true);
      try {
        const currentDraft = scannedDraftRef.current;
        const existingTempUris =
          mode === "append" && currentDraft ? currentDraft.tempUris : [];
        const res = await documentStorageService.captureForDocumentArchive({
          preselectedCategory,
          appendTempUris: existingTempUris,
          returnRouteHash: routeToHash(route),
        });
        if (res.status === "cancelled") return;
        if (res.status === "permission_denied") {
          setUiError(
            "Permiso de cámara o galería denegado. Revisa los permisos de Gestor Autónomo en Ajustes."
          );
          return;
        }
        if (res.status === "error") {
          setUiError(res.reason);
          return;
        }
        if (res.usedFallback && Capacitor.isNativePlatform()) {
          showCleanToast({
            message:
              "Escáner documental no disponible ahora; captura realizada con cámara estándar.",
          });
        }

        if (mode === "retake" && currentDraft) {
          await fileBridge.deleteTempMediaBatch(currentDraft.tempUris).catch(() => undefined);
          setScannedDraft({
            tempUris: res.tempUris,
            mimeType: res.mimeType,
            preselectedCategory: preselectedCategory ?? currentDraft.preselectedCategory,
            ...(res.suggestedFileName ? { suggestedFileName: res.suggestedFileName } : {}),
          });
          return;
        }

        if (mode === "append" && currentDraft) {
          const merged = [...currentDraft.tempUris];
          for (const uri of res.tempUris) {
            if (!merged.includes(uri)) merged.push(uri);
          }
          setScannedDraft({
            ...currentDraft,
            tempUris: merged,
            ...(preselectedCategory ? { preselectedCategory } : {}),
          });
          return;
        }

        setScannedDraft({
          tempUris: res.tempUris,
          mimeType: res.mimeType,
          preselectedCategory,
          ...(res.suggestedFileName ? { suggestedFileName: res.suggestedFileName } : {}),
        });
      } finally {
        setBusyDocCapture(false);
      }
    },
    [busyDocCapture, documentStorageService, route, showCleanToast, fileBridge]
  );

  const handleDropArchiveFiles = useCallback(
    async (
      files: File[],
      preselectedCategory: DocumentCategory | null = null
    ): Promise<string | null> => {
      if (busyDocCapture || files.length === 0) return null;
      setUiError(null);
      setBusyDocCapture(true);
      try {
        const res = await documentStorageService.ingestWebDocumentFiles(files);
        if (res.status === "cancelled") {
          return null;
        }
        if (res.status === "error") {
          return res.reason;
        }
        if (res.status === "permission_denied") {
          return "No se pudo acceder a los archivos seleccionados.";
        }
        setCameraChoiceOpen(false);
        setScannedDraft({
          tempUris: res.tempUris,
          mimeType: res.mimeType,
          preselectedCategory,
          ...(res.suggestedFileName ? { suggestedFileName: res.suggestedFileName } : {}),
        });
        return null;
      } finally {
        setBusyDocCapture(false);
      }
    },
    [busyDocCapture, documentStorageService]
  );

  const handleRemoveDraftPage = useCallback(
    async (index: number) => {
      const current = scannedDraftRef.current;
      if (!current || current.tempUris.length <= 1) return;
      const targetUri = current.tempUris[index];
      const nextUris = current.tempUris.filter((_, idx) => idx !== index);
      setScannedDraft({
        ...current,
        tempUris: nextUris,
      });
      if (targetUri) {
        await fileBridge.deleteIfTemp(targetUri).catch(() => undefined);
      }
    },
    [fileBridge]
  );

  const handleDiscardDraft = useCallback(async () => {
    const current = scannedDraftRef.current;
    setScannedDraft(null);
    if (current) {
      await fileBridge.deleteTempMediaBatch(current.tempUris).catch(() => undefined);
    }
  }, [fileBridge]);

  const handleRestoredCameraEvent = useCallback(
    async (ev: RestoredCaptureEvent) => {
      const { mediaUri, context } = ev;
      const allUris = (ev.mediaUris && ev.mediaUris.length > 0 ? ev.mediaUris : [mediaUri]).filter(
        Boolean
      );

      if (context.return_route_hash) {
        navigate(parseHashToRoute(context.return_route_hash), { replace: true });
      }

      if (context.source === "site_log") {
        openDirectSiteLogWidget(allUris[0] ?? mediaUri, context.active_job_id);
        return;
      }

      if (context.source === "acta_photo" && context.acta_id) {
        try {
          const repo = new ActasRepository(executor, memoryCoordinator);
          const loaded = await repo.getById(context.acta_id);
          if (loaded && loaded.data.fotos.length < 4) {
            const committed = await fileBridge.commitMedia(allUris[0] ?? mediaUri, "actas");
            if (committed) {
              const nextFotos = [
                ...loaded.data.fotos,
                {
                  id: `foto_${crypto.randomUUID().slice(0, 8)}`,
                  uri: committed,
                  pie_foto: `Foto ${loaded.data.fotos.length + 1}`,
                  timestamp: new Date().toISOString(),
                },
              ];
              await repo.saveDraft(context.acta_id, {
                data: { ...loaded.data, fotos: nextFotos },
              });
              setRefreshTick((t) => t + 1);
            }
          } else {
            await fileBridge.deleteTempMediaBatch(allUris).catch(() => undefined);
          }
          navigate({ name: "acta_detail", actaId: context.acta_id });
        } catch (err) {
          setUiError(err instanceof Error ? err.message : String(err));
        }
        return;
      }

      if (context.source === "pricing_import") {
        try {
          const files: File[] = [];
          for (let idx = 0; idx < allUris.length; idx += 1) {
            const uri = allUris[idx];
            if (!uri) continue;
            const isPdf = uri.toLowerCase().endsWith(".pdf");
            const file = await fileBridge.readAsFile(
              uri,
              isPdf ? `documento_pag_${idx + 1}.pdf` : `documento_pag_${idx + 1}.jpg`,
              isPdf ? "application/pdf" : "image/jpeg"
            );
            files.push(file);
          }
          if (files.length > 0) {
            const [appSettings, catalogRes] = await Promise.all([
              settingsRepo.getAppSettings(),
              new CatalogRepository(executor).listPaginated({
                includeInactive: true,
                limit: 100,
                offset: 0,
              }),
            ]);
            const draft = await analyzeDocumentsForCatalog({
              files,
              ocrPort,
              currentHourlyRateCents: appSettings.hourly_rate_cents,
              existingCatalog: catalogRes.items,
            });
            navigate({ name: "pricing" });
            handleOpenDocumentImport(draft, appSettings.hourly_rate_cents);
          }
        } catch (err) {
          setUiError(err instanceof Error ? err.message : String(err));
        } finally {
          await fileBridge.deleteTempMediaBatch(allUris).catch(() => undefined);
        }
        return;
      }

      if (context.source === "onboarding_import") {
        setRestoredOnboardingImportUris(allUris);
        return;
      }

      if (context.source === "quote_attachment") {
        await fileBridge.deleteTempMediaBatch(allUris).catch(() => undefined);
        showCleanToast({
          message:
            "El proceso se reinició durante el escaneo y el borrador efímero del presupuesto no estaba guardado. Vuelve a escanear el anexo desde el presupuesto.",
        });
        return;
      }

      if (context.source === "document_archive") {
        const merged: string[] = [];
        for (const uri of [...(context.append_temp_uris ?? []), ...allUris]) {
          if (uri && !merged.includes(uri)) merged.push(uri);
        }
        if (merged.length > 0) {
          const hasPdf = merged.some((u) => u.toLowerCase().endsWith(".pdf"));
          setScannedDraft({
            tempUris: merged,
            mimeType: hasPdf ? "application/pdf" : "image/jpeg",
            preselectedCategory: context.preselected_category ?? null,
          });
        }
        return;
      }

      if (
        context.source === "scan_ticket" ||
        context.source === "fiscal_scan_ticket" ||
        context.source === "chat" ||
        context.source === "global_camera"
      ) {
        const captureSource: TicketCaptureSource =
          ev.engine === "document_scanner" ? "document_scanner" : "camera";
        await handleScanTicketWithUris(
          allUris,
          context.thread_id,
          context.active_job_id,
          captureSource
        );
      }
    },
    [
      navigate,
      openDirectSiteLogWidget,
      executor,
      memoryCoordinator,
      fileBridge,
      settingsRepo,
      ocrPort,
      handleOpenDocumentImport,
      showCleanToast,
      handleScanTicketWithUris,
    ]
  );

  // Consome restauraciones tempranas de Process Death y suscribe futuras
  useEffect(() => {
    const queued = runtime.consumePendingCameraRestores?.() ?? [];
    for (const ev of queued) {
      void handleRestoredCameraEvent(ev);
    }
    if (!runtime.onCameraRestoredSubscribe) return;
    return runtime.onCameraRestoredSubscribe(async (ev) => {
      await handleRestoredCameraEvent(ev);
    });
  }, [runtime, handleRestoredCameraEvent]);

  const handleGlobalCameraTrigger = useCallback(() => {
    setUiError(null);
    setCameraChoiceOpen(true);
  }, []);

  const handleSendText = async (text: string) => {
    await runTurnAndOpenOverlay({
      text,
      action_type: "free_text_or_voice",
      navigateToChatIfNoWidget: false,
    });
  };

  const handleGlobalVoiceSubmit = async (text: string) => {
    setVoiceOverlayOpen(false);
    const cleanTitle = text.trim().slice(0, 48) || "Nota de voz";
    const canContinueCurrentChat =
      route.name === "chat" &&
      Boolean(activeThreadIdRef.current) &&
      activeThread?.status !== "interrupted";
    await runTurnAndOpenOverlay({
      text,
      action_type: "free_text_or_voice",
      media_kind: "voice_transcript",
      forceNewThread: !canContinueCurrentChat,
      threadTitleIfNew: cleanTitle,
      navigateToChatIfNoWidget: true,
    });
  };

  const handleStartEmptyQuote = async () => {
    await runTurnAndOpenOverlay({
      text: "",
      action_type: "start_empty_quote",
      threadTitleIfNew: "Nuevo presupuesto",
    });
  };

  const handleStartJobQuote = async (jobId: string) => {
    await runTurnAndOpenOverlay({
      text: "",
      action_type: "start_job_quote",
      target_ids: { job_id: jobId },
      threadTitleIfNew: "Presupuesto de obra",
    });
  };

  const handleQuickManualTicket = async () => {
    await runTurnAndOpenOverlay({
      text: "",
      action_type: "manual_ticket_entry",
      threadTitleIfNew: "Alta manual de ticket",
    });
  };

  const handleCreateActaFromContext = useCallback(
    async (params?: {
      jobId?: string | null;
      quoteId?: string | null;
      clientId?: string | null;
      especialidad?: EspecialidadActa;
    }) => {
      setUiError(null);
      try {
        const created = await new ActasRepository(executor).createDraftFromContext({
          ...params,
          activeAccountEmail: activeAccount?.email ?? null,
        });
        setRefreshTick((t) => t + 1);
        navigate({ name: "acta_detail", actaId: created.row.id, initialMode: "free" });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, activeAccount, navigate]
  );

  const handleDuplicateQuote = useCallback(
    async (quoteId: string) => {
      try {
        const draftData = await new QuotesRepository(executor).getDuplicateDraftData(quoteId);
        setDocPreviewRequest(null);
        await runTurnAndOpenOverlay({
          text: "",
          action_type: "start_empty_quote",
          threadTitleIfNew: "Presupuesto duplicado",
          createFreshThread: true,
          seedOverride: {
            quoteFixtureOverride: {
              summary_es:
                "Borrador duplicado listo para revisar y generar un nuevo presupuesto independiente.",
              proposed_payload: draftData,
            },
          },
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, runTurnAndOpenOverlay]
  );

  const handleRectifyInvoice = useCallback(
    async (invoiceId: string) => {
      try {
        const invRepo = new InvoicesRepository(executor);
        const quotesRepo = new QuotesRepository(executor);
        const jobsRepo = new JobsRepository(executor);
        const clientsRepo = new ClientsRepository(executor);

        const inv = await invRepo.getById(invoiceId);
        if (!inv) {
          throw new Error("Factura no encontrada para rectificar.");
        }

        const [quote, job, client, quoteItems, appSettings] = await Promise.all([
          quotesRepo.getById(inv.quote_id),
          jobsRepo.getById(inv.job_id),
          clientsRepo.getById(inv.client_id),
          quotesRepo.getItems(inv.quote_id),
          settingsRepo.getAppSettings(),
        ]);

        const billingMode = quote?.modalidad_cobro ?? job?.modalidad_cobro ?? "solo_partidas";
        const laborSubMode =
          quote?.solo_mano_obra_submodo ?? job?.solo_mano_obra_submodo ?? "por_horas";
        const horasEstimadas =
          quote?.horas_estimadas_thousandths ?? job?.horas_estimadas_thousandths ?? 0;
        const tarifaHora =
          quote?.tarifa_hora_cents ?? job?.tarifa_hora_cents ?? appSettings.hourly_rate_cents;
        const manoObraFija = quote?.mano_obra_fija_cents ?? job?.mano_obra_fija_cents ?? 0;

        const sanitizedLines =
          quoteItems.length > 0
            ? quoteItems.map((item) => ({
                catalog_item_id: item.catalog_item_id,
                material_id: null,
                item_type: item.item_type === "material" ? ("material" as const) : ("service" as const),
                show_units: Number(item.show_units ?? 1) !== 0,
                description: sanitizeQuoteItemDescription(item.description, {
                  knownPricesCents: [item.unit_price_cents, item.line_subtotal_cents],
                }),
                category: item.category,
                unit: item.unit,
                quantity_thousandths: item.quantity_thousandths,
                unit_price_cents: item.unit_price_cents,
                original_unit_price_cents: item.unit_price_cents,
                save_to_catalog: false,
              }))
            : [
                {
                  catalog_item_id: null,
                  material_id: null,
                  item_type: "service" as const,
                  show_units: true,
                  description: sanitizeQuoteItemDescription(
                    job?.title
                      ? `Rectificación trabajos: ${job.title}`
                      : `Rectificación de factura ${inv.invoice_number}`
                  ),
                  category: "General" as const,
                  unit: "ud",
                  quantity_thousandths: 1000,
                  unit_price_cents: Math.max(0, inv.base_cents),
                  original_unit_price_cents: Math.max(0, inv.base_cents),
                  save_to_catalog: false,
                },
              ];

        const rectifyPrefix = `Rectificación de factura ${inv.invoice_number}`;
        const existingNotes = quote?.notes?.trim() ?? "";
        const combinedNotes = (
          existingNotes ? `${rectifyPrefix}\n\n${existingNotes}` : rectifyPrefix
        ).slice(0, TEXT_LIMITS.NOTES);

        const jobTitle = job?.title?.trim() || `Rectificación ${inv.invoice_number}`;
        const generalDesc =
          quote?.general_description?.trim() ||
          (job?.address?.trim() ? `Dirección: ${job.address.trim()}` : "");

        setDocPreviewRequest(null);
        await runTurnAndOpenOverlay({
          text: "",
          action_type: "start_empty_quote",
          threadTitleIfNew: `Rectificación ${inv.invoice_number}`,
          createFreshThread: true,
          seedOverride: {
            quoteFixtureOverride: {
              summary_es: `Borrador de rectificación para factura ${inv.invoice_number} listo.`,
              proposed_payload: {
                quote_id: null,
                client_id: client ? client.id : null,
                ...(!client && inv.client_name_snapshot.trim()
                  ? {
                      new_client: {
                        name: inv.client_name_snapshot.trim(),
                        ...(inv.client_nif_snapshot ? { nif: inv.client_nif_snapshot } : {}),
                        ...(inv.client_address_snapshot
                          ? { fiscal_address: inv.client_address_snapshot }
                          : {}),
                        ...(inv.client_phone_snapshot ? { phone: inv.client_phone_snapshot } : {}),
                      },
                    }
                  : {}),
                job_id: null,
                job_title: jobTitle,
                general_description: generalDesc,
                estimated_duration_value: quote?.estimated_duration_value ?? null,
                estimated_duration_unit: quote?.estimated_duration_unit ?? "dias_laborables",
                vat_rate: inv.vat_rate,
                validity_days: quote?.validity_days ?? appSettings.default_quote_validity_days,
                payment_methods: quote
                  ? parseQuotePaymentMethodsJson(quote.payment_methods_json)
                  : appSettings.default_payment_methods,
                payment_schedule: quote
                  ? parseQuotePaymentScheduleJson(quote.payment_schedule_json)
                  : appSettings.default_payment_schedule,
                payment_terms_text: quote?.payment_terms_text ?? "",
                iban_override: quote?.iban_override ?? appSettings.emitter_iban,
                bank_name: quote?.bank_name ?? appSettings.emitter_bank_name,
                show_iban:
                  quote?.show_iban !== undefined
                    ? quote.show_iban !== 0
                    : appSettings.emitter_iban.trim().length > 0,
                notes: combinedNotes,
                attachments: quote ? parseQuoteAttachmentsJson(quote.attachments_json) : [],
                modalidad_cobro: billingMode,
                solo_mano_obra_submodo: laborSubMode,
                horas_estimadas_thousandths: horasEstimadas,
                tarifa_hora_cents: tarifaHora,
                mano_obra_fija_cents: manoObraFija,
                lines: sanitizedLines,
              },
            },
          },
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, settingsRepo, runTurnAndOpenOverlay]
  );

  const handleDuplicateActa = useCallback(
    async (actaId: string) => {
      try {
        const duplicated = await new ActasRepository(executor, memoryCoordinator).duplicateAsDraft(
          actaId
        );
        setDocPreviewRequest(null);
        setRefreshTick((t) => t + 1);
        navigate({ name: "acta_detail", actaId: duplicated.id, initialMode: "free" });
        showCleanToast({
          message: `Acta ${duplicated.codigo_acta} duplicada como borrador.`,
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, memoryCoordinator, navigate, showCleanToast]
  );

  const openQuotePreview = useCallback(
    async (quoteId: string) => {
      try {
        const quotesRepo = new QuotesRepository(executor);
        const quote = await quotesRepo.getById(quoteId);
        const job = quote ? await new JobsRepository(executor).getById(quote.job_id) : null;
        const title = quote ? `Presupuesto ${quote.quote_code}` : "Presupuesto";
        setDocPreviewRequest({
          docKind: "quote",
          title,
          subtitle: quote?.client_name_snapshot || job?.title || undefined,
          isDraft: quote ? quote.status === "borrador" : false,
          loadBytes: () =>
            documentOpener.resolvePdfBytes(quote?.pdf_uri ?? null, "quote", quoteId, pdfPort),
          onDownloadOrShare: (bytes, fileName) =>
            documentOpener.shareRawPdfBytes(bytes, fileName, title),
          secondaryAction: {
            label: "Duplicar",
            icon: "duplicate",
            testId: "doc-preview-duplicate-btn",
            onClick: () => handleDuplicateQuote(quoteId),
          },
          openDetailAction: {
            label: "Ver ficha",
            testId: "doc-preview-detail-btn",
            onClick: () => {
              setDocPreviewRequest(null);
              navigate({ name: "quote_detail", quoteId });
            },
          },
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, documentOpener, pdfPort, handleDuplicateQuote, navigate]
  );

  const openInvoicePreview = useCallback(
    async (invoiceId: string) => {
      try {
        const inv = await new InvoicesRepository(executor).getById(invoiceId);
        const title = inv ? `Factura ${inv.invoice_number}` : "Factura";
        setDocPreviewRequest({
          docKind: "invoice",
          title,
          subtitle: inv?.client_name_snapshot || undefined,
          isDraft: false,
          loadBytes: () =>
            documentOpener.resolvePdfBytes(inv?.pdf_uri ?? null, "invoice", invoiceId, pdfPort),
          onDownloadOrShare: (bytes, fileName) =>
            documentOpener.shareRawPdfBytes(bytes, fileName, title),
          secondaryAction: {
            label: "Rectificar",
            icon: "rectify",
            testId: "doc-preview-rectify-btn",
            onClick: () => handleRectifyInvoice(invoiceId),
          },
          openDetailAction: {
            label: "Gestionar / Cobro",
            testId: "doc-preview-detail-btn",
            onClick: () => {
              setDocPreviewRequest(null);
              navigate({ name: "invoice_detail", invoiceId });
            },
          },
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, documentOpener, pdfPort, handleRectifyInvoice, navigate]
  );

  const openActaPreview = useCallback(
    async (actaId: string) => {
      try {
        const loaded = await new ActasRepository(executor, memoryCoordinator).getById(actaId);
        const title = loaded ? `Acta ${loaded.row.codigo_acta}` : "Acta de Puesta en Marcha";
        setDocPreviewRequest({
          docKind: "acta",
          title,
          subtitle:
            loaded?.data.cliente.nombre_razon_social || loaded?.row.especialidad || undefined,
          isDraft: loaded ? loaded.row.estado === "borrador" : false,
          loadBytes: () =>
            documentOpener.resolvePdfBytes(loaded?.row.pdf_uri ?? null, "acta", actaId, pdfPort),
          onDownloadOrShare: (bytes, fileName) =>
            documentOpener.shareRawPdfBytes(bytes, fileName, title),
          secondaryAction: {
            label: "Duplicar",
            icon: "duplicate",
            testId: "doc-preview-duplicate-btn",
            onClick: () => handleDuplicateActa(actaId),
          },
          openDetailAction: {
            label: "Ver / Editar ficha",
            testId: "doc-preview-detail-btn",
            onClick: () => {
              setDocPreviewRequest(null);
              navigate({ name: "acta_detail", actaId });
            },
          },
        });
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      }
    },
    [executor, memoryCoordinator, documentOpener, pdfPort, handleDuplicateActa, navigate]
  );

  const handleResumeDecision = async (
    decision: HumanDecision
  ): Promise<TurnExecutionResult | null> => {
    const submittedThreadId = activeThreadIdRef.current;
    if (!submittedThreadId) return null;
    setOverlayError(null);
    setUiError(null);
    setIsSubmitting(true);

    try {
      const res = await graphRunner.resumeGate(submittedThreadId, decision);

      if (activeThreadIdRef.current === submittedThreadId) {
        await loadThreadsAndActive(submittedThreadId);
      } else {
        setThreads(await chatRepo.listThreads());
      }
      setRefreshTick((t) => t + 1);

      if (res.error_code !== null) {
        const msg =
          res.assistant_message?.content ||
          `No se pudo completar la operación (${res.error_code}).`;
        setOverlayError(msg);
        return res;
      }

      if (decision.action === "reject") {
        setProtagonistOverlay(null);
        setOverlayError(null);
        showCleanToast({ message: "Borrador descartado sin guardar cambios." });
        return res;
      }

      // Gate 4 Share difiere el autocierre hasta terminar Share nativo/Web
      if (decision.gate_id === "gate_4_share") {
        return res;
      }

      // Aceptar / Editar en Gate 1, Gate 2, Gate 3 -> autocierre + confirmación limpia
      setProtagonistOverlay(null);
      setOverlayError(null);

      if (decision.gate_id === "gate_1_quote") {
        const lp =
          res.active_widget?.ui_widget_type === "JobLifecycleActionWidget"
            ? res.active_widget.widget_payload
            : null;
        showCleanToast({
          message: "Presupuesto guardado y PDF generado.",
          ...(lp?.quote_id
            ? {
                pdfAction: {
                  pdfUri: lp.pdf_uri,
                  docKind: "quote",
                  docId: lp.quote_id,
                },
              }
            : {}),
        });
      } else if (decision.gate_id === "gate_2_ticket") {
        showCleanToast({ message: "Ticket de gasto archivado en tu Hucha Fiscal." });
      } else if (decision.gate_id === "gate_3_invoice") {
        const lp =
          res.active_widget?.ui_widget_type === "JobLifecycleActionWidget"
            ? res.active_widget.widget_payload
            : null;
        showCleanToast({
          message: "Factura correlativa emitida y PDF generado.",
          ...(lp?.invoice_id
            ? {
                pdfAction: {
                  pdfUri: lp.pdf_uri,
                  docKind: "invoice",
                  docId: lp.invoice_id,
                },
              }
            : {}),
        });
      }

      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOverlayError(msg);
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickAction = async (action: QuickAction) => {
    setOverlayError(null);
    const { threadId, activeJobId, activeQuoteId } = await ensureWritableThread(
      action.payload?.target_ids?.job_id ?? null
    );
    setIsSubmitting(true);
    try {
      const res = await graphRunner.runTurn(threadId, {
        client_turn_id: `turn_${crypto.randomUUID().slice(0, 10)}`,
        text: action.payload?.text ?? "",
        action_type: action.action_type,
        target_ids: action.payload?.target_ids,
        billing_sub_intent: action.payload?.billing_sub_intent,
        disambiguation_choice: action.payload?.disambiguation_choice,
        quarter: action.payload?.quarter,
        session_context: {
          active_job_id: activeJobId,
          active_quote_id: activeQuoteId,
        },
      });
      await loadThreadsAndActive(threadId);
      setRefreshTick((t) => t + 1);
      if (res.active_widget) {
        openOverlayFromTurnResult(res);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (protagonistOverlay) setOverlayError(msg);
      else setUiError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseOrRejectOverlay = useCallback(async () => {
    if (!protagonistOverlay || isSubmitting) return;
    if (protagonistOverlay.kind === "document_import") {
      setProtagonistOverlay(null);
      setOverlayError(null);
      showCleanToast({ message: "Importación cancelada sin modificar el tarifario." });
      return;
    }

    if (
      !overlayError &&
      protagonistOverlay.isActiveGate &&
      protagonistOverlay.activePendingGate
    ) {
      await handleResumeDecision({
        gate_id: protagonistOverlay.activePendingGate,
        action: "reject",
        rejection_reason: "Cerrado por el usuario",
        client_validated_at_ms: Date.now(),
      });
      return;
    }

    if (protagonistOverlay.widget.ui_widget_type === "SiteLogStampWidget") {
      const tempUri = protagonistOverlay.widget.widget_payload.raw_media_uri;
      if (tempUri) {
        await fileBridge.deleteIfTemp(tempUri).catch(() => undefined);
      }
    }

    setProtagonistOverlay(null);
    setOverlayError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [protagonistOverlay, isSubmitting, overlayError, fileBridge, showCleanToast]);

  // Registra prioridad de botón físico Atrás (Android Capacitor) para capas globales
  useEffect(() => {
    if (!voiceOverlayOpen) return;
    return registerBackHandler(BACK_PRIORITY.VOICE_OVERLAY, () => {
      void voiceAdapter.stop?.();
      setVoiceOverlayOpen(false);
      return true;
    });
  }, [voiceOverlayOpen, registerBackHandler, voiceAdapter]);

  useEffect(() => {
    if (!cameraChoiceOpen) return;
    return registerBackHandler(BACK_PRIORITY.CAMERA_SHEET, () => {
      setCameraChoiceOpen(false);
      return true;
    });
  }, [cameraChoiceOpen, registerBackHandler]);

  useEffect(() => {
    if (!protagonistOverlay) return;
    return registerBackHandler(BACK_PRIORITY.WIDGET_OVERLAY, () => {
      void handleCloseOrRejectOverlay();
      return true;
    });
  }, [protagonistOverlay, registerBackHandler, handleCloseOrRejectOverlay]);

  useEffect(() => {
    if (!drawerOpen) return;
    return registerBackHandler(BACK_PRIORITY.NAV_DRAWER, () => {
      setDrawerOpen(false);
      return true;
    });
  }, [drawerOpen, registerBackHandler]);

  const widgetRuntime: WidgetRuntimeContext = {
    executor,
    fileBridge,
    pdfPort,
    documentOpener,
    cameraAdapter,
    documentScannerService,
    siteLogService,
    voiceAdapter,
    inferenceAdapter,
    registerBackHandler,
    onCapturePhoto: async (source, activeJobId) =>
      cameraAdapter.captureOrPick(
        source,
        activeThreadIdRef.current,
        activeJobId,
        null,
        routeToHash(route)
      ),
    onOpenDocumentPreview: (req) => setDocPreviewRequest(req),
    onDataMutated: async () => {
      setRefreshTick((t) => t + 1);
      if (activeThreadIdRef.current) {
        await loadThreadsAndActive(activeThreadIdRef.current);
      }
    },
    onNavigateRoute: (targetRoute: AppRoute) => {
      navigate(targetRoute);
    },
    onSiteLogSaved: async (_log, jobCode) => {
      setProtagonistOverlay(null);
      setOverlayError(null);
      setRefreshTick((t) => t + 1);
      showCleanToast({ message: `Entrada sellada y guardada en diario de ${jobCode}.` });
    },
    onClientSaved: (client, isNew) => {
      setProtagonistOverlay(null);
      setOverlayError(null);
      setRefreshTick((t) => t + 1);
      showCleanToast({
        message: isNew
          ? `Cliente «${client.name}» creado correctamente.`
          : `Ficha de «${client.name}» actualizada.`,
      });
    },
    onScheduleSaved: ({ message }) => {
      setProtagonistOverlay(null);
      setOverlayError(null);
      setRefreshTick((t) => t + 1);
      showCleanToast({ message });
    },
    onGate4ShareFinished: ({ shareFeedback }) => {
      setProtagonistOverlay(null);
      setOverlayError(null);
      setRefreshTick((t) => t + 1);
      showCleanToast({
        message: shareFeedback || "Documento preparado para compartir.",
      });
    },
    onDismissOverlay: () => {
      setProtagonistOverlay(null);
      setOverlayError(null);
    },
  };

  const activeDisplayTitle = activeThread?.title
    ? activeThread.title.replace(/\s*\((?:Pausa HITL|Validar Gate \d+)\)/gi, "").trim()
    : "Nueva conversación";

  const headerTitle =
    route.name === "chat" && activeThread ? activeDisplayTitle : getRouteTitle(route);

  const handleConfirmDeleteThread = useCallback(async () => {
    if (!threadPendingDelete) return;
    const { thread: target, source } = threadPendingDelete;
    setDeletingThread(true);
    setDeleteThreadError(null);
    try {
      await chatRepo.deleteThread(target.thread_id);
      if (activeThreadIdRef.current === target.thread_id) {
        if (
          protagonistOverlay &&
          protagonistOverlay.kind === "a2ui" &&
          protagonistOverlay.source === "thread"
        ) {
          setProtagonistOverlay(null);
          setOverlayError(null);
        }
        await loadThreadsAndActive(null);
        if (source === "header") {
          navigate({ name: "home" });
        }
      } else {
        const [allThreads, drafts] = await Promise.all([
          chatRepo.listThreads(),
          settingsRepo.listActiveRecoveredDrafts(),
        ]);
        setThreads(allThreads);
        setRecoveredDrafts(drafts);
      }
      setRefreshTick((t) => t + 1);
      setThreadPendingDelete(null);
      showCleanToast({ message: "Conversación eliminada." });
    } catch (err) {
      setDeleteThreadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingThread(false);
    }
  }, [
    threadPendingDelete,
    chatRepo,
    settingsRepo,
    protagonistOverlay,
    loadThreadsAndActive,
    navigate,
    showCleanToast,
  ]);

  const handleSelectThread = useCallback(
    async (tid: string) => {
      selectAndSetActiveThreadId(tid);
      try {
        await graphRunner.switchThread(tid);
        const st = await loadThreadsAndActive(tid);
        navigate({ name: "chat" });
        if (st && st.checkpointStatus === "interrupted" && st.activeInterrupt) {
          const matchingMsg = [...st.messages]
            .reverse()
            .find(
              (m) => m.widget_json?.ui_widget_type === st.activeInterrupt?.ui_widget_type
            );
          openWidgetInOverlay({
            widget:
              matchingMsg?.widget_json ?? buildEnvelopeFromInterrupt(st.activeInterrupt),
            isActiveGate: true,
            activePendingGate: st.activeInterrupt.gate_id,
            source: "thread",
          });
        }
      } catch (err) {
        setUiError(err instanceof Error ? err.message : String(err));
      } finally {
        setDrawerOpen(false);
      }
    },
    [selectAndSetActiveThreadId, graphRunner, loadThreadsAndActive, navigate, openWidgetInOverlay]
  );

  const handleCreateThread = useCallback(async () => {
    const thr = await graphRunner.createThread({ title: "Nueva conversación" });
    await loadThreadsAndActive(thr.thread_id);
    navigate({ name: "chat" });
    setDrawerOpen(false);
  }, [graphRunner, loadThreadsAndActive, navigate]);

  const visibleUpdateBanner =
    availableUpdate && !updateDismissed ? (
      <UpdateBanner
        update={availableUpdate}
        updaterService={apkUpdaterService}
        onDismiss={availableUpdate.mandatory ? undefined : () => setUpdateDismissed(true)}
      />
    ) : null;

  const renderContent = () => {
    if (authLoading) {
      return (
        <div className="flex h-dvh items-center justify-center bg-surface text-xs font-semibold text-on-surface-variant">
          Cargando cuenta local...
        </div>
      );
    }

    if (!activeAccount) {
      return (
        <div className="min-h-dvh bg-surface">
          {visibleUpdateBanner && <div className="px-4 pt-3">{visibleUpdateBanner}</div>}
          <AuthScreen
            executor={executor}
            hasExistingAccounts={hasExistingAccounts}
            onAuthenticated={async (account) => {
              setActiveAccount(account);
              setHasExistingAccounts(true);
              selectAndSetActiveThreadId(null);
              await loadThreadsAndActive(null);
              setRefreshTick((t) => t + 1);
              navigate({ name: "home" }, { replace: true });
            }}
          />
        </div>
      );
    }

    const logoutConfirmDialog = (
      <ConfirmDeleteDialog
        open={confirmLogoutOpen}
        dialogTestId="confirm-logout-dialog"
        confirmTestId="confirm-logout-btn"
        cancelTestId="cancel-logout-btn"
        title="¿Cerrar sesión y borrar los datos locales?"
        description="Por seguridad, al cerrar sesión se borrarán todos los datos guardados en este dispositivo (clientes, obras, presupuestos, facturas, tickets, actas, PDFs, documentos y notas de voz) para que no queden visibles para otra cuenta."
        warningNote="Esta aplicación guarda tu contabilidad en local. Si quieres conservarla antes de salir, pulsa Cancelar y exporta primero una copia de seguridad en Ajustes."
        confirmLabel="Sí, cerrar sesión y borrar"
        busy={loggingOut}
        errorMsg={logoutError}
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!loggingOut) {
            setConfirmLogoutOpen(false);
            setLogoutError(null);
          }
        }}
        onConfirm={handleConfirmLogout}
      />
    );

    if (isSubscriptionEnforcementActive({ hasFirebaseUid: Boolean(activeAccount.firebase_uid?.trim()) })) {
      if (subscriptionLoading || !subscriptionStatus) {
        return (
          <div className="flex h-dvh items-center justify-center bg-surface text-xs font-semibold text-on-surface-variant">
            Verificando suscripción...
          </div>
        );
      }
      if (!subscriptionStatus.isActive) {
        return (
          <>
            <PaywallScreen
              account={activeAccount}
              subscriptionService={subscriptionService}
              onSubscribed={(nextStatus) => {
                setSubscriptionStatus(nextStatus);
              }}
              onLogout={requestLogout}
              onDeleteAccount={handleDeleteAccount}
              registerBackHandler={registerBackHandler}
            />
            {logoutConfirmDialog}
          </>
        );
      }
    }

    if (!activeAccount.onboarding_completed) {
      return (
        <div className="min-h-dvh bg-surface">
          {visibleUpdateBanner && <div className="px-4 pt-3">{visibleUpdateBanner}</div>}
          <OnboardingWizard
            account={activeAccount}
            executor={executor}
            ocrPort={ocrPort}
            documentScannerService={documentScannerService}
            fileBridge={fileBridge}
            restoredScanUris={restoredOnboardingImportUris}
            onConsumeRestoredScanUris={() => setRestoredOnboardingImportUris([])}
            onFinished={async () => {
              const fresh = await authRepo.getActiveAccount();
              setActiveAccount(fresh);
              setRefreshTick((t) => t + 1);
              navigate({ name: "home" }, { replace: true });
            }}
          />
        </div>
      );
    }

    return (
      <>
        <MobileShell
        currentRoute={route}
        headerTitle={headerTitle}
        isSubmitting={isSubmitting}
        canGoBack={canGoBack}
        desktopSidebar={
          <AppDesktopSidebar
            currentRoute={route}
            threads={threads}
            activeThreadId={activeThreadId}
            activeAccount={activeAccount}
            onNavigate={(next) => navigate(next)}
            onLogout={requestLogout}
            onSelectThread={handleSelectThread}
            onCreateThread={handleCreateThread}
            onRequestDeleteThread={(thr) => {
              setDeleteThreadError(null);
              setThreadPendingDelete({ thread: thr, source: "drawer" });
            }}
          />
        }
        onOpenDrawer={() => setDrawerOpen(true)}
        onNavigateHome={() => navigate({ name: "home" })}
        onOpenVoice={() => setVoiceOverlayOpen(true)}
        onTriggerCamera={handleGlobalCameraTrigger}
        onNavigateBack={() => void goBack()}
        banners={
          <>
            {visibleUpdateBanner && <div className="bg-surface px-4 pt-2">{visibleUpdateBanner}</div>}
            {!Capacitor.isNativePlatform() && (
              <div className="bg-surface px-4 pt-2 empty:hidden">
                <PwaInstallBanner state={pwaInstall} />
              </div>
            )}
            {!Capacitor.isNativePlatform() && (
              <div className="bg-surface px-4 pt-2 empty:hidden">
                <OfflineVoiceNotesBanner onSendTranscript={handleGlobalVoiceSubmit} />
              </div>
            )}
            <GuardBanners
              storageError={storageError}
              storageMode={runtime.storageMode}
              isWeb={!Capacitor.isNativePlatform()}
              onOpenBackupSettings={() => navigate({ name: "settings", section: "general" })}
              recoveredDrafts={recoveredDrafts}
              onReopenDraft={async (draftId) => {
                const res = await graphRunner.reopenRecoveredDraft(draftId);
                await loadThreadsAndActive(res.thread_id);
                navigate({ name: "chat" });
                openOverlayFromTurnResult(res);
              }}
              onDismissDraft={async (draftId) => {
                await settingsRepo.dismissRecoveredDraft(draftId);
                setRecoveredDrafts(await settingsRepo.listActiveRecoveredDrafts());
              }}
            />
            {uiError && (
              <div className="bg-surface px-4 pt-2">
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-2xl border border-coral-alert/30 bg-error-container px-3.5 py-2.5 text-xs text-on-error-container"
                >
                  <span>{uiError}</span>
                  <button
                    type="button"
                    onClick={() => setUiError(null)}
                    className="font-bold text-on-error-container"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
            {toast && (
              <div className="bg-surface px-4 pt-2">
                <div
                  data-testid="app-confirmation-toast"
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-outline-variant bg-success-container px-3.5 py-2.5 text-xs font-semibold text-on-success-container"
                >
                  <span className="min-w-0 flex-1">{toast.message}</span>
                  {toast.pdfAction && (
                    <button
                      type="button"
                      data-testid="toast-open-pdf-btn"
                      onClick={() => {
                        const action = toast.pdfAction!;
                        if (action.docKind === "quote") {
                          void openQuotePreview(action.docId);
                        } else if (action.docKind === "invoice") {
                          void openInvoicePreview(action.docId);
                        } else {
                          void openActaPreview(action.docId);
                        }
                      }}
                      className="shrink-0 rounded-xl bg-emerald-free px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Abrir PDF
                    </button>
                  )}
                  {toast.documentAction && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="toast-view-document-btn"
                        onClick={() => {
                          const docId = toast.documentAction!.doc.id;
                          setToast(null);
                          setViewingDocumentId(docId);
                        }}
                        className="rounded-xl bg-[#059669] px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Ver documento
                      </button>
                      <button
                        type="button"
                        data-testid="toast-share-document-btn"
                        disabled={toastSharing}
                        onClick={async () => {
                          const doc = toast.documentAction!.doc;
                          setToastSharing(true);
                          try {
                            await documentStorageService.shareDocument(doc);
                            setToast(null);
                          } catch (err) {
                            setUiError(
                              err instanceof Error
                                ? err.message
                                : "No se pudo compartir el documento."
                            );
                          } finally {
                            setToastSharing(false);
                          }
                        }}
                        className="rounded-xl bg-[#EA580C] px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                      >
                        {toastSharing ? "Abriendo..." : "Compartir"}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setToast(null)}
                    className="shrink-0 font-bold text-on-success-container"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </>
        }
        bottomComposer={
          route.name === "chat" ? (
            <BottomQuickBar
              isInterrupted={checkpointStatus === "interrupted"}
              pendingGate={activeInterrupt?.gate_id ?? null}
              isSubmitting={isSubmitting}
              onSendText={handleSendText}
              onOpenActiveInterrupt={
                checkpointStatus === "interrupted" && activeInterrupt
                  ? () => {
                      const matchingMsg = [...messages]
                        .reverse()
                        .find(
                          (m) =>
                            m.widget_json?.ui_widget_type === activeInterrupt.ui_widget_type
                        );
                      openWidgetInOverlay({
                        widget:
                          matchingMsg?.widget_json ?? buildEnvelopeFromInterrupt(activeInterrupt),
                        isActiveGate: true,
                        activePendingGate: activeInterrupt.gate_id,
                        source: "thread",
                      });
                    }
                  : undefined
              }
            />
          ) : undefined
        }
      >
        {route.name === "home" && (
          <HomeHubView
            executor={executor}
            refreshTick={refreshTick}
            todayIso={todayIso}
            onNavigate={(next) => navigate(next)}
            onTaxStateChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "chat" && (
          <ChatTimelineView
            threadTitle={activeDisplayTitle}
            messages={messages}
            checkpointStatus={checkpointStatus}
            activeInterrupt={activeInterrupt}
            isSubmitting={isSubmitting}
            canDeleteThread={Boolean(activeThread)}
            reportedMessageIds={reportedMessageIds}
            onRequestDeleteThread={
              activeThread
                ? () => {
                    setDeleteThreadError(null);
                    setThreadPendingDelete({ thread: activeThread, source: "header" });
                  }
                : undefined
            }
            onReportMessage={handleReportAiMessage}
            onQuickAction={handleQuickAction}
            onOpenWidget={(params) => openWidgetInOverlay({ ...params, source: "thread" })}
          />
        )}

        {route.name === "jobs" && (
          <JobsView
            executor={executor}
            fileBridge={fileBridge}
            refreshTick={refreshTick}
            initialFocusJobId={route.focusJobId ?? null}
            voiceAdapter={voiceAdapter}
            inferenceAdapter={inferenceAdapter}
            onStartJobQuote={handleStartJobQuote}
            onOpenClient={(cid) => navigate({ name: "client_detail", clientId: cid })}
            onOpenQuote={(qid) => navigate({ name: "quote_detail", quoteId: qid })}
            onOpenInvoice={(iid) => navigate({ name: "invoice_detail", invoiceId: iid })}
            onOpenTicket={(tid) => navigate({ name: "ticket_detail", ticketId: tid })}
            onOpenActa={(aid) => navigate({ name: "acta_detail", actaId: aid })}
            onPreviewQuote={(qid) => void openQuotePreview(qid)}
            onPreviewInvoice={(iid) => void openInvoicePreview(iid)}
            onPreviewActa={(aid) => void openActaPreview(aid)}
            onCreateJobActa={async (jid, cid) => {
              await handleCreateActaFromContext({ jobId: jid, clientId: cid });
            }}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
            registerBackHandler={registerBackHandler}
          />
        )}

        {route.name === "calendar" && (
          <CalendarScheduleView
            executor={executor}
            refreshTick={refreshTick}
            initialFocusDateIso={route.focusDateIso}
            initialTab={route.tab}
            todayIso={todayIso}
            voiceAdapter={voiceAdapter}
            inferenceAdapter={inferenceAdapter}
            registerBackHandler={registerBackHandler}
            onOpenScheduleWidget={(widget) =>
              openWidgetInOverlay({
                widget,
                isActiveGate: false,
                activePendingGate: null,
                source: "direct",
              })
            }
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "quote_detail" && (
          <QuoteDetailView
            quoteId={route.quoteId}
            executor={executor}
            fileBridge={fileBridge}
            pdfPort={pdfPort}
            documentOpener={documentOpener}
            refreshTick={refreshTick}
            registerBackHandler={registerBackHandler}
            onBack={() =>
              void goBackOrFallback({ name: "documents_folder", categoria: "presupuestos" })
            }
            onOpenJob={(jobId) => navigate({ name: "jobs", focusJobId: jobId })}
            onOpenClient={(cid) => navigate({ name: "client_detail", clientId: cid })}
            onOpenInvoice={(iid) => navigate({ name: "invoice_detail", invoiceId: iid })}
            onPreviewQuote={(qid) => void openQuotePreview(qid)}
            onPreviewInvoice={(iid) => void openInvoicePreview(iid)}
            onStartJobQuote={handleStartJobQuote}
            onCreateActa={async ({ jobId, quoteId, clientId }) => {
              await handleCreateActaFromContext({ jobId, quoteId, clientId });
            }}
            onRunQuoteLifecycleAction={async (params) => {
              await runTurnAndOpenOverlay({
                text: "",
                action_type: params.action_type,
                target_ids: {
                  job_id: params.job_id,
                  quote_id: params.quote_id,
                },
                billing_sub_intent: params.billing_sub_intent,
              });
            }}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "acta_detail" && (
          <ActaPuestaEnMarchaView
            actaId={route.actaId}
            initialMode={route.initialMode ?? "free"}
            executor={executor}
            fileBridge={fileBridge}
            cameraAdapter={cameraAdapter}
            pdfPort={pdfPort}
            documentOpener={documentOpener}
            memoryCoordinator={memoryCoordinator}
            voiceAdapter={voiceAdapter}
            inferenceAdapter={inferenceAdapter}
            refreshTick={refreshTick}
            registerBackHandler={registerBackHandler}
            onBack={() =>
              void goBackOrFallback({ name: "documents_folder", categoria: "actas_tecnicas" })
            }
            onOpenDocumentPreview={(req) => setDocPreviewRequest(req)}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "invoice_detail" && (
          <InvoiceDetailView
            invoiceId={route.invoiceId}
            executor={executor}
            fileBridge={fileBridge}
            pdfPort={pdfPort}
            documentOpener={documentOpener}
            refreshTick={refreshTick}
            registerBackHandler={registerBackHandler}
            onBack={() => {
              void goBackOrFallback({ name: "documents_folder", categoria: "facturas" });
            }}
            onOpenJob={(jobId) => navigate({ name: "jobs", focusJobId: jobId })}
            onOpenClient={(cid) => navigate({ name: "client_detail", clientId: cid })}
            onOpenQuote={(qid) => navigate({ name: "quote_detail", quoteId: qid })}
            onOpenInvoice={(iid) => navigate({ name: "invoice_detail", invoiceId: iid })}
            onPreviewQuote={(qid) => void openQuotePreview(qid)}
            onPreviewInvoice={(iid) => void openInvoicePreview(iid)}
            onShareInvoice={async (inv) => {
              await runTurnAndOpenOverlay({
                text: "",
                action_type: "request_share_gate",
                target_ids: {
                  job_id: inv.job_id,
                  quote_id: inv.quote_id,
                  invoice_id: inv.id,
                },
                billing_sub_intent: "share",
              });
            }}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "ticket_detail" && (
          <TicketDetailView
            ticketId={route.ticketId}
            executor={executor}
            fileBridge={fileBridge}
            refreshTick={refreshTick}
            voiceAdapter={voiceAdapter}
            inferenceAdapter={inferenceAdapter}
            registerBackHandler={registerBackHandler}
            onBack={() => {
              void goBackOrFallback({ name: "documents_folder", categoria: "tickets" });
            }}
            onOpenJob={(jobId) => navigate({ name: "jobs", focusJobId: jobId })}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "clients" && (
          <ClientsView
            executor={executor}
            refreshTick={refreshTick}
            onSelectClient={(cid) => navigate({ name: "client_detail", clientId: cid })}
            onOpenNewClientWidget={() =>
              openWidgetInOverlay({
                widget: {
                  ui_widget_type: "ClientProfileWidget",
                  widget_payload: {
                    client_id: null,
                    name: "",
                    phone: "",
                    nif: "",
                    fiscal_address: "",
                    email: "",
                    notes: "",
                    validation_hint: null,
                  },
                },
                isActiveGate: false,
                activePendingGate: null,
                source: "direct",
              })
            }
          />
        )}

        {route.name === "client_detail" && (
          <ClientProfileView
            clientId={route.clientId}
            executor={executor}
            refreshTick={refreshTick}
            onBackToClients={() => navigate({ name: "clients" })}
            onOpenJob={(jobId) => navigate({ name: "jobs", focusJobId: jobId })}
            onOpenQuote={(qid) => navigate({ name: "quote_detail", quoteId: qid })}
            onOpenInvoice={(iid) => navigate({ name: "invoice_detail", invoiceId: iid })}
            onOpenActa={(aid) => navigate({ name: "acta_detail", actaId: aid })}
            onPreviewQuote={(qid) => void openQuotePreview(qid)}
            onPreviewInvoice={(iid) => void openInvoicePreview(iid)}
            onPreviewActa={(aid) => void openActaPreview(aid)}
            onCreateClientActa={async (cid) => {
              await handleCreateActaFromContext({ clientId: cid });
            }}
            onStartJobQuote={handleStartJobQuote}
            onOpenEditWidget={(cl) =>
              openWidgetInOverlay({
                widget: {
                  ui_widget_type: "ClientProfileWidget",
                  widget_payload: {
                    client_id: cl.id,
                    name: cl.name,
                    phone: cl.phone,
                    nif: cl.nif,
                    fiscal_address: cl.fiscal_address,
                    email: cl.email,
                    notes: cl.notes,
                    validation_hint: null,
                  },
                },
                isActiveGate: false,
                activePendingGate: null,
                source: "direct",
              })
            }
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "fiscal" && (
          <FiscalDashboardView
            executor={executor}
            fileBridge={fileBridge}
            refreshTick={refreshTick}
            todayIso={todayIso}
            onOpenTaxCalendar={(focusDateIso) =>
              navigate({
                name: "calendar",
                tab: "hacienda",
                ...(focusDateIso ? { focusDateIso } : {}),
              })
            }
            onQuickManualTicket={handleQuickManualTicket}
            onScanTicket={
              DOCUMENT_SCANNER_UI_ENABLED
                ? () => handleScanTicketDocument("fiscal_scan_ticket")
                : undefined
            }
            onOpenInvoice={(iid) => navigate({ name: "invoice_detail", invoiceId: iid })}
            onPreviewInvoice={(iid) => void openInvoicePreview(iid)}
            onOpenTicket={(tid) => navigate({ name: "ticket_detail", ticketId: tid })}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
            registerBackHandler={registerBackHandler}
          />
        )}

        {route.name === "activity" && (
          <InspectorView executor={executor} refreshTick={refreshTick} />
        )}

        {route.name === "pricing" && (
          <PricingCatalogView
            executor={executor}
            ocrPort={ocrPort}
            refreshTick={refreshTick}
            voiceAdapter={voiceAdapter}
            inferenceAdapter={inferenceAdapter}
            documentScannerService={documentScannerService}
            fileBridge={fileBridge}
            registerBackHandler={registerBackHandler}
            onOpenDocumentImport={handleOpenDocumentImport}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "materials" && (
          <MaterialsCatalogView
            executor={executor}
            refreshTick={refreshTick}
            registerBackHandler={registerBackHandler}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "documents" && (
          <DocumentosPage
            executor={executor}
            fileBridge={fileBridge}
            refreshTick={refreshTick}
            busyCapture={busyDocCapture}
            registerBackHandler={registerBackHandler}
            onOpenFolder={(categoria) => navigate({ name: "documents_folder", categoria })}
            onOpenDocument={(docId) => setViewingDocumentId(docId)}
            onOpenQuote={(q) => {
              if (q.status === "aceptado" || q.status === "enviado") {
                void openQuotePreview(q.id);
              } else {
                navigate({ name: "quote_detail", quoteId: q.id });
              }
            }}
            onOpenInvoice={(invId) => void openInvoicePreview(invId)}
            onOpenActa={(actaId, estado) => {
              if (estado === "firmada" || estado === "completada") {
                void openActaPreview(actaId);
              } else {
                navigate({ name: "acta_detail", actaId });
              }
            }}
            onOpenTicket={(tid) => navigate({ name: "ticket_detail", ticketId: tid })}
            onScanNew={() => void handleLaunchDocumentScan(null, "new")}
            onStartNewQuote={() => void handleStartEmptyQuote()}
            onStartNewInvoice={() => setNewInvoicePickerOpen(true)}
            onStartNewActa={() => void handleCreateActaFromContext()}
          />
        )}

        {(route.name === "documents_folder" ||
          route.name === "quotes" ||
          route.name === "actas") && (
          <CarpetaDocumentosPage
            categoria={
              route.name === "documents_folder"
                ? route.categoria
                : route.name === "quotes"
                  ? "presupuestos"
                  : "actas_tecnicas"
            }
            executor={executor}
            fileBridge={fileBridge}
            refreshTick={refreshTick}
            busyCapture={busyDocCapture}
            registerBackHandler={registerBackHandler}
            onBack={() => navigate({ name: "documents" })}
            onOpenDocument={(docId) => setViewingDocumentId(docId)}
            onOpenQuote={(q) => {
              if (q.status === "aceptado" || q.status === "enviado") {
                void openQuotePreview(q.id);
              } else {
                navigate({ name: "quote_detail", quoteId: q.id });
              }
            }}
            onOpenInvoice={(invId) => void openInvoicePreview(invId)}
            onOpenActa={(actaId, estado) => {
              if (estado === "firmada" || estado === "completada") {
                void openActaPreview(actaId);
              } else {
                navigate({ name: "acta_detail", actaId });
              }
            }}
            onOpenTicket={(tid) => navigate({ name: "ticket_detail", ticketId: tid })}
            onScanInFolder={(categoria) => void handleLaunchDocumentScan(categoria, "new")}
            onStartNewQuote={handleStartEmptyQuote}
            onStartNewInvoice={() => setNewInvoicePickerOpen(true)}
            onCreateActa={handleCreateActaFromContext}
            onScanTicketOcr={() => handleScanTicketDocument("fiscal_scan_ticket")}
            onQuickManualTicket={handleQuickManualTicket}
            onDataChanged={async () => {
              setRefreshTick((t) => t + 1);
            }}
          />
        )}

        {route.name === "settings" && (
          <SettingsSheet
            executor={executor}
            inferenceAdapter={inferenceAdapter}
            mediaPipeAdapter={mediaPipeAdapter}
            capacitorLlmAdapter={capacitorLlmAdapter}
            memoryCoordinator={memoryCoordinator}
            ocrPort={ocrPort}
            voiceAdapter={voiceAdapter}
            refreshTick={refreshTick}
            activeSection={route.section ?? "general"}
            activeAccount={activeAccount}
            onSelectSection={(sec) => navigate({ name: "settings", section: sec })}
            onOpenDocumentImport={handleOpenDocumentImport}
            superAdminUnlocked={superAdminUnlocked}
            onSetSuperAdminUnlocked={setSuperAdminUnlocked}
            onDataRebuilt={async (options) => {
              if (options?.resetRoute) {
                selectAndSetActiveThreadId(null);
                await loadThreadsAndActive(null);
                navigate({ name: "home" }, { replace: true });
              }
              setRefreshTick((t) => t + 1);
            }}
            onReopenOnboarding={handleReopenOnboarding}
            onLogout={requestLogout}
            subscriptionStatus={subscriptionStatus}
            onManageSubscription={
              Capacitor.isNativePlatform()
                ? () => subscriptionService.openManageSubscription(subscriptionStatus)
                : subscriptionStatus?.managementUrl
                  ? () => subscriptionService.openManageSubscription(subscriptionStatus)
                  : undefined
            }
            storageMode={runtime.storageMode}
            storagePersisted={storagePersisted}
            isStandalonePwa={runtime.isStandalonePwa ?? false}
            onDeleteAccount={handleDeleteAccount}
            apkUpdaterService={apkUpdaterService}
            documentScannerService={documentScannerService}
            fileBridge={fileBridge}
            onUpdateFound={(upd) => {
              setAvailableUpdate(upd);
              setUpdateDismissed(false);
            }}
            registerBackHandler={registerBackHandler}
          />
        )}
      </MobileShell>

      <AppNavigationDrawer
        open={drawerOpen}
        currentRoute={route}
        threads={threads}
        activeThreadId={activeThreadId}
        activeAccount={activeAccount}
        onClose={() => setDrawerOpen(false)}
        onNavigate={(next) => navigate(next)}
        onLogout={requestLogout}
        onSelectThread={handleSelectThread}
        onCreateThread={handleCreateThread}
        onRequestDeleteThread={(thr) => {
          setDeleteThreadError(null);
          setThreadPendingDelete({ thread: thr, source: "drawer" });
        }}
      />

      <GlobalVoiceOverlay
        open={voiceOverlayOpen}
        voiceAdapter={voiceAdapter}
        isSubmitting={isSubmitting}
        voiceContext="global"
        onSubmitTranscript={handleGlobalVoiceSubmit}
        onClose={() => setVoiceOverlayOpen(false)}
      />

      <GlobalCameraChoiceSheet
        open={cameraChoiceOpen}
        isSubmitting={isSubmitting || busyDocCapture}
        onChooseArchiveDocument={async () => {
          setCameraChoiceOpen(false);
          const inferredCategory: DocumentCategory | null =
            route.name === "documents_folder"
              ? route.categoria
              : route.name === "quotes"
                ? "presupuestos"
                : route.name === "actas"
                  ? "actas_tecnicas"
                  : null;
          await handleLaunchDocumentScan(inferredCategory, "new");
        }}
        onDropArchiveFiles={async (files) => {
          const inferredCategory: DocumentCategory | null =
            route.name === "documents_folder"
              ? route.categoria
              : route.name === "quotes"
                ? "presupuestos"
                : route.name === "actas"
                  ? "actas_tecnicas"
                  : null;
          return handleDropArchiveFiles(files, inferredCategory);
        }}
        onChooseScanDocument={async () => {
          setCameraChoiceOpen(false);
          await handleScanTicketDocument("scan_ticket");
        }}
        onChooseSitePhoto={async () => {
          setCameraChoiceOpen(false);
          await handleCaptureSiteLogPhoto();
        }}
        onClose={() => setCameraChoiceOpen(false)}
      />

      <GenerativeWidgetOverlay
        overlay={protagonistOverlay}
        overlayError={overlayError}
        isSubmitting={isSubmitting}
        runtime={widgetRuntime}
        onResumeDecision={handleResumeDecision}
        onQuickAction={handleQuickAction}
        onDocumentImportCommitted={async (res) => {
          setProtagonistOverlay(null);
          setOverlayError(null);
          setRefreshTick((t) => t + 1);
          showCleanToast({
            message: `Importación completada: ${res.savedCount} partida(s) guardadas en tu tarifario.`,
          });
        }}
        onCloseOrReject={() => void handleCloseOrRejectOverlay()}
      />

      <ConfirmDeleteDialog
        open={threadPendingDelete !== null}
        dialogTestId="confirm-delete-thread-dialog"
        confirmTestId="confirm-delete-thread-btn"
        cancelTestId="cancel-delete-thread-btn"
        title="Eliminar conversación"
        description={`¿Seguro que quieres eliminar «${
          threadPendingDelete?.thread.title
            .replace(/\s*\((?:Pausa HITL|Validar Gate \d+)\)/gi, "")
            .trim() || "Conversación"
        }»? Se borrarán sus mensajes y borradores pendientes, pero las obras, presupuestos y facturas ya guardados se conservarán.`}
        warningNote={
          threadPendingDelete?.thread.status === "interrupted"
            ? "Esta conversación tiene una acción pendiente de confirmar; al eliminarla se descartará el borrador pendiente."
            : null
        }
        errorMsg={deleteThreadError}
        confirmLabel="Sí, eliminar"
        busy={deletingThread}
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!deletingThread) {
            setThreadPendingDelete(null);
            setDeleteThreadError(null);
          }
        }}
        onConfirm={handleConfirmDeleteThread}
      />

      {logoutConfirmDialog}

      <DocumentPreviewModal
        request={docPreviewRequest}
        memoryCoordinator={memoryCoordinator}
        registerBackHandler={registerBackHandler}
        onClose={() => setDocPreviewRequest(null)}
      />

      <ScannedDocumentPreviewModal
        draft={scannedDraft}
        executor={executor}
        fileBridge={fileBridge}
        documentStorageService={documentStorageService}
        memoryCoordinator={memoryCoordinator}
        busyCapture={busyDocCapture}
        registerBackHandler={registerBackHandler}
        onRetake={(cat) => handleLaunchDocumentScan(cat, "retake")}
        onAddPage={(cat) => handleLaunchDocumentScan(cat, "append")}
        onRemovePage={handleRemoveDraftPage}
        onDiscardConfirmed={handleDiscardDraft}
        onSaved={async (savedDoc) => {
          setScannedDraft(null);
          setRefreshTick((t) => t + 1);
          const meta = getDocumentCategoryMeta(savedDoc.categoria);
          showCleanToast({
            message: `Guardado en ${meta.label}`,
            documentAction: { doc: savedDoc },
          });
        }}
      />

      <DocumentViewerModal
        documentId={viewingDocumentId}
        executor={executor}
        fileBridge={fileBridge}
        documentStorageService={documentStorageService}
        memoryCoordinator={memoryCoordinator}
        registerBackHandler={registerBackHandler}
        onClose={() => setViewingDocumentId(null)}
        onDocumentUpdated={async () => {
          setRefreshTick((t) => t + 1);
        }}
        onDocumentDeleted={async () => {
          setViewingDocumentId(null);
          setRefreshTick((t) => t + 1);
          showCleanToast({ message: "Documento eliminado." });
        }}
      />

      <NewInvoicePickerModal
        open={newInvoicePickerOpen}
        executor={executor}
        refreshTick={refreshTick}
        registerBackHandler={registerBackHandler}
        onClose={() => setNewInvoicePickerOpen(false)}
        onEmitInvoice={async (params) => {
          await runTurnAndOpenOverlay({
            text: "",
            action_type: params.action_type,
            target_ids: {
              job_id: params.job_id,
              quote_id: params.quote_id,
            },
            billing_sub_intent: params.billing_sub_intent,
          });
        }}
        onOpenQuoteDetail={(qid) => navigate({ name: "quote_detail", quoteId: qid })}
        onCreateNewQuote={handleStartEmptyQuote}
      />
    </>
    );
  };

  return (
    <ZoomTextEditorProvider
      executor={executor}
      refreshTick={refreshTick}
      registerBackHandler={registerBackHandler}
    >
      <OfflineVoiceProvider fileBridge={fileBridge} memoryCoordinator={memoryCoordinator}>
        {renderContent()}
        {!Capacitor.isNativePlatform() && (
          <PwaInstallSheet state={pwaInstall} registerBackHandler={registerBackHandler} />
        )}
      </OfflineVoiceProvider>
    </ZoomTextEditorProvider>
  );
}

export default App;
