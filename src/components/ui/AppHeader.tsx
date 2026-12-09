import React, { useState } from 'react';
import {
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from 'lucide-react';

interface AppHeaderProps {
  groupLabel: string;
  pageLabel: string;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenMobileMenu: () => void;
  onQuickSearch: (query: string) => void;
  onOpenAddExam: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  groupLabel,
  pageLabel,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenMobileMenu,
  onQuickSearch,
  onOpenAddExam,
}) => {
  const [searchValue, setSearchValue] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchValue.trim();
    if (!trimmed) return;
    onQuickSearch(trimmed);
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir navegação"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={
            sidebarCollapsed
              ? 'Expandir painel lateral'
              : 'Recolher painel lateral'
          }
          title={
            sidebarCollapsed
              ? 'Expandir painel lateral'
              : 'Recolher painel lateral'
          }
          className="hidden h-9 w-9 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] lg:inline-flex"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4.5 w-4.5" />
          ) : (
            <PanelLeftClose className="h-4.5 w-4.5" />
          )}
        </button>

        <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
          <span className="hidden text-[var(--text-muted)] sm:inline whitespace-nowrap">
            {groupLabel}
          </span>
          <span
            className="hidden text-[var(--border-strong)] sm:inline"
            aria-hidden="true"
          >
            /
          </span>
          <span className="truncate font-semibold text-[var(--text-primary)] whitespace-nowrap">
            {pageLabel}
          </span>
        </div>
      </div>

      {/* Omnix-inspired Integrated Quick Study Search + Primary CTA */}
      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
        <form
          onSubmit={handleSubmit}
          className="relative hidden md:block"
          role="search"
          aria-label="Busca rápida no banco de questões"
        >
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder="Buscar tema, questão ou edital..."
            aria-label="Buscar tema, questão ou edital"
            className="h-9 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all focus:w-72 focus:border-[var(--brand-primary)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/15"
          />
        </form>

        <button
          type="button"
          onClick={onOpenAddExam}
          className="ui-btn-primary shrink-0"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Adicionar prova</span>
        </button>
      </div>
    </header>
  );
};
