import {
  Activity,
  Briefcase,
  Calculator,
  CalendarDays,
  ChevronRight,
  FolderOpen,
  Home,
  LogOut,
  MessageSquare,
  Package,
  Plus,
  Settings,
  Sliders,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { ChatThreadRecord, LocalAccountRecord } from "../core/contracts/types";
import { isSameRoute, type AppRoute } from "../core/navigation/routes";

interface SharedNavigationProps {
  currentRoute: AppRoute;
  threads: ChatThreadRecord[];
  activeThreadId: string | null;
  activeAccount?: LocalAccountRecord | null;
  onNavigate: (route: AppRoute) => void;
  onSelectThread: (threadId: string) => Promise<void>;
  onCreateThread: () => Promise<void>;
  onRequestDeleteThread?: (thread: ChatThreadRecord) => void;
  onLogout?: () => Promise<void>;
}

interface AppNavigationDrawerProps extends SharedNavigationProps {
  open: boolean;
  onClose: () => void;
}

interface NavigationMenuContentProps extends SharedNavigationProps {
  variant: "drawer" | "sidebar";
  onClose?: () => void;
}

function formatDisplayThreadTitle(title: string): string {
  return title.replace(/\s*\((?:Pausa HITL|Validar Gate \d+)\)/gi, "").trim();
}

const DRAWER_MODULES: Array<{
  id: string;
  label: string;
  shortLabel: string;
  group: "primary" | "tools";
  route: AppRoute;
  icon: typeof Home;
  badge?: string;
}> = [
  { id: "home", label: "Inicio", shortLabel: "Inicio", group: "primary", route: { name: "home" }, icon: Home },
  { id: "chat", label: "Asistente / Chat IA", shortLabel: "Asistente", group: "primary", route: { name: "chat" }, icon: MessageSquare },
  { id: "jobs", label: "Obras", shortLabel: "Obras", group: "primary", route: { name: "jobs" }, icon: Briefcase },
  { id: "calendar", label: "Agenda y Calendario", shortLabel: "Agenda", group: "primary", route: { name: "calendar" }, icon: CalendarDays, badge: "Hoy" },
  { id: "documents", label: "Documentos", shortLabel: "Documentos", group: "primary", route: { name: "documents" }, icon: FolderOpen },
  { id: "clients", label: "Clientes", shortLabel: "Clientes", group: "primary", route: { name: "clients" }, icon: Users },
  { id: "fiscal", label: "Hucha Fiscal", shortLabel: "Hucha Fiscal", group: "tools", route: { name: "fiscal" }, icon: Calculator },
  { id: "pricing", label: "Personalización y Tarifario", shortLabel: "Tarifario", group: "tools", route: { name: "pricing" }, icon: Sliders },
  { id: "materials", label: "Materiales", shortLabel: "Materiales", group: "tools", route: { name: "materials" }, icon: Package },
  { id: "activity", label: "Actividad del asistente", shortLabel: "Actividad", group: "tools", route: { name: "activity" }, icon: Activity },
];

const DRAWER_GROUPS: Array<{ id: "primary" | "tools"; title: string }> = [
  { id: "primary", title: "Principal" },
  { id: "tools", title: "Gestión" },
];

function NavigationMenuContent({
  variant,
  currentRoute,
  threads,
  activeThreadId,
  activeAccount,
  onClose,
  onNavigate,
  onSelectThread,
  onCreateThread,
  onRequestDeleteThread,
  onLogout,
}: NavigationMenuContentProps) {
  const isSidebar = variant === "sidebar";
  const prefix = isSidebar ? "sidebar" : "drawer";

  return (
    <>
      {/* Agujeros decorativos de archivador */}
      <span className="pointer-events-none absolute left-2 top-16 h-2.5 w-2.5 rounded-full paper-hole border" aria-hidden="true" />
      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full paper-hole border" aria-hidden="true" />
      <span className="pointer-events-none absolute left-2 bottom-16 h-2.5 w-2.5 rounded-full paper-hole border" aria-hidden="true" />

      {/* Cabecera del menú */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E5DFD2] px-3 pl-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icons/brand-icon.png"
            alt="Logo Gestor Autónomo"
            className="h-9 w-9 rounded-2xl bg-[#FAF9F5] border border-[#E5DFD2] p-1 object-contain shrink-0 shadow-xs"
          />
          <div className="min-w-0">
            <div className="truncate text-[15px] leading-[20px] font-semibold text-[#2C2621]">
              Gestor Autónomo
            </div>
            <div className="truncate text-[11px] leading-[14px] font-semibold text-[#1B3A24]">
              100% Local · Sin nube
            </div>
          </div>
        </div>
        {!isSidebar && onClose && (
          <button
            type="button"
            data-testid="drawer-close-btn"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Contenido scrollable: Módulos + Conversaciones */}
      <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar">
        <nav
          aria-label="Módulos de la aplicación"
          className={`border-b border-[#E5DFD2] ${
            isSidebar ? "p-3 pl-5 space-y-1" : "p-2.5 pl-4 space-y-2.5"
          }`}
        >
          {isSidebar
            ? DRAWER_MODULES.map((item) => {
                const Icon = item.icon;
                const isActive =
                  isSameRoute(currentRoute, item.route) ||
                  (item.id === "clients" && currentRoute.name === "client_detail") ||
                  (item.id === "documents" &&
                    (currentRoute.name === "documents" ||
                      currentRoute.name === "documents_folder" ||
                      currentRoute.name === "quotes" ||
                      currentRoute.name === "quote_detail" ||
                      currentRoute.name === "actas" ||
                      currentRoute.name === "acta_detail")) ||
                  (item.id === "fiscal" &&
                    (currentRoute.name === "invoice_detail" ||
                      currentRoute.name === "ticket_detail"));
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`${prefix}-nav-${item.id}`}
                    onClick={() => {
                      onNavigate(item.route);
                      onClose?.();
                    }}
                    className={`flex min-h-[44px] max-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl px-3 text-left text-[14px] transition-colors cursor-pointer ${
                      isActive
                        ? "postit-peach border border-[#EA580C]/30 text-[#4A2500] font-semibold shadow-xs"
                        : "text-[#2C2621] hover:bg-[#EFECE4] font-normal"
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`h-5 w-5 shrink-0 ${
                          isActive ? "text-[#4A2500]" : "text-[#6B6860]"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="shrink-0 rounded-full status-cobalt px-2 py-0.5 text-[11px] font-semibold">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })
            : DRAWER_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-1.5">
                  <div className="px-0.5 text-[10px] font-bold uppercase tracking-wider text-[#6B6860]">
                    {grp.title}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DRAWER_MODULES.filter((m) => m.group === grp.id).map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        isSameRoute(currentRoute, item.route) ||
                        (item.id === "clients" && currentRoute.name === "client_detail") ||
                        (item.id === "documents" &&
                          (currentRoute.name === "documents" ||
                            currentRoute.name === "documents_folder" ||
                            currentRoute.name === "quotes" ||
                            currentRoute.name === "quote_detail" ||
                            currentRoute.name === "actas" ||
                            currentRoute.name === "acta_detail")) ||
                        (item.id === "fiscal" &&
                          (currentRoute.name === "invoice_detail" ||
                            currentRoute.name === "ticket_detail"));
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-testid={`${prefix}-nav-${item.id}`}
                          onClick={() => {
                            onNavigate(item.route);
                            onClose?.();
                          }}
                          className={`flex min-h-[44px] max-h-[48px] min-w-0 items-center gap-2 rounded-xl px-2.5 text-left text-[12px] transition-colors cursor-pointer ${
                            isActive
                              ? "postit-peach border border-[#EA580C]/30 text-[#4A2500] font-semibold shadow-xs"
                              : "border border-[#E5DFD2]/70 bg-[#FFFDF7]/75 text-[#2C2621] hover:bg-[#EFECE4] font-medium"
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? "text-[#4A2500]" : "text-[#6B6860]"
                            }`}
                          />
                          <span className="truncate">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
        </nav>

        {/* Conversaciones (Hilos e Inboxes) */}
        <div className={isSidebar ? "p-3 pl-5 space-y-2.5" : "p-2.5 pl-4 space-y-2"}>
          <div className="flex items-center justify-between px-1">
            <span className="text-[12px] font-semibold text-[#6B6860]">
              Conversaciones ({threads.length})
            </span>
          </div>

          <button
            type="button"
            data-testid={`${prefix}-new-thread-btn`}
            onClick={() => void onCreateThread()}
            className="flex min-h-[44px] max-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#4B7094] px-3 text-[13px] font-semibold text-[#FFFDF9] hover:bg-[#3F6080] shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Nueva conversación</span>
          </button>

          <div className="space-y-2">
            {threads.map((thr) => {
              const isActive = thr.thread_id === activeThreadId && currentRoute.name === "chat";
              const statusLabel =
                thr.status === "interrupted"
                  ? "Por confirmar"
                  : thr.status === "running"
                    ? "Procesando..."
                    : thr.status === "error"
                      ? "Con incidencia"
                      : "Hilo";
              return (
                <div
                  key={thr.thread_id}
                  className={`flex items-center gap-1.5 rounded-2xl border transition-colors ${
                    thr.status === "interrupted"
                      ? "postit-note postit-yellow tilt-subtle-left border-[#E6B84C]/50"
                      : isActive
                        ? "border-[#EA580C]/50 bg-[#FFD6B0]/85"
                        : "border-transparent bg-[#FFFDF7]/90 hover:bg-[#F5F1E6]"
                  }`}
                >
                  <button
                    type="button"
                    data-testid={
                      isSidebar
                        ? `sidebar-thread-item-${thr.thread_id}`
                        : `thread-item-${thr.thread_id}`
                    }
                    onClick={() => void onSelectThread(thr.thread_id)}
                    className="min-w-0 flex-1 p-2.5 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-[#2C2621]">
                        {formatDisplayThreadTitle(thr.title)}
                      </span>
                      {thr.status === "interrupted" && (
                        <span className="shrink-0 rounded-full status-tangerine px-2 py-0.5 text-[10px] font-semibold">
                          Pendiente
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] font-semibold text-[#6B6860]">
                      <span className={thr.status === "interrupted" ? "text-[#3E3300]" : ""}>
                        {statusLabel}
                      </span>
                      <span>{thr.active_job_id ? "Con obra vinculada" : "General"}</span>
                    </div>
                  </button>
                  {onRequestDeleteThread && (
                    <button
                      type="button"
                      data-testid={`${prefix}-delete-thread-${thr.thread_id}`}
                      aria-label={`Eliminar conversación ${formatDisplayThreadTitle(thr.title)}`}
                      title="Eliminar conversación"
                      disabled={thr.status === "running"}
                      onClick={() => onRequestDeleteThread(thr)}
                      className="mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FAD2D8]/55 text-[#DC2626] hover:bg-[#FAD2D8] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
            {threads.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7]/80 p-3 text-center text-[12px] text-[#6B6860]">
                Sin conversaciones recientes.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Ajustes y cuenta anclados al final del menú lateral */}
      <div className={`mt-auto shrink-0 border-t border-[#E2DDD0] nav-cream space-y-1.5 ${isSidebar ? "p-3 pl-5" : "p-2.5 pl-4"}`}>
        {activeAccount && (
          <div className="flex items-center justify-between gap-2 px-2 py-0.5">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-semibold text-[#2C2621]">
                {activeAccount.display_name}
              </div>
              <div className="truncate text-[10px] text-[#6B6860]">
                {activeAccount.email}
              </div>
            </div>
          </div>
        )}
        {isSidebar ? (
          <>
            <button
              type="button"
              data-testid={`${prefix}-nav-settings`}
              onClick={() => {
                onNavigate({ name: "settings", section: "general" });
                onClose?.();
              }}
              className={`flex min-h-[44px] max-h-[48px] w-full items-center justify-between rounded-2xl px-3 text-[14px] font-semibold transition-colors cursor-pointer ${
                currentRoute.name === "settings"
                  ? "bg-[#FFD6B0] text-[#4A2500]"
                  : "text-[#2C2621] hover:bg-[#EFECE4]"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Settings className="h-5 w-5 shrink-0 text-[#6B6860]" aria-hidden="true" />
                <span className="truncate">Ajustes y datos fiscales</span>
              </span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#6B6860]" aria-hidden="true" />
            </button>
            {onLogout && (
              <button
                type="button"
                data-testid={`${prefix}-logout-btn`}
                onClick={() => {
                  onClose?.();
                  void onLogout();
                }}
                className="flex min-h-[44px] max-h-[48px] w-full items-center gap-3 rounded-2xl px-3 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FAD2D8]/70 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Cerrar sesión</span>
              </button>
            )}
          </>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid={`${prefix}-nav-settings`}
              onClick={() => {
                onNavigate({ name: "settings", section: "general" });
                onClose?.();
              }}
              className={`flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-between rounded-xl px-3 text-[13px] font-semibold transition-colors cursor-pointer ${
                currentRoute.name === "settings"
                  ? "bg-[#FFD6B0] text-[#4A2500]"
                  : "border border-[#E5DFD2] bg-[#FFFDF7] text-[#2C2621] hover:bg-[#EFECE4]"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Settings className="h-4 w-4 shrink-0 text-[#6B6860]" aria-hidden="true" />
                <span className="truncate">Ajustes</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6B6860]" aria-hidden="true" />
            </button>
            {onLogout && (
              <button
                type="button"
                data-testid={`${prefix}-logout-btn`}
                aria-label="Cerrar sesión"
                onClick={() => {
                  onClose?.();
                  void onLogout();
                }}
                className="flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/25 bg-[#FFFDF7] px-3 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FAD2D8]/70 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Salir</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export function AppDesktopSidebar(props: SharedNavigationProps) {
  return (
    <aside
      data-testid="desktop-navigation-sidebar"
      aria-label="Menú principal y conversaciones"
      className="relative hidden md:flex md:w-64 lg:w-[272px] shrink-0 h-full flex-col ruled-notebook border-r border-[#E5DFD2] bg-[#FFFDF7] overflow-hidden pl-3"
    >
      <NavigationMenuContent variant="sidebar" {...props} />
    </aside>
  );
}

export function AppNavigationDrawer({
  open,
  onClose,
  ...sharedProps
}: AppNavigationDrawerProps) {
  if (!open) return null;

  return (
    <div
      data-testid="app-navigation-drawer"
      className="fixed inset-0 z-50 flex md:hidden bg-[#4B7094]/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Menú principal y conversaciones"
    >
      <aside className="relative flex h-full w-[312px] max-w-[85vw] flex-col ruled-notebook border-r border-[#E5DFD2] bg-[#FFFDF7] shadow-2xl overflow-hidden pl-3">
        <NavigationMenuContent variant="drawer" onClose={onClose} {...sharedProps} />
      </aside>

      <div className="flex-1" onClick={onClose} aria-hidden="true" />
    </div>
  );
}
