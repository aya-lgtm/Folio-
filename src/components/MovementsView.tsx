import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download, Search, SlidersHorizontal } from 'lucide-react';
import { MovementType, StockMovement } from '../types/bookstore';
import { exportToCsv, formatDateTime } from '../lib/formatters';

interface MovementsViewProps {
  movements: StockMovement[];
  loading: boolean;
}

export function MovementsView({ movements, loading }: MovementsViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (!q) return true;
      return (
        m.bookTitle.toLowerCase().includes(q) ||
        m.reference.toLowerCase().includes(q) ||
        (m.reason && m.reason.toLowerCase().includes(q))
      );
    });
  }, [movements, search, typeFilter]);

  function handleExportCsv() {
    exportToCsv(
      'mouvements-stock.csv',
      ['Date', 'Référence', 'Type', 'Article', 'Variation', 'Solde après', 'Motif'],
      filtered.map((m) => [
        formatDateTime(m.createdAt),
        m.reference,
        m.type === 'purchase' ? 'Achat' : m.type === 'sale' ? 'Vente' : 'Ajustement',
        m.bookTitle,
        m.quantityDelta,
        m.stockAfter,
        m.reason || '',
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Mouvements de stock
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Journal chronologique des entrées fournisseurs, sorties caisse et ajustements d&apos;inventaire.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exporter CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par article, référence ou motif…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(
            [
              { id: 'all', label: 'Tous' },
              { id: 'purchase', label: 'Achats' },
              { id: 'sale', label: 'Ventes' },
              { id: 'adjustment', label: 'Ajustements' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTypeFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                typeFilter === f.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Aucun mouvement enregistré pour ces critères.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Référence</th>
                  <th className="py-3 px-4">Article</th>
                  <th className="py-3 px-4">Motif</th>
                  <th className="py-3 px-4 text-right">Variation</th>
                  <th className="py-3 px-4 text-right">Stock après</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((mov) => {
                  const isIn = mov.quantityDelta > 0;
                  const typeLabel =
                    mov.type === 'purchase'
                      ? 'Achat fournisseur'
                      : mov.type === 'sale'
                        ? 'Vente comptoir'
                        : 'Ajustement';

                  return (
                    <tr key={mov.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(mov.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {mov.type === 'purchase' ? (
                            <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
                          ) : mov.type === 'sale' ? (
                            <ArrowUpRight className="w-3.5 h-3.5 text-blue-700" />
                          ) : (
                            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>{typeLabel}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {mov.reference}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 max-w-[240px] truncate">
                        {mov.bookTitle}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 max-w-[240px] truncate">
                        {mov.reason || '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold whitespace-nowrap ${
                          isIn ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {isIn ? `+${mov.quantityDelta}` : mov.quantityDelta}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {mov.stockAfter}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
