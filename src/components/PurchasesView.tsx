import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  Book,
  FIELD_LIMITS,
  PurchaseCartLine,
  PurchaseItem,
  PurchaseOrder,
  Supplier,
  SupplierInput,
} from '../types/bookstore';
import { formatCurrency, formatDateTime, formatInt } from '../lib/formatters';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  deleteSupplier,
  ensureStoreSupplier,
  getPurchaseItems,
  receivePurchaseOrder,
  updateSupplier,
} from '../services/bookstoreService';
import { resolveBookPhoto } from '../lib/imageUtils';
import { ArticleThumbnail } from './ArticleThumbnail';

interface PurchasesViewProps {
  uid: string;
  books: Book[];
  bookPhotos: Record<string, string>;
  suppliers: Supplier[];
  purchases: PurchaseOrder[];
  loading: boolean;
  preselectedRestockBook: Book | null;
  onClearPreselectedBook: () => void;
  openCreatePurchaseSignal: number;
}

const EMPTY_SUPPLIER: SupplierInput = {
  name: '',
  contactName: '',
  email: '',
  phone: '',
  leadTimeDays: 3,
  notes: '',
};

export function PurchasesView({
  uid,
  books,
  bookPhotos,
  suppliers,
  purchases,
  loading,
  preselectedRestockBook,
  onClearPreselectedBook,
  openCreatePurchaseSignal,
}: PurchasesViewProps) {
  const [subTab, setSubTab] = useState<'orders' | 'suppliers'>('orders');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ordered' | 'received' | 'cancelled'>('all');

  // New Purchase Order modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [poStatus, setPoStatus] = useState<'ordered' | 'received'>('received');
  const [poNotes, setPoNotes] = useState('');
  const [cartLines, setCartLines] = useState<PurchaseCartLine[]>([]);
  const [bookSearch, setBookSearch] = useState('');
  const [poError, setPoError] = useState<string | null>(null);
  const [savingPo, setSavingPo] = useState(false);

  // Inspect Purchase Order modal
  const [inspectPo, setInspectPo] = useState<PurchaseOrder | null>(null);
  const [inspectItems, setInspectItems] = useState<PurchaseItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Supplier modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supForm, setSupForm] = useState<SupplierInput>(EMPTY_SUPPLIER);
  const [supError, setSupError] = useState<string | null>(null);
  const [savingSup, setSavingSup] = useState(false);
  const [deleteSupTarget, setDeleteSupTarget] = useState<Supplier | null>(null);

  // Open modal automatically if a restock book was clicked from Dashboard/Inventory
  const [lastPreselectedId, setLastPreselectedId] = useState<string | null>(null);
  if (preselectedRestockBook && preselectedRestockBook.id !== lastPreselectedId) {
    setLastPreselectedId(preselectedRestockBook.id);
    setSubTab('orders');
    setSelectedSupplierId('');
    setPoStatus('received');
    setPoNotes('');
    setCartLines([
      {
        bookId: preselectedRestockBook.id,
        bookTitle: preselectedRestockBook.title,
        isbn: preselectedRestockBook.isbn,
        quantity: (() => {
          const need = Math.max(5, preselectedRestockBook.minStock * 2 - preselectedRestockBook.stockQty);
          const n = preselectedRestockBook.unitsPerPack && preselectedRestockBook.unitsPerPack > 1
            ? preselectedRestockBook.unitsPerPack
            : 1;
          return Math.ceil(need / n) * n;
        })(),
        unitCost: preselectedRestockBook.purchasePrice,
      },
    ]);
    setPoError(null);
    setPoModalOpen(true);
  }

  const [lastSignal, setLastSignal] = useState(openCreatePurchaseSignal);
  if (openCreatePurchaseSignal !== lastSignal) {
    setLastSignal(openCreatePurchaseSignal);
    setSubTab('orders');
    setSelectedSupplierId('');
    setPoStatus('received');
    setPoNotes('');
    setCartLines([]);
    setPoError(null);
    setPoModalOpen(true);
  }

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => (statusFilter === 'all' ? true : p.status === statusFilter));
  }, [purchases, statusFilter]);

  const matchingBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    const list = q
      ? books.filter(
          (b) =>
            b.title.toLowerCase().includes(q) ||
            b.isbn.toLowerCase().includes(q) ||
            b.author.toLowerCase().includes(q)
        )
      : books;
    return list.slice(0, 8);
  }, [books, bookSearch]);

  const cartTotal = useMemo(
    () => cartLines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0),
    [cartLines]
  );

  function packSize(bookId: string): number {
    const n = books.find((b) => b.id === bookId)?.unitsPerPack;
    return n && n > 1 ? n : 1;
  }

  function packName(bookId: string): string {
    return (books.find((b) => b.id === bookId)?.packLabel || 'Carton').toLowerCase();
  }

  function addBookToPurchaseCart(book: Book) {
    const step = book.unitsPerPack && book.unitsPerPack > 1 ? book.unitsPerPack : 5;
    setCartLines((prev) => {
      const idx = prev.findIndex((l) => l.bookId === book.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + step };
        return copy;
      }
      return [
        ...prev,
        {
          bookId: book.id,
          bookTitle: book.title,
          isbn: book.isbn,
          quantity: step,
          unitCost: book.purchasePrice,
        },
      ];
    });
  }

  function closePoModal() {
    setPoModalOpen(false);
    setLastPreselectedId(null);
    onClearPreselectedBook();
  }

  async function handleCreatePurchaseOrder(e: React.FormEvent) {
    e.preventDefault();
    setPoError(null);
    if (cartLines.length === 0) {
      setPoError('Ajoutez au moins un article à l’entrée de stock.');
      return;
    }

    setSavingPo(true);
    try {
      const supplier =
        suppliers.find((s) => s.id === selectedSupplierId) ??
        (await ensureStoreSupplier(uid, suppliers));
      await createPurchaseOrder(uid, supplier, cartLines, 'received', poNotes);
      closePoModal();
    } catch (err) {
      setPoError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setSavingPo(false);
    }
  }

  async function handleInspectPurchase(po: PurchaseOrder) {
    setInspectPo(po);
    setLoadingItems(true);
    try {
      const items = await getPurchaseItems(uid, po.id);
      setInspectItems(items);
    } finally {
      setLoadingItems(false);
    }
  }

  async function handleReceivePo(po: PurchaseOrder) {
    setActionBusyId(po.id);
    try {
      await receivePurchaseOrder(uid, po);
      if (inspectPo?.id === po.id) {
        setInspectPo({ ...po, status: 'received' });
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleCancelPo(po: PurchaseOrder) {
    setActionBusyId(po.id);
    try {
      await cancelPurchaseOrder(po.id);
      if (inspectPo?.id === po.id) {
        setInspectPo({ ...po, status: 'cancelled' });
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSupError(null);
    if (!supForm.name.trim()) {
      setSupError('Le nom du fournisseur est requis.');
      return;
    }
    setSavingSup(true);
    try {
      if (editingSupplier) {
        await updateSupplier(editingSupplier.id, supForm);
      } else {
        const newId = await createSupplier(uid, supForm);
        if (poModalOpen) setSelectedSupplierId(newId);
      }
      setSupModalOpen(false);
    } catch (err) {
      setSupError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingSup(false);
    }
  }

  async function handleDeleteSupplier() {
    if (!deleteSupTarget) return;
    await deleteSupplier(deleteSupTarget.id);
    setDeleteSupTarget(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Achats &amp; Entrées de stock
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Enregistrez ce que vous avez acheté : le stock augmente tout de suite.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Historique des achats ({purchases.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('suppliers')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'suppliers'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Fournisseurs facultatifs ({suppliers.length})
            </button>
          </div>

          {subTab === 'orders' ? (
            <button
              type="button"
              onClick={() => {
                setSelectedSupplierId('');
                setPoStatus('received');
                setPoNotes('');
                setCartLines([]);
                setPoError(null);
                setPoModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Entrée de stock</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingSupplier(null);
                setSupForm(EMPTY_SUPPLIER);
                setSupError(null);
                setSupModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouveau fournisseur</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'orders' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(
              [
                { id: 'all', label: 'Tous' },
                { id: 'ordered', label: 'En attente' },
                { id: 'received', label: 'Réceptionnés' },
                { id: 'cancelled', label: 'Annulés' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === f.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-8 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded-md animate-pulse" />
                ))}
              </div>
            ) : filteredPurchases.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-slate-900">Aucun achat enregistré</p>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  Enregistrez un achat pour augmenter le stock de vos rayons.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSupplierId('');
                    setPoModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Entrée de stock</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">N° Bon</th>
                      <th className="py-3 px-4">Fournisseur</th>
                      <th className="py-3 px-4">Détail</th>
                      <th className="py-3 px-4 text-right">Quantité</th>
                      <th className="py-3 px-4 text-right">Montant (DH)</th>
                      <th className="py-3 px-4">Statut</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredPurchases.map((po) => {
                      const statusMap = {
                        ordered: { label: 'En attente', cls: 'text-amber-700 font-semibold' },
                        received: { label: 'Réceptionné', cls: 'text-emerald-700 font-semibold' },
                        cancelled: { label: 'Annulé', cls: 'text-slate-400' },
                      }[po.status];

                      return (
                        <tr key={po.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                            {po.orderNumber}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 max-w-[180px] truncate">
                            {po.supplierName}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 max-w-[240px] truncate">
                            {po.itemsSummary}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                            {formatInt(po.itemCount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrency(po.totalAmount)}
                          </td>
                          <td className={`py-3 px-4 text-xs whitespace-nowrap ${statusMap.cls}`}>
                            {statusMap.label}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                            {formatDateTime(po.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleInspectPurchase(po)}
                                title="Voir le détail"
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {po.status === 'ordered' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionBusyId === po.id}
                                    onClick={() => handleReceivePo(po)}
                                    title="Réceptionner en stock"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md disabled:opacity-50 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Réceptionner</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusyId === po.id}
                                    onClick={() => handleCancelPo(po)}
                                    title="Annuler la commande"
                                    className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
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
      ) : (
        /* Suppliers Directory */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {suppliers.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-900">Aucun fournisseur enregistré</p>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Ajoutez vos diffuseurs et distributeurs pour passer vos bons d&apos;achat.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingSupplier(null);
                  setSupForm(EMPTY_SUPPLIER);
                  setSupModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter un fournisseur</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Fournisseur / Distributeur</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Coordonnées</th>
                    <th className="py-3 px-4 text-right">Délai moyen</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {suppliers.map((sup) => (
                    <tr key={sup.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{sup.name}</p>
                        {sup.notes && <p className="text-xs text-slate-500 truncate max-w-xs">{sup.notes}</p>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {sup.contactName || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <p>{sup.email || '—'}</p>
                        <p className="font-mono text-slate-500">{sup.phone || ''}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {sup.leadTimeDays} jour{sup.leadTimeDays > 1 ? 's' : ''}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSupplier(sup);
                              setSupForm({
                                name: sup.name,
                                contactName: sup.contactName || '',
                                email: sup.email || '',
                                phone: sup.phone || '',
                                leadTimeDays: sup.leadTimeDays,
                                notes: sup.notes || '',
                              });
                              setSupError(null);
                              setSupModalOpen(true);
                            }}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteSupTarget(sup)}
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create Purchase Order Modal */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-blue-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Entrée de stock (achat en magasin)
                </h2>
              </div>
              <button
                type="button"
                onClick={closePoModal}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePurchaseOrder} className="flex-1 overflow-y-auto p-6 space-y-5">
              {poError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {poError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Acheté chez (facultatif)</label>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupplier(null);
                        setSupForm(EMPTY_SUPPLIER);
                        setSupError(null);
                        setSupModalOpen(true);
                      }}
                      className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      + Créer un fournisseur
                    </button>
                  </div>
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  >
                    <option value="">Achat en magasin (sans fournisseur)</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <p className="text-xs text-slate-500 pb-2">
                    Le stock augmente dès l&apos;enregistrement.
                  </p>
                </div>
              </div>

              {/* Add items to PO */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/70">
                <label className="block text-xs font-semibold text-slate-700">
                  Ajouter des articles du catalogue
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={bookSearch}
                    onChange={(e) => setBookSearch(e.target.value)}
                    placeholder="Rechercher un cahier, stylo, livre ou code acheté…"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                {books.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Ajoutez d&apos;abord des articles dans Catalogue &amp; Stock.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                    {matchingBooks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => addBookToPurchaseCart(b)}
                        className="flex items-center justify-between gap-2 p-2 text-left bg-white border border-slate-200 hover:border-blue-700 rounded-md transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ArticleThumbnail
                            src={resolveBookPhoto(b, bookPhotos)}
                            alt={b.title}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 truncate">{b.title}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              Stock : {b.stockQty} · {formatCurrency(b.purchasePrice)}
                            </p>
                          </div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Selected lines */}
              {cartLines.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">Article</th>
                        <th className="py-2 px-3 w-24">Cartons</th>
                        <th className="py-2 px-3 w-24">Quantité</th>
                        <th className="py-2 px-3 w-28">Coût unit. (DH)</th>
                        <th className="py-2 px-3 text-right">Sous-total</th>
                        <th className="py-2 px-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {cartLines.map((line, idx) => (
                        <tr key={line.bookId}>
                          <td className="py-2 px-3">
                            <p className="font-medium text-slate-900 truncate max-w-[200px]">
                              {line.bookTitle}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">{line.isbn}</p>
                          </td>
                          <td className="py-2 px-3">
                            {packSize(line.bookId) > 1 ? (
                              <div>
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={Math.floor(line.quantity / packSize(line.bookId))}
                                  onChange={(e) => {
                                    const n = Math.max(1, parseInt(e.target.value, 10) || 1);
                                    const size = packSize(line.bookId);
                                    setCartLines((prev) =>
                                      prev.map((l, i) => (i === idx ? { ...l, quantity: n * size } : l))
                                    );
                                  }}
                                  className="w-20 px-2 py-1 font-mono tabular-nums bg-slate-50 border border-slate-200 rounded"
                                />
                                <p className="text-[10px] text-slate-500 mt-0.5">
                                  {packName(line.bookId)} de {packSize(line.bookId)}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={line.quantity}
                              onChange={(e) => {
                                const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                                setCartLines((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, quantity: val } : l))
                                );
                              }}
                              className="w-20 px-2 py-1 font-mono tabular-nums bg-slate-50 border border-slate-200 rounded"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unitCost}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setCartLines((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, unitCost: val } : l))
                                );
                              }}
                              className="w-24 px-2 py-1 font-mono tabular-nums bg-slate-50 border border-slate-200 rounded"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatCurrency(line.quantity * line.unitCost)}
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setCartLines((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Remarque (optionnel)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.notesMax}
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Ex. acheté chez le grossiste du quartier"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">Total payé</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrency(cartTotal)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={closePoModal}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingPo}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingPo
                      ? 'Enregistrement…'
                      : poStatus === 'received'
                        ? 'Enregistrer et entrer en stock'
                        : 'Créer le bon d’achat'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Purchase Order Modal */}
      {inspectPo && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 font-mono">
                  {inspectPo.orderNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  {inspectPo.supplierName} · {formatDateTime(inspectPo.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectPo(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {loadingItems ? (
                <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Article</th>
                      <th className="py-2 text-right">Qté</th>
                      <th className="py-2 text-right">Coût unit.</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {inspectItems.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2.5 pr-2">
                          <p className="font-medium text-slate-900">{it.bookTitle}</p>
                          <p className="font-mono text-[11px] text-slate-500">{it.isbn}</p>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">{it.quantity}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {formatCurrency(it.unitCost)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(it.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {inspectPo.notes && (
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  Note : {inspectPo.notes}
                </p>
              )}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Total ({formatInt(inspectPo.itemCount)} unités)
                </span>
                <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {formatCurrency(inspectPo.totalAmount)}
                </span>
              </div>
            </div>
            {inspectPo.status === 'ordered' && (
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={actionBusyId === inspectPo.id}
                  onClick={() => handleCancelPo(inspectPo)}
                  className="px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  Annuler la commande
                </button>
                <button
                  type="button"
                  disabled={actionBusyId === inspectPo.id}
                  onClick={() => handleReceivePo(inspectPo)}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  Réceptionner en stock
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Supplier Add / Edit Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingSupplier ? 'Modifier le fournisseur' : 'Ajouter un fournisseur'}
              </h2>
              <button
                type="button"
                onClick={() => setSupModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              {supError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {supError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Raison sociale *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.supplierNameMax}
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  placeholder="Ex. Papeterie Générale du Maghreb, Sochepress"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Interlocuteur
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.contactNameMax}
                    value={supForm.contactName}
                    onChange={(e) => setSupForm({ ...supForm, contactName: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Délai livraison (jours)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="365"
                    value={supForm.leadTimeDays}
                    onChange={(e) =>
                      setSupForm({ ...supForm, leadTimeDays: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    maxLength={FIELD_LIMITS.emailMax}
                    value={supForm.email}
                    onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.phoneMax}
                    value={supForm.phone}
                    onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.notesMax}
                  value={supForm.notes}
                  onChange={(e) => setSupForm({ ...supForm, notes: e.target.value })}
                  placeholder="Conditions commerciales, franco…"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setSupModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingSup}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingSup ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Supplier Confirmation */}
      {deleteSupTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-2">
              Supprimer ce fournisseur ?
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Confirmez-vous la suppression de{' '}
              <span className="font-semibold">{deleteSupTarget.name}</span> ?
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteSupTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleDeleteSupplier}
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 cursor-pointer"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
