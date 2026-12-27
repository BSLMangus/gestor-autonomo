import { Capacitor } from "@capacitor/core";
import { CheckCircle2, FileSignature, LogOut, RefreshCw, ShieldCheck, Sparkles, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getRevenueCatConfig,
  isUserCancelledError,
  LAUNCH_OFFER_PRICING,
  type PaywallOfferOption,
  type SubscriptionService,
  type SubscriptionStatus,
} from "../../core/billing/subscriptionService";
import type { LocalAccountRecord } from "../../core/contracts/types";

interface PaywallScreenProps {
  account: LocalAccountRecord;
  subscriptionService: SubscriptionService;
  onSubscribed: (status: SubscriptionStatus) => void;
  onLogout: () => Promise<void>;
}

export function PaywallScreen({
  account,
  subscriptionService,
  onSubscribed,
  onLogout,
}: PaywallScreenProps) {
  const [options, setOptions] = useState<PaywallOfferOption[]>([]);
  const [selectedId, setSelectedId] = useState<"annual" | "monthly">("annual");
  const [loadingOffers, setLoadingOffers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const cfg = getRevenueCatConfig();
  const isNative = Capacitor.isNativePlatform();
  const appUserId = account.firebase_uid || account.id;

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

  const selectedOption = options.find((o) => o.id === selectedId) ?? options[0] ?? null;

  const handleStartTrialOrSubscribe = async () => {
    if (!selectedOption || busy) return;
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
    if (busy) return;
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
            disabled={busy}
            onClick={() => void onLogout()}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 text-[11px] font-semibold text-[#2C2621] cursor-pointer"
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
                  disabled={busy}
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
                      <span className="rounded-full bg-[#D04B00] px-2 py-0.5 text-[10px] font-bold text-white">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 pl-6 flex items-baseline justify-between gap-2">
                    <span className="text-base font-extrabold text-[#2C2621]">
                      {opt.priceLabel}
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
          disabled={busy || loadingOffers || !selectedOption}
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
          disabled={busy}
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
            {selectedOption?.priceLabel ?? LAUNCH_OFFER_PRICING.annualPriceLabel} (IVA incluido) en tu cuenta de Google Play, renovándose automáticamente salvo cancelación al menos 24 h antes. Si mantienes tu suscripción activa, conservarás el precio de lanzamiento de por vida. Cancela en 1 toque desde Ajustes o Google Play.{" "}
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
            {selectedOption?.priceLabel ?? LAUNCH_OFFER_PRICING.annualPriceLabel} (IVA incluido), renovándose automáticamente salvo cancelación previa. Si mantienes tu suscripción activa, conservarás el precio de lanzamiento de por vida. Gestiona o cancela en cualquier momento desde Ajustes.{" "}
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
      </div>
    </div>
  );
}
