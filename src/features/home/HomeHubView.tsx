import {
  ArrowRight,
  Bot,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  FileText,
  FolderOpen,
  HardHat,
  Package,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { SqliteExecutor } from "../../core/contracts/types";
import { ActasRepository } from "../../core/db/repositories/actasRepo";
import { CatalogRepository } from "../../core/db/repositories/catalogRepo";
import { ChatRepository } from "../../core/db/repositories/chatRepo";
import { ClientsRepository } from "../../core/db/repositories/clientsRepo";
import { InvoicesRepository } from "../../core/db/repositories/invoicesRepo";
import { JobsRepository } from "../../core/db/repositories/jobsRepo";
import { MaterialsRepository } from "../../core/db/repositories/materialsRepo";
import { QuotesRepository } from "../../core/db/repositories/quotesRepo";
import { UnifiedDocumentsService } from "../documents/unifiedDocumentsService";
import {
  computeDailyWorkHoursThousandths,
  getIsoWeekday,
  ScheduleRepository,
} from "../../core/db/repositories/scheduleRepo";
import { SettingsRepository } from "../../core/db/repositories/settingsRepo";
import { TicketsRepository } from "../../core/db/repositories/ticketsRepo";
import { TracesRepository } from "../../core/db/repositories/tracesRepo";
import { addDaysIso, deriveFiscalQuarter, getLocalTodayIso } from "../../core/fiscal/dateQuarter";
import { computePiggyBank, formatCentsEs } from "../../core/fiscal/fiscalEngine";
import type { AppRoute } from "../../core/navigation/routes";
import { TaxAlertsBanner } from "../fiscal/TaxAlertsBanner";

interface HomeHubViewProps {
  executor: SqliteExecutor;
  refreshTick: number;
  todayIso?: string;
  onNavigate: (route: AppRoute) => void;
  onTaxStateChanged?: () => void | Promise<void>;
}

interface HomeMetrics {
  emitterName: string;
  hourlyRateCents: number;
  pendingConfirmationsCount: number;
  threadsCount: number;
  activeJobsCount: number;
  totalJobsCount: number;
  openQuotesCount: number;
  acceptedQuotesCount: number;
  totalQuotesCount: number;
  totalActasCount: number;
  signedActasCount: number;
  clientsCount: number;
  clientInitials: string[];
  catalogCount: number;
  materialsCount: number;
  quarterLabel: string;
  availableCashCents: number;
  untouchableTaxCents: number;
  ticketsCount: number;
  documentsCount: number;
  tracesCount: number;
  todayScheduleLabel: string;
  todayJobLabel: string;
  weekLoggedHours: number;
  weekPlannedHours: number;
  weekPct: number;
}

const HOME_TOOL_MODULE_IDS: readonly AppRoute["name"][] = [
  "calendar",
  "jobs",
  "quotes",
  "actas",
  "clients",
  "pricing",
  "materials",
  "documents",
  "activity",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

export function HomeHubView({
  executor,
  refreshTick,
  todayIso,
  onNavigate,
  onTaxStateChanged,
}: HomeHubViewProps) {
  const [metrics, setMetrics] = useState<HomeMetrics | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const todayIso = getLocalTodayIso();
      const quarter = deriveFiscalQuarter(todayIso);
      const weekday = getIsoWeekday(todayIso);
      const weekStartIso = addDaysIso(todayIso, -(weekday - 1));
      const weekEndIso = addDaysIso(weekStartIso, 6);

      const scheduleRepo = new ScheduleRepository(executor);
      const [
        settings,
        threads,
        jobs,
        quotesRes,
        actasSummary,
        clientsRes,
        catalogRes,
        materialsRes,
        invoices,
        tickets,
        traces,
        scheduleDefaults,
        weekEntries,
        documentsCount,
      ] = await Promise.all([
        new SettingsRepository(executor).getAppSettings(),
        new ChatRepository(executor).listThreads(),
        new JobsRepository(executor).listAll(),
        new QuotesRepository(executor).listPaginated({ limit: 100, offset: 0 }),
        new ActasRepository(executor).getCountsSummary(),
        new ClientsRepository(executor).listPaginated({ limit: 5, offset: 0 }),
        new CatalogRepository(executor).listPaginated({ limit: 1, offset: 0 }),
        new MaterialsRepository(executor).listActive({ limit: 1, offset: 0 }),
        new InvoicesRepository(executor).listAllWithoutSync(),
        new TicketsRepository(executor).listAll(),
        new TracesRepository(executor).listTraces(undefined, 20),
        scheduleRepo.getWorkScheduleDefaults(),
        scheduleRepo.listEntriesByDateRange(weekStartIso, weekEndIso),
        new UnifiedDocumentsService(executor).getUnifiedTotalCount(),
      ]);

      const fiscal = computePiggyBank({
        quarter,
        invoices,
        tickets,
        jobs,
        irpfRate: settings.irpf_reserve_rate,
      });

      const todayEntries = weekEntries.filter((e) => e.date_iso === todayIso);
      const primaryTodayEntry = todayEntries[0];
      const activeJob =
        (primaryTodayEntry?.job_id
          ? jobs.find((j) => j.id === primaryTodayEntry.job_id)
          : undefined) ??
        jobs.find((j) => j.status === "en_curso") ??
        jobs[0];

      const defaultDailyThousandths = computeDailyWorkHoursThousandths(scheduleDefaults);
      const fallbackWeekPlanned = Math.max(
        1,
        (scheduleDefaults.work_days.length * defaultDailyThousandths) / 1000
      );
      const weekPlannedThousandths = weekEntries.reduce(
        (s, e) => s + e.planned_hours_thousandths,
        0
      );
      const weekLoggedThousandths = weekEntries.reduce(
        (s, e) =>
          s +
          (e.actual_hours_thousandths ??
            (e.status === "previsto" ? 0 : e.planned_hours_thousandths)),
        0
      );
      const weekPlannedHours =
        weekPlannedThousandths > 0 ? weekPlannedThousandths / 1000 : fallbackWeekPlanned;
      const weekLoggedHours = weekLoggedThousandths / 1000;
      const weekPct = Math.min(
        100,
        Math.round((weekLoggedHours / Math.max(0.1, weekPlannedHours)) * 100)
      );

      const todayHoursTotalThousandths = todayEntries.reduce(
        (s, e) => s + (e.actual_hours_thousandths ?? e.planned_hours_thousandths),
        0
      );
      const todayHoursFmt = (todayHoursTotalThousandths / 1000)
        .toFixed(1)
        .replace(/\.0$/, "")
        .replace(".", ",");

      if (!active) return;
      setMetrics({
        emitterName: settings.emitter_name.trim(),
        hourlyRateCents: settings.hourly_rate_cents,
        pendingConfirmationsCount: threads.filter((t) => t.status === "interrupted").length,
        threadsCount: threads.length,
        activeJobsCount: jobs.filter((j) => j.status === "pendiente" || j.status === "en_curso")
          .length,
        totalJobsCount: jobs.length,
        openQuotesCount: quotesRes.items.filter(
          (q) => q.status === "borrador" || q.status === "enviado"
        ).length,
        acceptedQuotesCount: quotesRes.items.filter((q) => q.status === "aceptado").length,
        totalQuotesCount: quotesRes.totalCount,
        totalActasCount: Number.isFinite(actasSummary.totalCount) ? actasSummary.totalCount : 0,
        signedActasCount: Number.isFinite(actasSummary.signedCount) ? actasSummary.signedCount : 0,
        clientsCount: clientsRes.totalCount,
        clientInitials: clientsRes.items.slice(0, 3).map((c) => getInitials(c.name)),
        catalogCount: catalogRes.totalCount,
        materialsCount: Number.isFinite(materialsRes.totalCount) ? materialsRes.totalCount : 0,
        quarterLabel: quarter,
        availableCashCents: fiscal.available_cash_cents,
        untouchableTaxCents: fiscal.untouchable_tax_cents,
        ticketsCount: tickets.length,
        documentsCount,
        tracesCount: traces.length,
        todayScheduleLabel:
          todayEntries.length > 1
            ? `${todayEntries.length} citas (${todayHoursFmt} h)`
            : primaryTodayEntry
              ? `${primaryTodayEntry.planned_start}–${primaryTodayEntry.actual_end ?? primaryTodayEntry.planned_end}`
              : `${scheduleDefaults.morning_start}–${scheduleDefaults.afternoon_end}`,
        todayJobLabel:
          todayEntries.length === 1 && !primaryTodayEntry?.job_id && primaryTodayEntry?.notes
            ? primaryTodayEntry.notes
            : activeJob
              ? `${activeJob.job_code}`
              : "Sin obra asignada",
        weekLoggedHours,
        weekPlannedHours,
        weekPct,
      });
    };
    void load();
    return () => {
      active = false;
    };
  }, [executor, refreshTick]);

  const freePositive = Math.max(0, metrics?.availableCashCents ?? 0);
  const taxPositive = Math.max(0, metrics?.untouchableTaxCents ?? 0);
  const splitTotal = Math.max(1, freePositive + taxPositive);
  const freeRatio = metrics ? Math.round((freePositive / splitTotal) * 100) : 70;
  const taxRatio = 100 - freeRatio;

  const firstName = metrics?.emitterName ? metrics.emitterName.split(/\s+/)[0] : "Autónomo";

  return (
    <div
      data-testid="home-hub-view"
      className="flex-1 overflow-y-auto no-scrollbar px-4 md:px-6 pt-2.5 md:pt-5 pb-6 flex flex-col gap-3 cotton-paper text-[#2C2621]"
    >
      {/* Saludo e indicador offline */}
      <section className="flex flex-col gap-0.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-sans text-[20px] leading-[24px] font-bold tracking-[-0.3px] text-[#2C2621] truncate">
            Hola, {firstName}
          </h2>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFFDF7] border border-[#E5DFD2] text-[#6B6860] shadow-xs shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#1E8E5A]" aria-hidden="true" />
            <span className="text-[11px] font-semibold">100% Local</span>
          </span>
        </div>
        <p className="text-[12px] text-[#6B6860] truncate">
          {metrics?.emitterName || "Tu taller y reformas al día"}
        </p>
      </section>

      <TaxAlertsBanner
        executor={executor}
        refreshTick={refreshTick}
        todayIso={todayIso}
        maxVisible={3}
        onOpenTaxCalendar={(focusDateIso) =>
          onNavigate({
            name: "calendar",
            tab: "hacienda",
            ...(focusDateIso ? { focusDateIso } : {}),
          })
        }
        onTaxStateChanged={onTaxStateChanged}
      />

      {/* Widget Héroe Financiero + Accesos rápidos compactos (Asistente + Agenda) */}
      <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-12 lg:items-stretch lg:gap-4">
        <section className="paper-sheet lg:col-span-7 bg-[#FFFDF7] border border-[#E5DFD2] rounded-2xl p-3 pl-7 flex flex-col gap-2">
          <div className="absolute left-2 top-0 bottom-0 flex flex-col justify-around py-2.5 pointer-events-none" aria-hidden="true">
            <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
            <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
            <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[#6B6860] min-w-0 truncate">
              Tu dinero hoy · {metrics?.quarterLabel ?? "Trimestre"}
            </span>
            <button
              type="button"
              data-testid="home-card-fiscal"
              onClick={() => onNavigate({ name: "fiscal" })}
              className="text-[12px] font-semibold text-[#D04B00] inline-flex min-h-[44px] items-center gap-0.5 px-2 -my-2 -mr-2 shrink-0 cursor-pointer hover:underline"
            >
              <span>Hucha Fiscal</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => onNavigate({ name: "fiscal" })}
              className="postit-note postit-green tilt-subtle-left p-2.5 pt-3.5 flex flex-col gap-0.5 text-left cursor-pointer hover:opacity-95 transition-opacity"
            >
              <span className="washi-tape washi-green" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full chart-emerald shrink-0" />
                <span className="text-[11px] font-semibold text-[#1B3A24]">
                  Libre real
                </span>
              </div>
              <p className="font-mono text-[16px] leading-[22px] font-bold text-[#14532D] tabular-nums truncate">
                {metrics ? formatCentsEs(metrics.availableCashCents) : "—"}
              </p>
              <span className="text-[10px] font-semibold text-[#354B3B]">
                Disponible
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ name: "fiscal" })}
              className="postit-note postit-yellow tilt-subtle-right p-2.5 pt-3.5 flex flex-col gap-0.5 text-left cursor-pointer hover:opacity-95 transition-opacity"
            >
              <span className="washi-tape washi-amber" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full chart-gold shrink-0" />
                <span className="text-[11px] font-semibold text-[#3E3300]">
                  Hacienda
                </span>
              </div>
              <p className="font-mono text-[16px] leading-[22px] font-bold text-[#713F12] tabular-nums truncate">
                {metrics ? formatCentsEs(metrics.untouchableTaxCents) : "—"}
              </p>
              <span className="text-[10px] font-semibold text-[#4A473E]">
                Intocable
              </span>
            </button>
          </div>

          {/* Barra visual de proporción */}
          <div className="flex flex-col gap-0.5">
            <div className="w-full h-2.5 rounded-full bg-[#EFECE4] overflow-hidden flex">
              <div
                className="h-full chart-emerald transition-all duration-300"
                style={{ width: `${freeRatio}%` }}
              />
              <div
                className="h-full chart-mustard border-l-2 border-[#FFFDF7] transition-all duration-300"
                style={{ width: `${taxRatio}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] text-[#6B6860] tabular-nums">
              <span>{freeRatio}% tuyo</span>
              <span>{taxRatio}% IVA + IRPF</span>
            </div>
          </div>
        </section>

        {/* Fila compacta de 2 accesos rápidos: Asistente IA | Agenda */}
        <div className="lg:col-span-5 grid grid-cols-2 lg:grid-cols-1 gap-2.5">
          <button
            type="button"
            data-testid="home-card-chat"
            onClick={() => onNavigate({ name: "chat" })}
            className="postit-note postit-peach h-full min-h-[68px] border border-[#E5DFD2] p-2.5 pt-3.5 flex flex-col justify-between gap-1 text-left hover:border-[#EA580C] transition-colors active:scale-[0.98] cursor-pointer"
          >
            <span className="washi-tape washi-peach" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#EA580C] text-[#FFFDF9] flex items-center justify-center shadow-xs shrink-0">
                <Bot className="w-4 h-4" aria-hidden="true" />
              </div>
              {metrics && metrics.pendingConfirmationsCount > 0 ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#D04B00] text-[#FFFDF9] font-semibold text-[10px] shrink-0">
                  {metrics.pendingConfirmationsCount}
                </span>
              ) : (
                <ArrowRight className="w-4 h-4 text-[#4A2500] shrink-0" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">
                Asistente IA
              </h3>
              <p className="text-[11px] leading-tight text-[#4A2500] truncate">
                {metrics && metrics.pendingConfirmationsCount > 0
                  ? `${metrics.pendingConfirmationsCount} por revisar`
                  : metrics?.threadsCount === 1
                    ? "1 chat · Voz/texto"
                    : `${metrics?.threadsCount ?? 0} chats · Voz/texto`}
              </p>
            </div>
          </button>

          <button
            type="button"
            data-testid="home-card-calendar"
            onClick={() => onNavigate({ name: "calendar" })}
            className="ruled-notebook h-full min-h-[68px] border border-[#E5DFD2] rounded-2xl p-2.5 pl-6 flex flex-col justify-between gap-1 text-left hover:border-[#EA580C] transition-colors active:scale-[0.98] cursor-pointer"
          >
            <div className="absolute left-2 top-0 bottom-0 flex flex-col justify-around py-2 pointer-events-none" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full paper-hole border shadow-inner" />
              <span className="w-1.5 h-1.5 rounded-full paper-hole border shadow-inner" />
            </div>
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#FFD6B0] text-[#4A2500] flex items-center justify-center shrink-0">
                <CalendarDays className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-mono text-[10px] font-semibold text-[#14532D] highlighter-yellow tabular-nums shrink-0">
                {metrics
                  ? `${metrics.weekLoggedHours.toFixed(1).replace(/\.0$/, "").replace(".", ",")}/${metrics.weekPlannedHours.toFixed(1).replace(/\.0$/, "").replace(".", ",")} h`
                  : "0/40 h"}
              </span>
            </div>
            <div className="min-w-0 space-y-1">
              <div className="min-w-0">
                <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">
                  Agenda
                </h4>
                <p className="text-[11px] leading-tight text-[#6B6860] truncate">
                  Hoy: {metrics?.todayScheduleLabel ?? "08:00–17:00"}
                </p>
              </div>
              <div className="w-full h-1 rounded-full bg-[#EFECE4] overflow-hidden">
                <div
                  className="h-full chart-emerald rounded-full transition-all duration-300"
                  style={{ width: `${metrics?.weekPct ?? 0}%` }}
                />
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Grid Modular Compacto de Herramientas */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-bold text-[#2C2621]">Tus herramientas</h3>
          <span data-testid="home-tools-count" className="text-[11px] font-semibold text-[#6B6860]">
            {HOME_TOOL_MODULE_IDS.length} módulos activos
          </span>
        </div>

        <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 md:gap-3.5 items-stretch pt-0.5">
          {/* 1. Obras (Post-it amarillo) */}
          <button
            type="button"
            data-testid="home-card-jobs"
            onClick={() => onNavigate({ name: "jobs" })}
            className="postit-note postit-yellow tilt-subtle-left h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-amber" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <HardHat className="w-4 h-4" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#4A473E] tabular-nums">
                {metrics?.activeJobsCount ?? 0}/{metrics?.totalJobsCount ?? 0}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">Obras</h4>
              <p className="text-[11px] font-medium text-[#4A473E] truncate">
                {metrics?.activeJobsCount ?? 0} activas · {metrics?.totalJobsCount ?? 0} total
              </p>
            </div>
            <div className="w-full h-1 rounded-full bg-[#2C2621]/10 overflow-hidden">
              <div
                className="h-full chart-tangerine rounded-full"
                style={{
                  width: `${Math.round(
                    ((metrics?.activeJobsCount ?? 0) / Math.max(1, metrics?.totalJobsCount ?? 1)) *
                      100
                  )}%`,
                }}
              />
            </div>
          </button>

          {/* 2. Presupuestos (Post-it melocotón) */}
          <button
            type="button"
            data-testid="home-card-quotes"
            onClick={() => onNavigate({ name: "documents_folder", categoria: "presupuestos" })}
            className="postit-note postit-peach tilt-subtle-right h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-peach" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#4A433C] tabular-nums">
                {metrics?.acceptedQuotesCount ?? 0}/{metrics?.totalQuotesCount ?? 0}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">Presupuestos</h4>
              <p className="text-[11px] font-medium text-[#4A433C] truncate">
                {metrics?.openQuotesCount ?? 0} abiertos · {metrics?.totalQuotesCount ?? 0} total
              </p>
            </div>
            <div className="w-full h-1 rounded-full bg-[#2C2621]/10 overflow-hidden">
              <div
                className="h-full chart-emerald rounded-full"
                style={{
                  width: `${Math.round(
                    ((metrics?.acceptedQuotesCount ?? 0) /
                      Math.max(1, metrics?.totalQuotesCount ?? 1)) *
                      100
                  )}%`,
                }}
              />
            </div>
          </button>

          {/* 3. Actas técnicas (Post-it verde menta) */}
          <button
            type="button"
            data-testid="home-card-actas"
            onClick={() => onNavigate({ name: "documents_folder", categoria: "actas_tecnicas" })}
            className="postit-note postit-green tilt-subtle-left h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-green" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#354B3B] tabular-nums">
                {metrics?.totalActasCount ?? 0}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">
                Actas técnicas
              </h4>
              <p className="text-[11px] font-medium text-[#354B3B] truncate">
                {metrics?.signedActasCount ?? 0} firmadas · {metrics?.totalActasCount ?? 0} total
              </p>
            </div>
          </button>

          {/* 4. Clientes (Post-it azul cielo) */}
          <button
            type="button"
            data-testid="home-card-clients"
            onClick={() => onNavigate({ name: "clients" })}
            className="postit-note postit-blue tilt-subtle-right h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-blue" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#3B4652] tabular-nums">
                {metrics?.clientsCount ?? 0}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">Clientes</h4>
              <p className="text-[11px] font-medium text-[#3B4652] truncate">
                {metrics?.clientsCount ?? 0} fichas y obras
              </p>
            </div>
          </button>

          {/* 5. Personalización y Tarifario (Post-it lavanda) */}
          <button
            type="button"
            data-testid="home-card-pricing"
            onClick={() => onNavigate({ name: "pricing" })}
            className="postit-note postit-lavender tilt-subtle-left h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-lavender" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#463D52] tabular-nums truncate">
                {metrics ? `${formatCentsEs(metrics.hourlyRateCents)}/h` : "—"}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">
                Tarifario y horario
              </h4>
              <p className="text-[11px] font-medium text-[#463D52] truncate">
                {metrics?.catalogCount ?? 0} partidas guardadas
              </p>
            </div>
          </button>

          {/* 6. Materiales (Post-it rosa) */}
          <button
            type="button"
            data-testid="home-card-materials"
            onClick={() => onNavigate({ name: "materials" })}
            className="postit-note postit-rose tilt-subtle-right h-full min-h-[84px] min-w-0 p-2.5 pt-3.5 flex flex-col justify-between gap-1.5 text-left active:scale-[0.98] transition-transform cursor-pointer"
          >
            <span className="washi-tape washi-rose" aria-hidden="true" />
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-[#2C2621]/8 text-[#2C2621] flex items-center justify-center shrink-0">
                <Package className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#523B40] tabular-nums">
                {metrics?.materialsCount ?? 0}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h4 className="text-[13px] font-bold leading-tight text-[#2C2621] truncate">
                Materiales
              </h4>
              <p className="text-[11px] font-medium text-[#523B40] truncate">
                {metrics?.materialsCount ?? 0} en catálogo
              </p>
            </div>
          </button>

          {/* 7 y 8. Documentos + Actividad compactos */}
          <div className="col-span-2 xl:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
            <button
              type="button"
              data-testid="home-card-documents"
              onClick={() => onNavigate({ name: "documents" })}
              className="paper-sheet min-h-[56px] bg-[#FFFDF7] border border-[#E5DFD2] rounded-2xl p-2.5 pl-7 flex items-center justify-between gap-2 text-left hover:border-[#EA580C] transition-colors active:scale-[0.99] cursor-pointer"
            >
              <div
                className="absolute left-2 top-0 bottom-0 flex flex-col justify-around py-2 pointer-events-none"
                aria-hidden="true"
              >
                <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
                <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
              </div>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-[#CBE4F9] text-[#143552] flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <h4 className="text-[13px] font-bold text-[#2C2621] truncate">
                    Documentos
                  </h4>
                  <p className="text-[11px] text-[#6B6860] truncate">
                    Facturas, presupuestos, actas y tickets
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-mono text-[11px] font-semibold text-[#143552] bg-[#CBE4F9]/80 border border-[#4B7094]/20 px-2 py-0.5 rounded-full tabular-nums">
                  {metrics?.documentsCount ?? 0}
                </span>
                <ChevronRight className="w-4 h-4 text-[#6B6860]" aria-hidden="true" />
              </div>
            </button>

            <button
              type="button"
              data-testid="home-card-activity"
              onClick={() => onNavigate({ name: "activity" })}
              className="paper-sheet min-h-[56px] bg-[#FFFDF7] border border-[#E5DFD2] rounded-2xl p-2.5 pl-7 flex items-center justify-between gap-2 text-left hover:border-[#EA580C] transition-colors active:scale-[0.99] cursor-pointer"
            >
              <div
                className="absolute left-2 top-0 bottom-0 flex flex-col justify-around py-2 pointer-events-none"
                aria-hidden="true"
              >
                <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
                <span className="w-2 h-2 rounded-full paper-hole border shadow-inner" />
              </div>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-[#FAD2D8] text-[#523B40] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <h4 className="text-[13px] font-bold text-[#2C2621] truncate">
                    Actividad
                  </h4>
                  <p className="text-[11px] text-[#6B6860] truncate">
                    {metrics?.tracesCount ?? 0} registros · Auditoría local
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-mono text-[11px] font-semibold text-[#523B40] bg-[#FAD2D8]/80 border border-[#523B40]/15 px-2 py-0.5 rounded-full tabular-nums">
                  +{metrics?.tracesCount ?? 0}
                </span>
                <ChevronRight className="w-4 h-4 text-[#6B6860]" aria-hidden="true" />
              </div>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
