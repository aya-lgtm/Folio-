import React, { useState } from 'react';
import {
  BookOpen,
  LayoutDashboard,
  Library,
  Truck,
  ShoppingBag,
  History,
  LogOut,
  Menu,
  X,
  Plus,
  Pencil,
  Check,
} from 'lucide-react';
import { NavTab } from '../types/bookstore';

interface SidebarLayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  bookstoreName: string;
  onRenameStore: (newName: string) => Promise<void>;
  userEmail: string;
  userDisplayName: string;
  lowStockCount: number;
  pendingOrdersCount: number;
  onSignOut: () => void;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'inventory', label: 'Catalogue & Stock', icon: Library },
  { id: 'purchases', label: 'Achats & Fournisseurs', icon: Truck },
  { id: 'sales', label: 'Ventes & Caisse', icon: ShoppingBag },
  { id: 'movements', label: 'Mouvements de stock', icon: History },
];

export function SidebarLayout({
  activeTab,
  onSelectTab,
  bookstoreName,
  onRenameStore,
  userEmail,
  userDisplayName,
  lowStockCount,
  pendingOrdersCount,
  onSignOut,
  primaryActionLabel,
  onPrimaryAction,
  children,
}: SidebarLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingStore, setEditingStore] = useState(false);
  const [draftStoreName, setDraftStoreName] = useState(bookstoreName);
  const [savingStore, setSavingStore] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  async function handleSaveStoreName(e: React.FormEvent) {
    e.preventDefault();
    if (!draftStoreName.trim()) return;
    setSavingStore(true);
    try {
      await onRenameStore(draftStoreName.trim());
      setEditingStore(false);
    } finally {
      setSavingStore(false);
    }
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      {/* Brand header */}
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Folio
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          aria-label="Fermer le menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Bookstore name switcher/editor */}
      <div className="px-4 py-4 border-b border-slate-200">
        {editingStore ? (
          <form onSubmit={handleSaveStoreName} className="flex items-center gap-1.5">
            <input
              type="text"
              value={draftStoreName}
              onChange={(e) => setDraftStoreName(e.target.value)}
              maxLength={120}
              autoFocus
              className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
              placeholder="Nom de la librairie"
            />
            <button
              type="submit"
              disabled={savingStore}
              className="p-1.5 bg-blue-700 text-white rounded-md hover:bg-blue-800 shrink-0 cursor-pointer"
              aria-label="Enregistrer le nom"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Librairie &amp; Papeterie</p>
              <p className="text-sm font-semibold text-slate-900 truncate">{bookstoreName}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraftStoreName(bookstoreName);
                setEditingStore(true);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors shrink-0 cursor-pointer"
              title="Renommer la librairie"
              aria-label="Renommer la librairie"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Navigation principale">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const countLabel =
            item.id === 'inventory' && lowStockCount > 0
              ? lowStockCount
              : item.id === 'purchases' && pendingOrdersCount > 0
                ? pendingOrdersCount
                : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {countLabel !== null && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ${
                    item.id === 'inventory' ? 'text-amber-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  {countLabel}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 truncate">{userDisplayName}</p>
          <p className="text-xs text-slate-500 truncate">{userEmail}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 no-print">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary CTA on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 truncate hidden sm:inline">{bookstoreName}</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onPrimaryAction}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{primaryActionLabel}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
