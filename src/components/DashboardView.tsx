import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookPlus,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Book, NavTab, PurchaseOrder, Sale, StockMovement } from '../types/bookstore';
import { formatCurrency, formatDateTime, formatInt } from '../lib/formatters';
import { resolveBookPhoto } from '../lib/imageUtils';
import { ArticleThumbnail } from './ArticleThumbnail';

interface DashboardViewProps {
  books: Book[];
  bookPhotos: Record<string, string>;
  purchases: PurchaseOrder[];
  sales: Sale[];
  movements: StockMovement[];
  loading: boolean;
  onNavigate: (tab: NavTab) => void;
  onQuickRestock: (book: Book) => void;
  onSeedDemoData: () => Promise<void>;
  seeding: boolean;
}

export function DashboardView({
  books,
  bookPhotos,
  purchases,
  sales,
  movements,
  loading,
  onNavigate,
  onQuickRestock,
  onSeedDemoData,
  seeding,
}: DashboardViewProps) {
  const [chartRange, setChartRange] = useState<7 | 14 | 30>(14);
  const [chartMode, setChartMode] = useState<'sales' | 'purchases'>('sales');

  const metrics = useMemo(() => {
    const totalUnits = books.reduce((sum, b) => sum + b.stockQty, 0);
    const stockCostValue = books.reduce((sum, b) => sum + b.stockQty * b.purchasePrice, 0);
    const stockRetailValue = books.reduce((sum, b) => sum + b.stockQty * b.salePrice, 0);

    const completedSales = sales.filter((s) => s.status === 'completed');
    const totalRevenue = completedSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalSaleCost = completedSales.reduce((sum, s) => sum + s.totalCost, 0);
    const grossMargin = totalRevenue - totalSaleCost;
    const marginPercent = totalRevenue > 0 ? (grossMargin / totalRevenue) * 100 : 0;

    const receivedPurchases = purchases.filter((p) => p.status === 'received');
    const pendingPurchases = purchases.filter((p) => p.status === 'ordered');
    const totalPurchasesAmount = receivedPurchases.reduce((sum, p) => sum + p.totalAmount, 0);
    const pendingPurchasesAmount = pendingPurchases.reduce((sum, p) => sum + p.totalAmount, 0);

    const lowStockBooks = books
      .filter((b) => b.stockQty <= b.minStock)
      .sort((a, b) => a.stockQty - b.stockQty || a.title.localeCompare(b.title, 'fr'));
    const outOfStockBooks = lowStockBooks.filter((b) => b.stockQty === 0);
    const nearOutBooks = lowStockBooks.filter((b) => b.stockQty > 0);
    const outOfStockCount = outOfStockBooks.length;

    return {
      totalUnits,
      stockCostValue,
      stockRetailValue,
      totalRevenue,
      grossMargin,
      marginPercent,
      completedSalesCount: completedSales.length,
      totalPurchasesAmount,
      pendingPurchasesCount: pendingPurchases.length,
      pendingPurchasesAmount,
      lowStockBooks,
      outOfStockBooks,
      nearOutBooks,
      outOfStockCount,
    };
  }, [books, purchases, sales]);

  // Build daily revenue (DH), sales count, units sold, and purchases series for Recharts
  const dailySeries = useMemo(() => {
    const days: Array<{
      key: string;
      label: string;
      fullDate: string;
      revenue: number;
      salesCount: number;
      unitsSold: number;
      purchases: number;
    }> = [];
    const now = new Date();
    for (let i = chartRange - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label =
        chartRange <= 7
          ? d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })
          : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      const fullDate = d.toLocaleDateString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      days.push({
        key,
        label,
        fullDate,
        revenue: 0,
        salesCount: 0,
        unitsSold: 0,
        purchases: 0,
      });
    }

    const byKey = new Map(days.map((d) => [d.key, d]));

    for (const s of sales) {
      if (s.status !== 'completed' || !s.createdAt?.toDate) continue;
      const dt = s.createdAt.toDate();
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const bucket = byKey.get(k);
      if (bucket) {
        bucket.revenue = Number((bucket.revenue + s.totalAmount).toFixed(2));
        bucket.salesCount += 1;
        bucket.unitsSold += s.itemCount || 0;
      }
    }

    for (const p of purchases) {
      if (p.status === 'cancelled' || !p.createdAt?.toDate) continue;
      const dt = p.createdAt.toDate();
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const bucket = byKey.get(k);
      if (bucket) {
        bucket.purchases = Number((bucket.purchases + p.totalAmount).toFixed(2));
      }
    }

    const periodRevenue = days.reduce((sum, d) => sum + d.revenue, 0);
    const periodSalesCount = days.reduce((sum, d) => sum + d.salesCount, 0);
    const periodPurchases = days.reduce((sum, d) => sum + d.purchases, 0);

    return { days, periodRevenue, periodSalesCount, periodPurchases };
  }, [sales, purchases, chartRange]);

  // Stock value by category
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { units: number; value: number; titles: number }>();
    for (const b of books) {
      const curr = map.get(b.category) ?? { units: 0, value: 0, titles: 0 };
      curr.units += b.stockQty;
      curr.value += b.stockQty * b.purchasePrice;
      curr.titles += 1;
      map.set(b.category, curr);
    }
    const list = Array.from(map.entries())
      .map(([category, stats]) => ({ category, ...stats }))
      .sort((a, b) => b.value - a.value);
    const totalVal = list.reduce((s, i) => s + i.value, 0) || 1;
    return { list, totalVal };
  }, [books]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (books.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 max-w-2xl mx-auto mt-6">
        <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
          Votre librairie &amp; papeterie est prête à démarrer
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Commencez par ajouter vos premiers articles (cahiers, stylos, fournitures scolaires, livres) et fournisseurs, ou chargez un catalogue d&apos;exemple en DH pour tester immédiatement les achats, les ventes et les alertes de stock.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <BookPlus className="w-4 h-4" />
            <span>Ajouter un premier article</span>
          </button>
          <button
            type="button"
            onClick={onSeedDemoData}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>{seeding ? 'Chargement…' : 'Charger un catalogue exemple'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Tableau de bord
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Synthèse du stock en rayon, des achats fournisseurs et de l&apos;activité comptoir en DH.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Ouvrir la caisse</span>
          </button>
        </div>
      </div>

      {/* Alerte stock : ruptures en premier, puis articles proches de la rupture */}
      {metrics.lowStockBooks.length > 0 && (
        <section
          role="alert"
          className={`rounded-xl border overflow-hidden ${
            metrics.outOfStockBooks.length > 0
              ? 'border-red-200 bg-red-50'
              : 'border-amber-200 bg-amber-50'
          }`}
        >
          <div className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  metrics.outOfStockBooks.length > 0 ? 'text-red-700' : 'text-amber-700'
                }`}
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Alerte stock :{' '}
                {metrics.outOfStockBooks.length > 0 && (
                  <span className="text-red-700">
                    {metrics.outOfStockBooks.length} en rupture
                  </span>
                )}
                {metrics.outOfStockBooks.length > 0 && metrics.nearOutBooks.length > 0 && ' · '}
                {metrics.nearOutBooks.length > 0 && (
                  <span className="text-amber-700">
                    {metrics.nearOutBooks.length} proche{metrics.nearOutBooks.length > 1 ? 's' : ''} de la rupture
                  </span>
                )}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              Voir le catalogue
            </button>
          </div>
          <div className="bg-white/70 border-t border-slate-200 divide-y divide-slate-200 max-h-72 overflow-y-auto">
            {[...metrics.outOfStockBooks, ...metrics.nearOutBooks].map((book) => {
              const out = book.stockQty === 0;
              return (
                <div
                  key={book.id}
                  className="px-5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        out ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {out ? 'RUPTURE' : 'PROCHE'}
                    </span>
                    <p className="text-sm font-medium text-slate-900 truncate">{book.title}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <p
                      className={`text-xs font-mono tabular-nums font-semibold ${
                        out ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {out ? '0 en stock' : `${book.stockQty} restant${book.stockQty > 1 ? 's' : ''}`}
                      <span className="text-slate-400 font-normal"> · seuil {book.minStock}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => onQuickRestock(book)}
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Réapprovisionner
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Valeur du stock (achat)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {formatCurrency(metrics.stockCostValue)}
          </p>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            {formatInt(metrics.totalUnits)} unités · {formatInt(books.length)} références
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Chiffre d&apos;affaires ventes</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {formatCurrency(metrics.totalRevenue)}
          </p>
          <p className="text-xs text-emerald-700 font-medium mt-2 tabular-nums">
            Marge {formatCurrency(metrics.grossMargin)} ({metrics.marginPercent.toFixed(1)} %) · {metrics.completedSalesCount} tickets
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Achats réceptionnés</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {formatCurrency(metrics.totalPurchasesAmount)}
          </p>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            {metrics.pendingPurchasesCount} commande{metrics.pendingPurchasesCount > 1 ? 's' : ''} en attente ({formatCurrency(metrics.pendingPurchasesAmount)})
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Alertes réapprovisionnement</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-2 ${
              metrics.lowStockBooks.length > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatInt(metrics.lowStockBooks.length)}
          </p>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            {metrics.outOfStockCount > 0
              ? `${metrics.outOfStockCount} en rupture totale`
              : 'Aucune rupture totale'}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recharts Daily Revenue (DH) & Sales Evolution Chart */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Évolution du chiffre d&apos;affaires &amp; des ventes (DH)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {formatCurrency(dailySeries.periodRevenue)} · {formatInt(dailySeries.periodSalesCount)}{' '}
                vente{dailySeries.periodSalesCount > 1 ? 's' : ''} sur {chartRange} jours
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setChartMode('sales')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    chartMode === 'sales'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CA &amp; Ventes
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('purchases')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    chartMode === 'purchases'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CA &amp; Achats
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {([7, 14, 30] as const).map((daysCount) => (
                  <button
                    key={daysCount}
                    type="button"
                    onClick={() => setChartRange(daysCount)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      chartRange === daysCount
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {daysCount} j
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-slate-600 mb-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 inline-block" />
              Chiffre d&apos;affaires (DH)
            </span>
            {chartMode === 'sales' ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                Ventes / jour (tickets)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
                Achats (DH)
              </span>
            )}
          </div>

          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart
                data={dailySeries.days}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="folioRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#e2e8f0' }}
                  minTickGap={16}
                />
                <YAxis
                  yAxisId="dh"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  width={68}
                  tickFormatter={(val: number) => `${formatInt(val)} DH`}
                />
                {chartMode === 'sales' && (
                  <YAxis
                    yAxisId="count"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#059669' }}
                    tickLine={false}
                    axisLine={false}
                    width={32}
                  />
                )}
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0]?.payload as (typeof dailySeries.days)[number];
                    if (!item) return null;
                    return (
                      <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-sm text-xs space-y-1.5">
                        <p className="font-semibold text-slate-900 capitalize">{item.fullDate}</p>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-600">Chiffre d&apos;affaires</span>
                          <span className="font-semibold text-blue-700">
                            {formatCurrency(item.revenue)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-600">Ventes réalisées</span>
                          <span className="font-semibold text-emerald-700">
                            {formatInt(item.salesCount)} ({formatInt(item.unitsSold)} art.)
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums border-t border-slate-100 pt-1">
                          <span className="text-slate-500">Achats du jour</span>
                          <span className="text-slate-700">{formatCurrency(item.purchases)}</span>
                        </div>
                      </div>
                    );
                  }}
                />
                {chartMode === 'sales' ? (
                  <Bar
                    yAxisId="count"
                    dataKey="salesCount"
                    name="Ventes"
                    fill="#10b981"
                    fillOpacity={0.28}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                ) : (
                  <Bar
                    yAxisId="dh"
                    dataKey="purchases"
                    name="Achats (DH)"
                    fill="#cbd5e1"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                )}
                <Area
                  yAxisId="dh"
                  type="monotone"
                  dataKey="revenue"
                  name="Chiffre d'affaires (DH)"
                  stroke="#1d4ed8"
                  strokeWidth={2.25}
                  fill="url(#folioRevenueGrad)"
                  activeDot={{ r: 4, fill: '#1d4ed8', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Stock Breakdown by Category */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Répartition par rayon</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Valorisation du stock au prix d&apos;achat
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              Voir tout
            </button>
          </div>

          <div className="space-y-3.5">
            {categoryBreakdown.list.slice(0, 6).map((cat) => {
              const pct = Math.round((cat.value / categoryBreakdown.totalVal) * 100);
              return (
                <div key={cat.category} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0">
                      {formatCurrency(cat.value)} · {formatInt(cat.units)} u.
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-700 rounded-full"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Bottom Row: Low Stock Priority & Recent Movements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900">
                Articles à réapprovisionner
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {metrics.lowStockBooks.length} réf.
            </span>
          </div>

          {metrics.lowStockBooks.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              Tous les articles du catalogue sont au-dessus de leur seuil d&apos;alerte.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {metrics.lowStockBooks.slice(0, 6).map((book) => (
                <div
                  key={book.id}
                  className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ArticleThumbnail
                      src={resolveBookPhoto(book, bookPhotos)}
                      alt={book.title}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{book.title}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {book.author} · <span className="font-mono">{book.isbn}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <p
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          book.stockQty === 0 ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {book.stockQty === 0 ? 'Rupture (0)' : `${book.stockQty} en stock`}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Seuil : {book.minStock}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQuickRestock(book)}
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Réapprovisionner
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Derniers mouvements</h2>
            <button
              type="button"
              onClick={() => onNavigate('movements')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              Journal complet
            </button>
          </div>

          {movements.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              Aucun mouvement de stock enregistré pour le moment. Enregistrez un achat ou une vente.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {movements.slice(0, 6).map((mov) => {
                const isIn = mov.quantityDelta > 0;
                return (
                  <div
                    key={mov.id}
                    className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                          isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isIn ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {mov.bookTitle}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          <span className="font-mono">{mov.reference}</span> ·{' '}
                          {formatDateTime(mov.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          isIn ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {isIn ? `+${mov.quantityDelta}` : mov.quantityDelta} u.
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Solde : {mov.stockAfter}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
