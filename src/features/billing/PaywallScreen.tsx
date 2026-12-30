import { Capacitor } from "@capacitor/core";
import { CheckCircle2, FileSignature, LogOut, RefreshCw, ShieldCheck, Sparkles, Trash2, WifiOff } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { isFirebaseAuthConfigured } from "../../core/auth/firebaseAuthService";
import { normalizeEuroPriceLabelEs } from "../../core/billing/billingTypes";
import {
  getRevenueCatConfig,
  isUserCancelledError,
  LAUNCH_OFFER_PRICING,
  type PaywallOfferOption,
  type SubscriptionService,
  type SubscriptionStatus,
} from "../../core/billing/subscriptionService";
import type { LocalAccountRecord } from "../../core/contracts/types";
import { BACK_PRIORITY } from "../../core/navigation/routes";

export interface PaywallDeleteAccountInput {
  password?: string;
  wipeLocalBusinessData: boolean;
}

export type PaywallAccountDeletionResult =
  | { status: "deleted" }
  | { status: "reauth_required"; errorMessage: string }
  | { status: "error"; errorMessage: string };

// eslint-disable-next-line react-refresh/only-export-components
export async function runPaywallAccountDeletion(
  onDeleteAccount: (input: PaywallDeleteAccountInput) => Promise<void>,
  input: { password: string; wipeLocalBusinessData?: boolean }
): Promise<PaywallAccountDeletionResult> {
  try {
    await onDeleteAccount({
      password: input.password.trim() || undefined,
      wipeLocalBusinessData: true,
    });
    return { status: "deleted" };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.startsWith("REAUTH_REQUIRED:")) {
      return {
        status: "reauth_required",
        errorMessage: raw.replace(/^REAUTH_REQUIRED:\s*/i, ""),
      };
    }
    return { status: "error", errorMessage: raw };
  }
}

interface PaywallScreenProps {
  account: LocalAccountRecord;
  subscriptionService: SubscriptionService;
  initialOptions?: PaywallOfferOption[];
  onSubscribed: (status: SubscriptionStatus) => void;
  onLogout: () => Promise<void>;
  onDeleteAccount?: (input: PaywallDeleteAccountInput) => Promise<void>;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
}

export function PaywallScreen({
  account,
  subscriptionService,
  initialOptions,
  onSubscribed,
  onLogout,
  onDeleteAccount,
  registerBackHandler,
}: PaywallScreenProps) {
  const [options, setOptions] = useState<PaywallOfferOption[]>(initialOptions ?? []);
  const [selectedId, setSelectedId] = useState<"annual" | "monthly">("annual");
  const [loadingOffers, setLoadingOffers] = useState(!(initialOptions && initialOptions.length > 0));
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState("");
  const [wipeLocalOnAccountDelete, setWipeLocalOnAccountDelete] = useState(true);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [requireReauthPassword, setRequireReauthPassword] = useState(false);

  const cfg = getRevenueCatConfig();
  const firebaseEnabled = isFirebaseAuthConfigured();
  const isNative = Capacitor.isNativePlatform();
  const appUserId = account.firebase_uid || account.id;
  const actionsDisabled = busy || deletingAccount;

  useEffect(() => {
    let active = true;
    setLoadingOffers(true);
    void subscriptionService
      .getPaywallOptions()
      .then((loaded) => {
        if (active) setOptions(loaded);
      })
      .finally(() => {
        if (active) setLoadingOffers(false);
      });
    return () => {
      active = false;
    };
  }, [subscriptionService]);

  useEffect(() => {
    if (!showDeleteAccountModal || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      if (deletingAccount) return true;
      setShowDeleteAccountModal(false);
      return true;
    });
  }, [showDeleteAccountModal, deletingAccount, registerBackHandler]);

  useEffect(() => {
    if (!showDeleteAccountModal || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deletingAccount) {
        setShowDeleteAccountModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDeleteAccountModal, deletingAccount]);

  const handleOpenDeleteAccountModal = () => {
    if (!onDeleteAccount || actionsDisabled) return;
    setDeleteAccountPassword("");
    setWipeLocalOnAccountDelete(true);
    setDeleteAccountError(null);
    setRequireReauthPassword(false);
    setShowDeleteAccountModal(true);
  };

  const handleConfirmDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount || deletingAccount) return;
    setDeleteAccountError(null);
    setDeletingAccount(true);
    try {
      const result = await runPaywallAccountDeletion(onDeleteAccount, {
        password: deleteAccountPassword,
        wipeLocalBusinessData: true,
      });
      if (result.status === "deleted") {
        setShowDeleteAccountModal(false);
      } else if (result.status === "reauth_required") {
        setRequireReauthPassword(true);
        setDeleteAccountError(result.errorMessage);
      } else {
        setDeleteAccountError(result.errorMessage);
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const selectedOption = options.find((o) => o.id === selectedId) ?? options[0] ?? null;
  const selectedPriceLabel = normalizeEuroPriceLabelEs(
    selectedOption?.priceLabel ?? LAUNCH_OFFER_PRICING.annualPriceLabel
  );

  const handleStartTrialOrSubscribe = async () => {
    if (!selectedOption || actionsDisabled) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const nextStatus = await subscriptionService.purchaseOption(appUserId, selectedOption, {
        customerEmail: account.email,
      });
      if (nextStatus.isActive) {
        onSubscribed(nextStatus);
      } else {
        setErrorMsg(
          isNative
            ? "No se pudo confirmar la suscripción activa. Intenta restaurar tu compra."
            : "No se pudo confirmar la suscripción activa. Pulsa en sincronizar cuenta para comprobarlo."
        );
      }
    } catch (err) {
      if (isUserCancelledError(err)) {
        setInfoMsg("Compra cancelada. Puedes intentarlo de nuevo cuando quieras.");
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    if (actionsDisabled) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const nextStatus = await subscriptionService.restorePurchases(appUserId);
      if (nextStatus.isActive) {
        onSubscribed(nextStatus);
      } else {
        setInfoMsg(
          isNative
            ? "No hemos encontrado ninguna suscripción activa asociada a esta cuenta de Google Play."
            : "No hemos encontrado ninguna suscripción activa para esta cuenta. Si te suscribiste desde el móvil, asegúrate de iniciar sesión con el mismo correo."
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="paywall-screen"
      className="min-h-dvh w-full cotton-paper text-[#2C2621] flex flex-col justify-center px-4 py-6 overflow-x-hidden"
    >
      <div className="clipboard-panel mx-auto w-full max-w-md rounded-[28px] border border-[#E5DFD2] bg-[#FFFDF7] p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <span className="status-tangerine inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Oferta de lanzamiento de por vida
            </span>
            <h1 className="text-xl font-extrabold tracking-tight text-[#2C2621]">
              Activa Gestor Autónomo
            </h1>
            <p className="text-xs text-[#6B6860]">
              Sesión iniciada como <span className="font-semibold text-[#2C2621]">{account.email}</span>
            </p>
          </div>
          <button
            type="button"
            data-testid="paywall-logout-btn"
            disabled={actionsDisabled}
            onClick={() => void onLogout()}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 text-[11px] font-semibold text-[#2C2621] cursor-pointer disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Salir
          </button>
        </div>

        {/* Propuesta de valor enfocada en actas, offline y ahorro de horas */}
        <div className="rounded-2xl border border-[#E5DFD2] bg-[#F5F1E6] p-3.5 space-y-2 text-xs text-[#2C2621]">
          <div className="flex items-start gap-2">
            <FileSignature className="h-4 w-4 shrink-0 text-[#D04B00] mt-0.5" aria-hidden="true" />
            <span>
              <strong>Actas técnicas en obra:</strong> Electricidad (REBT), Fontanería (CTE) y firma manuscrita en pantalla en PDF.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-[#4B7094] mt-0.5" aria-hidden="true" />
            <span>
              <strong>100 % sin conexión:</strong> trabaja en sótanos y obras sin cobertura con IA local, voz y OCR de tickets.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#047857] mt-0.5" aria-hidden="true" />
            <span>
              <strong>Todo en una app:</strong> presupuestos, facturas, Hucha Fiscal y calendario AEAT para ahorrarte horas al final del día.
            </span>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl border border-[#DC2626]/30 bg-[#FAD2D8] p-3 text-xs font-medium text-[#5A121C] break-words"
          >
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div
            role="status"
            className="rounded-2xl border border-[#4B7094]/30 bg-[#EDF2F7] p-3 text-xs font-medium text-[#2C2621] break-words"
          >
            {infoMsg}
          </div>
        )}

        {/* Selector de planes */}
        <div className="space-y-2.5">
          {loadingOffers ? (
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#F5F1E6] p-4 text-center text-xs text-[#6B6860]">
              Cargando planes de suscripción...
            </div>
          ) : (
            options.map((opt) => {
              const selected = opt.id === selectedId;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`paywall-plan-${opt.id}`}
                  disabled={actionsDisabled}
                  onClick={() => setSelectedId(opt.id)}
                  className={`w-full rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? "border-[#EA580C] bg-[#FFF4EC] ring-1 ring-[#EA580C]"
                      : "border-[#E5DFD2] bg-[#FFFDF7] hover:bg-[#F5F1E6]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          selected ? "text-[#D04B00]" : "text-[#C4BCB0]"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-bold text-[#2C2621]">{opt.title}</span>
                    </div>
                    {opt.badge && (
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-[#D04B00] px-2 py-0.5 text-[10px] font-bold text-white">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 pl-6 flex items-baseline justify-between gap-2">
                    <span className="text-base font-extrabold text-[#2C2621]">
                      {normalizeEuroPriceLabelEs(opt.priceLabel)}
                    </span>
                    <span className="text-[11px] font-medium text-[#6B6860] line-through">
                      {opt.id === "annual"
                        ? LAUNCH_OFFER_PRICING.standardAnnualPriceLabel
                        : LAUNCH_OFFER_PRICING.standardMonthlyPriceLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 pl-6 text-[11px] text-[#6B6860]">{opt.subtitle}</div>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          data-testid="paywall-subscribe-btn"
          disabled={actionsDisabled || loadingOffers || !selectedOption}
          onClick={() => void handleStartTrialOrSubscribe()}
          className="min-h-[50px] w-full rounded-2xl bg-[#D04B00] hover:bg-[#EA580C] text-[14px] font-bold text-[#FFFDF9] shadow-sm disabled:opacity-50 cursor-pointer transition-colors"
        >
          {busy
            ? "Procesando..."
            : `Empezar ${selectedOption?.trialDays ?? LAUNCH_OFFER_PRICING.trialDays} días gratis`}
        </button>

        <button
          type="button"
          data-testid="paywall-restore-btn"
          disabled={actionsDisabled}
          onClick={() => void handleRestore()}
          className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-xs font-semibold text-[#2C2621] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {isNative
            ? "Ya estoy suscrito · Restaurar compra"
            : "Ya soy suscriptor · Sincronizar cuenta"}
        </button>

        {isNative ? (
          <p className="text-[10px] leading-relaxed text-[#6B6860] text-center">
            Comienza con {selectedOption?.trialDays ?? LAUNCH_OFFER_PRICING.trialDays} días de prueba gratuita. Al finalizar, se cobrará{" "}
            {selectedPriceLabel} (IVA incluido) en tu cuenta de Google Play, renovándose automáticamente salvo cancelación al menos 24 h antes. Si mantienes tu suscripción activa, conservarás el precio de lanzamiento de por vida. Cancela en 1 toque desde Ajustes o Google Play.{" "}
            <a
              href={cfg.termsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#4B7094]"
            >
              Términos
            </a>{" "}
            ·{" "}
            <a
              href={cfg.privacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#4B7094]"
            >
              Privacidad
            </a>
          </p>
        ) : (
          <p className="text-[10px] leading-relaxed text-[#6B6860] text-center">
            Comienza con {selectedOption?.trialDays ?? LAUNCH_OFFER_PRICING.trialDays} días de prueba gratuita. Al finalizar, se cobrará{" "}
            {selectedPriceLabel} (IVA incluido), renovándose automáticamente salvo cancelación previa. Si mantienes tu suscripción activa, conservarás el precio de lanzamiento de por vida. Gestiona o cancela en cualquier momento desde Ajustes.{" "}
            <a
              href={cfg.termsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#4B7094]"
            >
              Términos
            </a>{" "}
            ·{" "}
            <a
              href={cfg.privacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#4B7094]"
            >
              Privacidad
            </a>
          </p>
        )}

        {onDeleteAccount && (
          <div className="pt-1 border-t border-[#E5DFD2]">
            <button
              type="button"
              data-testid="paywall-delete-account-btn"
              disabled={actionsDisabled}
              onClick={handleOpenDeleteAccountModal}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-[#991B1B] hover:bg-[#FAD2D8]/50 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Eliminar cuenta
            </button>
          </div>
        )}
      </div>

      {showDeleteAccountModal && (
        <div
          data-testid="paywall-delete-account-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="paywall-delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/55 p-4"
        >
          <form
            onSubmit={(e) => void handleConfirmDeleteAccount(e)}
            className="clipboard-panel w-full max-w-sm rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3"
          >
            <h3 id="paywall-delete-account-title" className="text-sm font-bold text-[#5A121C]">
              Eliminar cuenta permanentemente
            </h3>
            <p className="text-xs leading-relaxed text-[#6B6860]">
              Esta acción eliminará permanentemente tu cuenta de acceso ({account.email}) sin activar ninguna suscripción. Si necesitas usar la aplicación más adelante, tendrás que crear una cuenta nueva.
            </p>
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
                  htmlFor="paywall-delete-account-password"
                  className="block text-[11px] font-semibold text-[#6B6860] mb-1"
                >
                  {requireReauthPassword
                    ? "Contraseña actual (obligatoria para confirmar) *"
                    : "Contraseña actual (si se solicita reautenticación)"}
                </label>
                <input
                  id="paywall-delete-account-password"
                  data-testid="paywall-delete-account-password-input"
                  type="password"
                  autoComplete="current-password"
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
                data-testid="paywall-cancel-delete-account-btn"
                disabled={deletingAccount}
                onClick={() => setShowDeleteAccountModal(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-xs font-bold text-[#2C2621] cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="paywall-confirm-delete-account-btn"
                disabled={deletingAccount}
                className="min-h-[44px] flex-1 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {deletingAccount ? "Eliminando..." : "Eliminar cuenta"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
