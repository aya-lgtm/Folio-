import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Book,
  FIELD_LIMITS,
  PAYMENT_METHODS,
  PaymentMethod,
  Sale,
  SaleCartLine,
  SaleItem,
} from '../types/bookstore';
import {
  exportToCsv,
  formatCurrency,
  formatDateTime,
  formatInt,
  roundMoney,
} from '../lib/formatters';
import { createSale, getSaleItems, refundSale } from '../services/bookstoreService';
import { resolveBookPhoto } from '../lib/imageUtils';
import { ArticleThumbnail } from './ArticleThumbnail';

interface SalesViewProps {
  uid: string;
  books: Book[];
  bookPhotos: Record<string, string>;
  sales: Sale[];
  bookstoreName: string;
  loading: boolean;
  preselectedSellBook: Book | null;
  onClearPreselectedBook: () => void;
}

export function SalesView({
  uid,
  books,
  bookPhotos,
  sales,
  bookstoreName,
  loading,
  preselectedSellBook,
  onClearPreselectedBook,
}: SalesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<SaleCartLine[]>([]);
  const [customerName, setCustomerName] = useState('Client comptoir');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Carte bancaire');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<string | null>(null);
  const [submittingSale, setSubmittingSale] = useState(false);

  // History & Receipt Inspection
  const [historyFilter, setHistoryFilter] = useState<'all' | 'completed' | 'refunded'>('all');
  const [inspectSale, setInspectSale] = useState<Sale | null>(null);
  const [inspectItems, setInspectItems] = useState<SaleItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [refundTarget, setRefundTarget] = useState<Sale | null>(null);
  const [refunding, setRefunding] = useState(false);

  // Sync quick sell trigger from Inventory
  const [lastPreselectedId, setLastPreselectedId] = useState<string | null>(null);
  if (preselectedSellBook && preselectedSellBook.id !== lastPreselectedId) {
    setLastPreselectedId(preselectedSellBook.id);
    if (preselectedSellBook.stockQty > 0) {
      setCart((prev) => {
        const existing = prev.find((l) => l.bookId === preselectedSellBook.id);
        if (existing) return prev;
        return [
          ...prev,
          {
            bookId: preselectedSellBook.id,
            bookTitle: preselectedSellBook.title,
            isbn: preselectedSellBook.isbn,
            quantity: 1,
            unitPrice: preselectedSellBook.salePrice,
            unitCost: preselectedSellBook.purchasePrice,
            maxStock: preselectedSellBook.stockQty,
          },
        ];
      });
    }
    onClearPreselectedBook();
  }

  const availableBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books
      .filter((b) => {
        if (!q) return true;
        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.isbn.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [books, searchQuery]);

  const totals = useMemo(() => {
    const subtotal = roundMoney(cart.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
    const discount = Math.max(0, Math.min(100, discountPercent || 0));
    const finalTotal = roundMoney(subtotal * (1 - discount / 100));
    const itemCount = cart.reduce((s, l) => s + l.quantity, 0);
    return { subtotal, discount, finalTotal, itemCount };
  }, [cart, discountPercent]);

  const filteredSales = useMemo(() => {
    return sales.filter((s) => (historyFilter === 'all' ? true : s.status === historyFilter));
  }, [sales, historyFilter]);

  function addBookToCart(book: Book) {
    setCheckoutError(null);
    setLastReceipt(null);
    if (book.stockQty <= 0) {
      setCheckoutError(`« ${book.title} » est en rupture de stock.`);
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((l) => l.bookId === book.id);
      if (idx >= 0) {
        const current = prev[idx];
        if (current.quantity >= book.stockQty) {
          setCheckoutError(
            `Stock maximum atteint pour « ${book.title} » (${book.stockQty} en rayon).`
          );
          return prev;
        }
        const copy = [...prev];
        copy[idx] = {
          ...current,
          quantity: current.quantity + 1,
          maxStock: book.stockQty,
        };
        return copy;
      }
      return [
        ...prev,
        {
          bookId: book.id,
          bookTitle: book.title,
          isbn: book.isbn,
          quantity: 1,
          unitPrice: book.salePrice,
          unitCost: book.purchasePrice,
          maxStock: book.stockQty,
        },
      ];
    });
  }

  function updateCartQty(bookId: string, delta: number) {
    setCheckoutError(null);
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.bookId !== bookId) return line;
          const liveBook = books.find((b) => b.id === bookId);
          const maxStock = liveBook ? liveBook.stockQty : line.maxStock;
          const next = line.quantity + delta;
          if (next <= 0) return null;
          if (next > maxStock) {
            setCheckoutError(
              `Stock disponible limité à ${maxStock} exemplaire${maxStock > 1 ? 's' : ''}.`
            );
            return line;
          }
          return { ...line, quantity: next, maxStock };
        })
        .filter((x): x is SaleCartLine => x !== null)
    );
  }

  async function handleSubmitSale(e: React.FormEvent) {
    e.preventDefault();
    setCheckoutError(null);
    setLastReceipt(null);
    if (cart.length === 0) {
      setCheckoutError('Ajoutez au moins un article au panier pour valider la vente.');
      return;
    }

    setSubmittingSale(true);
    try {
      const result = await createSale(
        uid,
        cart,
        customerName,
        paymentMethod,
        discountPercent
      );
      setCart([]);
      setCustomerName('Client comptoir');
      setDiscountPercent(0);
      setLastReceipt(result.receiptNumber);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Erreur lors de la vente.');
    } finally {
      setSubmittingSale(false);
    }
  }

  async function handleInspectSale(sale: Sale) {
    setInspectSale(sale);
    setLoadingItems(true);
    try {
      const items = await getSaleItems(uid, sale.id);
      setInspectItems(items);
    } finally {
      setLoadingItems(false);
    }
  }

  async function handleConfirmRefund() {
    if (!refundTarget) return;
    setRefunding(true);
    try {
      await refundSale(uid, refundTarget);
      if (inspectSale?.id === refundTarget.id) {
        setInspectSale({ ...refundTarget, status: 'refunded' });
      }
      setRefundTarget(null);
    } finally {
      setRefunding(false);
    }
  }

  function handleExportSalesCsv() {
    exportToCsv(
      'ventes-librairie-papeterie.csv',
      ['N° Ticket', 'Date', 'Client', 'Paiement', 'Remise %', 'Unités', 'Total (DH)', 'Statut'],
      filteredSales.map((s) => [
        s.receiptNumber,
        formatDateTime(s.createdAt),
        s.customerName,
        s.paymentMethod,
        s.discountPercent,
        s.itemCount,
        s.totalAmount.toFixed(2),
        s.status === 'completed' ? 'Encaissée' : 'Remboursée',
      ])
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Ventes &amp; Caisse
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Enregistrez vos ventes comptoir avec déduction automatique du stock.
          </p>
        </div>
      </div>

      {/* POS Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start no-print">
        {/* Left: Catalogue Quick Pick */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Sélection rapide en rayon</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {books.filter((b) => b.stockQty > 0).length} disponibles
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Scanner ou saisir un cahier, stylo, livre, marque ou code…"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
            />
          </div>

          {books.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Ajoutez d&apos;abord des articles dans Catalogue &amp; Stock.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
              {availableBooks.map((book) => {
                const out = book.stockQty <= 0;
                const photoSrc = resolveBookPhoto(book, bookPhotos);
                return (
                  <button
                    key={book.id}
                    type="button"
                    disabled={out}
                    onClick={() => addBookToCart(book)}
                    className={`p-3 text-left border rounded-lg transition-colors flex items-center justify-between gap-3 ${
                      out
                        ? 'bg-slate-50 border-slate-200 opacity-50 cursor-not-allowed'
                        : 'bg-white border-slate-200 hover:border-blue-700 hover:bg-blue-50/30 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ArticleThumbnail src={photoSrc} alt={book.title} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{book.title}</p>
                        <p className="text-xs text-slate-500 truncate">{book.author}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {book.isbn} · {out ? 'Rupture' : `${book.stockQty} en stock`}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs tabular-nums font-semibold text-slate-900 shrink-0">
                      {formatCurrency(book.salePrice)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Active Ticket / Checkout */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">Ticket en cours</h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
              >
                Vider le panier
              </button>
            )}
          </div>

          {lastReceipt && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs text-emerald-800">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Vente enregistrée ({lastReceipt})
              </span>
              <button
                type="button"
                onClick={() => {
                  const found = sales.find((s) => s.receiptNumber === lastReceipt);
                  if (found) handleInspectSale(found);
                }}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Voir ticket
              </button>
            </div>
          )}

          {checkoutError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {checkoutError}
            </div>
          )}

          {cart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Sélectionnez des articles à gauche pour composer le ticket client.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-64 overflow-y-auto">
              {cart.map((line) => {
                const bookObj = books.find((b) => b.id === line.bookId);
                const photoSrc = resolveBookPhoto(bookObj, bookPhotos);
                return (
                  <div key={line.bookId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ArticleThumbnail src={photoSrc} alt={line.bookTitle} size="xs" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {line.bookTitle}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500">
                          {formatCurrency(line.unitPrice)} × {line.quantity} ={' '}
                          <span className="font-semibold text-slate-800">
                            {formatCurrency(line.unitPrice * line.quantity)}
                          </span>
                        </p>
                      </div>
                    </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(line.bookId, -1)}
                      className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      aria-label="Diminuer la quantité"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-mono tabular-nums font-medium">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(line.bookId, 1)}
                      className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      aria-label="Augmenter la quantité"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((l) => l.bookId !== line.bookId))
                      }
                      className="p-1 text-slate-400 hover:text-red-700 ml-1 cursor-pointer"
                      aria-label="Retirer du panier"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSubmitSale} className="space-y-3 pt-2 border-t border-slate-200">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.customerNameMax}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Remise (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={discountPercent}
                  onChange={(e) =>
                    setDiscountPercent(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mode de règlement
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      paymentMethod === pm
                        ? 'bg-blue-50 border-blue-700 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-1">
              {totals.discount > 0 && (
                <div className="flex justify-between text-xs text-slate-500 font-mono tabular-nums">
                  <span>Sous-total ({totals.itemCount} u.)</span>
                  <span>{formatCurrency(totals.subtotal)}</span>
                </div>
              )}
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  Total ({totals.itemCount} u.)
                </span>
                <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {formatCurrency(totals.finalTotal)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingSale || cart.length === 0}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {submittingSale ? 'Validation en cours…' : 'Encaisser la vente'}
            </button>
          </form>
        </section>
      </div>

      {/* Sales History Table */}
      <section className="space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-slate-900">Historique des ventes</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'completed', label: 'Encaissées' },
                  { id: 'refunded', label: 'Remboursées' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHistoryFilter(f.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    historyFilter === f.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportSalesCsv}
            disabled={filteredSales.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-8 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredSales.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Aucune vente enregistrée pour le moment.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">N° Ticket</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Client · Règlement</th>
                    <th className="py-3 px-4">Articles</th>
                    <th className="py-3 px-4 text-right">Qté</th>
                    <th className="py-3 px-4 text-right">Total TTC</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredSales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {sale.receiptNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(sale.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <span className="font-medium text-slate-900">{sale.customerName}</span> ·{' '}
                        {sale.paymentMethod}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[240px] truncate">
                        {sale.itemsSummary}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {formatInt(sale.itemCount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(sale.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {sale.status === 'completed' ? (
                          <span className="text-emerald-700 font-semibold">Encaissée</span>
                        ) : (
                          <span className="text-red-700 font-semibold">Remboursée</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleInspectSale(sale)}
                            title="Voir / Imprimer le ticket"
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {sale.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => setRefundTarget(sale)}
                              title="Rembourser et remettre en stock"
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Receipt Inspection & Print Modal */}
      {inspectSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between no-print">
              <h2 className="text-base font-semibold text-slate-900">
                Ticket de caisse · <span className="font-mono">{inspectSale.receiptNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setInspectSale(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="border-b border-slate-200 pb-3">
                <p className="font-display text-lg font-bold text-slate-900">{bookstoreName}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ticket <span className="font-mono">{inspectSale.receiptNumber}</span> ·{' '}
                  {formatDateTime(inspectSale.createdAt)}
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Client : {inspectSale.customerName} · Règlement : {inspectSale.paymentMethod}
                </p>
              </div>

              {loadingItems ? (
                <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Article</th>
                      <th className="py-2 text-right">Qté</th>
                      <th className="py-2 text-right">P.U.</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {inspectItems.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 pr-2">
                          <p className="font-medium text-slate-900">{it.bookTitle}</p>
                          <p className="font-mono text-[11px] text-slate-400">{it.isbn}</p>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums">{it.quantity}</td>
                        <td className="py-2 text-right font-mono tabular-nums">
                          {formatCurrency(it.unitPrice)}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(it.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <div className="pt-3 border-t border-slate-200 space-y-1">
                {inspectSale.discountPercent > 0 && (
                  <div className="flex justify-between text-xs text-slate-500 font-mono tabular-nums">
                    <span>Remise appliquée</span>
                    <span>-{inspectSale.discountPercent} %</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">
                    Total TTC ({inspectSale.status === 'refunded' ? 'Remboursé' : 'Payé'})
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrency(inspectSale.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 no-print">
              {inspectSale.status === 'completed' ? (
                <button
                  type="button"
                  onClick={() => setRefundTarget(inspectSale)}
                  className="px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  Rembourser
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimer le ticket</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Confirmation Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-2">
              Rembourser le ticket {refundTarget.receiptNumber} ?
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Le montant de <span className="font-mono font-semibold">{formatCurrency(refundTarget.totalAmount)}</span> sera marqué comme remboursé et les articles vendus seront remis en stock automatiquement.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmRefund}
                disabled={refunding}
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {refunding ? 'Traitement…' : 'Confirmer le remboursement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
