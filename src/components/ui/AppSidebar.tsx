import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  GraduationCap,
  Upload,
  X,
} from 'lucide-react';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface SidebarNavGroup<T extends string = string> {
  id: string;
  label: string;
  items: SidebarNavItem<T>[];
}

interface AppSidebarProps<T extends string> {
  groups: SidebarNavGroup<T>[];
  activeTab: T;
  onSelectTab: (id: T) => void;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  totalQuestions: number;
  totalExams: number;
  onExportBackup: () => void;
  onRestoreBackup: (e: React.ChangeEvent<HTMLInputElement>) => void;
  backupStatus: { type: 'ok' | 'error'; message: string } | null;
}

export function AppSidebar<T extends string>({
  groups,
  activeTab,
  onSelectTab,
  collapsed,
  mobileOpen,
  onCloseMobile,
  totalQuestions,
  totalExams,
  onExportBackup,
  onRestoreBackup,
  backupStatus,
}: AppSidebarProps<T>) {
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[var(--nav-border)] bg-[var(--nav-bg)] text-[var(--nav-text)] transition-[transform,width] duration-200 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-[272px] lg:w-[76px]' : 'w-[272px]'}`}
        aria-label="Navegação principal"
      >
        {/* Omnix-inspired Brand Lockup */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[var(--nav-border)] ${
            collapsed
              ? 'justify-between px-4 lg:justify-center lg:px-2'
              : 'justify-between px-5'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#8A73F5] to-[#7156E8] text-white shadow-sm"
              aria-hidden="true"
            >
              <GraduationCap className="h-4.5 w-4.5" />
            </span>
            <div className={collapsed ? 'lg:hidden' : 'min-w-0'}>
              <span className="block truncate font-display text-sm font-bold tracking-tight text-white">
                Central de Provas
              </span>
              <span className="block truncate text-[11px] font-medium text-[var(--nav-muted)]">
                Estudos Petrobras &amp; Transpetro
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu de navegação"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--nav-muted)] transition-colors hover:bg-[var(--nav-hover)] hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Grouped Vertical Navigation */}
        <nav
          className="flex-1 space-y-5 overflow-y-auto px-3 py-5"
          aria-label="Módulos de estudos"
        >
          {groups.map((group) => (
            <div key={group.id}>
              <div
                className={`mb-2 px-3 text-[10.5px] font-bold tracking-[0.09em] uppercase text-[var(--nav-muted)] ${
                  collapsed ? 'lg:sr-only' : ''
                }`}
              >
                {group.label}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={item.label}
                      title={collapsed ? item.label : undefined}
                      onClick={() => {
                        onSelectTab(item.id);
                        onCloseMobile();
                      }}
                      className={`group relative flex min-h-[44px] lg:min-h-[38px] w-full items-center rounded-xl text-left text-[13px] transition-all duration-150 ${
                        collapsed
                          ? 'gap-2.5 px-3 lg:justify-center lg:px-0'
                          : 'gap-2.5 px-3'
                      } ${
                        isActive
                          ? 'bg-[var(--brand-primary)] font-semibold text-white shadow-[0_6px_18px_-6px_rgba(113,86,232,0.7)]'
                          : 'font-medium text-[var(--nav-text)]/85 hover:bg-[var(--nav-hover)] hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          isActive
                            ? 'text-white'
                            : 'text-[var(--nav-muted)] group-hover:text-white'
                        }`}
                      />
                      <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Personal Study Base & Local Backup Footer (No commercial widgets) */}
        <div className="border-t border-[var(--nav-border)] bg-[var(--nav-surface)] p-3.5 text-xs">
          <div className={collapsed ? 'lg:hidden' : ''}>
            <div className="text-[11px] font-semibold tracking-wide text-white">
              Acervo Pessoal
            </div>
            <div className="mt-1 font-mono text-xs font-medium text-[#A594F9] tabular-nums">
              {totalQuestions} questões · {totalExams} provas
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nav-muted)]">
              Petrobras, Transpetro e ANSA
            </div>
          </div>

          <div
            className={`grid gap-2 ${
              collapsed ? 'mt-3 grid-cols-2 lg:mt-0 lg:grid-cols-1' : 'mt-3 grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={onExportBackup}
              title="Exportar backup JSON"
              aria-label="Exportar backup JSON"
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-semibold text-[var(--nav-text)] transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className={collapsed ? 'lg:hidden' : ''}>Backup JSON</span>
            </button>
            <label
              title="Restaurar backup JSON"
              className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-semibold text-[var(--nav-text)] transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap focus-within:outline-2 focus-within:outline-[#8A73F5] focus-within:outline-offset-2"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className={collapsed ? 'lg:hidden' : ''}>Restaurar</span>
              <input
                type="file"
                accept="application/json,.json"
                aria-label="Restaurar backup JSON"
                onChange={onRestoreBackup}
                className="sr-only"
              />
            </label>
          </div>

          {backupStatus && (
            <div
              role="status"
              className={`mt-2.5 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs leading-snug ${
                collapsed ? 'lg:hidden' : ''
              } ${
                backupStatus.type === 'error'
                  ? 'border-red-400/40 bg-red-950/60 text-red-100'
                  : 'border-emerald-400/40 bg-emerald-950/60 text-emerald-100'
              }`}
            >
              {backupStatus.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{backupStatus.message}</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
