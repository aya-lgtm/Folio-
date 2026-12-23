import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Package,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import {
  BOOK_CATEGORIES,
  Book,
  BookCategory,
  BookInput,
  FIELD_LIMITS,
  PACK_LABELS,
  PackLabel,
} from '../types/bookstore';
import { exportToCsv, formatCurrency, formatInt, sanitizeIsbn } from '../lib/formatters';
import {
  compressImageFile,
  isValidExternalImageUrl,
  resolveBookPhoto,
} from '../lib/imageUtils';
import {
  adjustBookStock,
  createBook,
  deleteBook,
  updateBook,
} from '../services/bookstoreService';
import { ArticleThumbnail } from './ArticleThumbnail';

interface InventoryViewProps {
  uid: string;
  books: Book[];
  bookPhotos: Record<string, string>;
  loading: boolean;
  openCreateModalSignal: number;
  onQuickSell: (book: Book) => void;
  onQuickRestock: (book: Book) => void;
}

type StockFilter = 'all' | 'ok' | 'low' | 'out';

function packWord(label?: PackLabel): string {
  return (label || 'Unité').toLowerCase();
}

function packBreakdown(stock: number, unitsPerPack?: number) {
  const n = unitsPerPack && unitsPerPack > 1 ? unitsPerPack : 1;
  return { n, packs: Math.floor(stock / n), loose: stock % n };
}

const EMPTY_BOOK_FORM: BookInput = {
  isbn: '',
  title: '',
  author: '',
  publisher: '',
  category: 'Cahiers & Blocs',
  purchasePrice: 8.0,
  salePrice: 12.0,
  stockQty: 10,
  minStock: 5,
  shelfLocation: '',
  packLabel: 'Unité',
  unitsPerPack: 1,
  imageUrl: '',
  photoData: '',
};

export function InventoryView({
  uid,
  books,
  bookPhotos,
  loading,
  openCreateModalSignal,
  onQuickSell,
  onQuickRestock,
}: InventoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [formState, setFormState] = useState<BookInput>(EMPTY_BOOK_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [packCount, setPackCount] = useState(0);
  const [looseCount, setLooseCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewPhoto, setPreviewPhoto] = useState<{ title: string; src: string } | null>(null);

  const [adjustTarget, setAdjustTarget] = useState<Book | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<number>(1);
  const [adjustReason, setAdjustReason] = useState<string>('Inventaire physique');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sync top bar CTA trigger
  const [lastSignal, setLastSignal] = useState(openCreateModalSignal);
  if (openCreateModalSignal !== lastSignal) {
    setLastSignal(openCreateModalSignal);
    setEditingBook(null);
    setFormState(EMPTY_BOOK_FORM);
    setPackCount(0);
    setLooseCount(0);
    setFormError(null);
    setFormOpen(true);
  }

  const filteredBooks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return books.filter((b) => {
      if (categoryFilter !== 'all' && b.category !== categoryFilter) return false;
      if (stockFilter === 'out' && b.stockQty !== 0) return false;
      if (stockFilter === 'low' && (b.stockQty === 0 || b.stockQty > b.minStock)) return false;
      if (stockFilter === 'ok' && b.stockQty <= b.minStock) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q) ||
        b.publisher.toLowerCase().includes(q)
      );
    });
  }, [books, searchTerm, categoryFilter, stockFilter]);

  function openAddModal() {
    setEditingBook(null);
    setFormState(EMPTY_BOOK_FORM);
    setPackCount(0);
    setLooseCount(0);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditModal(book: Book) {
    setEditingBook(book);
    setFormState({
      isbn: book.isbn,
      title: book.title,
      author: book.author,
      publisher: book.publisher,
      category: book.category,
      purchasePrice: book.purchasePrice,
      salePrice: book.salePrice,
      stockQty: book.stockQty,
      minStock: book.minStock,
      shelfLocation: book.shelfLocation || '',
      packLabel: book.packLabel || 'Unité',
      unitsPerPack: book.unitsPerPack || 1,
      imageUrl: book.imageUrl || '',
      photoData: bookPhotos[book.id] || '',
    });
    setFormError(null);
    setFormOpen(true);
  }

  function changePackLabel(label: PackLabel) {
    const isUnit = label === 'Unité';
    const upp = isUnit ? 1 : formState.unitsPerPack && formState.unitsPerPack > 1 ? formState.unitsPerPack : 12;
    const packs = isUnit ? 0 : packCount || 1;
    const loose = isUnit ? 0 : looseCount;
    setPackCount(packs);
    setLooseCount(loose);
    setFormState((prev) => ({
      ...prev,
      packLabel: label,
      unitsPerPack: upp,
      ...(editingBook || isUnit ? {} : { stockQty: packs * upp + loose }),
    }));
  }

  function changeUnitsPerPack(value: number) {
    const upp = Math.max(1, value || 1);
    setFormState((prev) => ({
      ...prev,
      unitsPerPack: upp,
      ...(editingBook ? {} : { stockQty: packCount * upp + looseCount }),
    }));
  }

  function changePackCount(value: number) {
    const n = Math.max(0, value || 0);
    setPackCount(n);
    setFormState((prev) => ({ ...prev, stockQty: n * (prev.unitsPerPack || 1) + looseCount }));
  }

  function changeLooseCount(value: number) {
    const n = Math.max(0, value || 0);
    setLooseCount(n);
    setFormState((prev) => ({ ...prev, stockQty: packCount * (prev.unitsPerPack || 1) + n }));
  }

  async function handlePhotoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setPhotoProcessing(true);
    try {
      const compressed = await compressImageFile(file);
      setFormState((prev) => ({ ...prev, photoData: compressed, imageUrl: '' }));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Impossible de traiter la photo sélectionnée.'
      );
    } finally {
      setPhotoProcessing(false);
    }
  }

  async function handleSaveBook(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const cleanIsbn = sanitizeIsbn(formState.isbn);
    if (cleanIsbn.length < FIELD_LIMITS.isbnMin) {
      setFormError('Veuillez saisir un code article / ISBN valide (minimum 3 caractères).');
      return;
    }
    if (!formState.title.trim() || !formState.author.trim()) {
      setFormError('La désignation et la marque / auteur sont obligatoires.');
      return;
    }
    const buy = Math.round((Number(formState.purchasePrice) || 0) * 100);
    const sell = Math.round((Number(formState.salePrice) || 0) * 100);
    if (sell < buy) {
      setFormError(
        `Le prix de vente (${formatCurrency(sell / 100)}) ne peut pas être inférieur au prix d’achat (${formatCurrency(buy / 100)}).`
      );
      return;
    }
    if (formState.packLabel && formState.packLabel !== 'Unité' && (formState.unitsPerPack || 0) < 2) {
      setFormError(`Indiquez combien d’unités contient chaque ${packWord(formState.packLabel)} (minimum 2).`);
      return;
    }
    if (!formState.photoData && formState.imageUrl && !isValidExternalImageUrl(formState.imageUrl)) {
      setFormError('L’URL de la photo doit commencer par https:// ou http://.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingBook) {
        await updateBook(uid, editingBook.id, {
          isbn: cleanIsbn,
          title: formState.title,
          author: formState.author,
          publisher: formState.publisher,
          category: formState.category,
          purchasePrice: Number(formState.purchasePrice) || 0,
          salePrice: Number(formState.salePrice) || 0,
          minStock: Number(formState.minStock) || 0,
          shelfLocation: formState.shelfLocation,
          packLabel: formState.packLabel,
          unitsPerPack: formState.unitsPerPack,
          imageUrl: formState.imageUrl,
          photoData: formState.photoData,
        }, Boolean(bookPhotos[editingBook.id]));
      } else {
        await createBook(uid, {
          ...formState,
          isbn: cleanIsbn,
          purchasePrice: Number(formState.purchasePrice) || 0,
          salePrice: Number(formState.salePrice) || 0,
          stockQty: Number(formState.stockQty) || 0,
          minStock: Number(formState.minStock) || 0,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustError(null);
    if (!adjustDelta || Number.isNaN(adjustDelta)) {
      setAdjustError('Indiquez une quantité non nulle (positive ou négative).');
      return;
    }
    setAdjusting(true);
    try {
      await adjustBookStock(uid, adjustTarget, adjustDelta, adjustReason);
      setAdjustTarget(null);
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Erreur lors de l’ajustement.');
    } finally {
      setAdjusting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteBook(deleteTarget.id, Boolean(bookPhotos[deleteTarget.id]));
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'La suppression a échoué. Veuillez réessayer.'
      );
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      'catalogue-librairie-papeterie.csv',
      ['Code / ISBN', 'Désignation', 'Marque / Auteur', 'Rayon', 'Emplacement', 'Prix Achat (DH)', 'Prix Vente (DH)', 'Stock (unités)', 'Conditionnement', 'Unités par colis', 'Colis complets', 'Seuil Min'],
      filteredBooks.map((b) => [
        b.isbn,
        b.title,
        b.author,
        b.category,
        b.shelfLocation || '',
        b.purchasePrice.toFixed(2),
        b.salePrice.toFixed(2),
        b.stockQty,
        b.packLabel || 'Unité',
        b.unitsPerPack || 1,
        packBreakdown(b.stockQty, b.unitsPerPack).packs,
        b.minStock,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Catalogue &amp; Stock
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {formatInt(books.length)} référence{books.length > 1 ? 's' : ''} ·{' '}
            {formatInt(books.reduce((s, b) => s + b.stockQty, 0))} unités en rayon (cahiers, stylos, fournitures &amp; livres)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredBooks.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouvel article</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher cahier, stylo, livre, marque ou code…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filtrer par rayon"
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
          >
            <option value="all">Tous les rayons</option>
            {BOOK_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'Tous' },
                { id: 'ok', label: 'En stock' },
                { id: 'low', label: 'Faible' },
                { id: 'out', label: 'Rupture' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStockFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  stockFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* High-Density Inventory Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-md animate-pulse" />
            ))}
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">
              {books.length === 0
                ? 'Votre catalogue est vide'
                : 'Aucun article ne correspond à vos filtres'}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {books.length === 0
                ? 'Ajoutez votre premier article (cahier, stylo, fourniture scolaire ou livre) pour suivre votre stock.'
                : 'Modifiez votre recherche ou réinitialisez le filtre de rayon.'}
            </p>
            {books.length === 0 && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter un article</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Article &amp; Marque</th>
                  <th className="py-3 px-4">Réf. / ISBN</th>
                  <th className="py-3 px-4">Rayon · Emplacement</th>
                  <th className="py-3 px-4 text-right">Achat (DH)</th>
                  <th className="py-3 px-4 text-right">Vente (DH)</th>
                  <th className="py-3 px-4 text-right">Marge</th>
                  <th className="py-3 px-4 text-right">Stock</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredBooks.map((book) => {
                  const margin =
                    book.salePrice > 0
                      ? ((book.salePrice - book.purchasePrice) / book.salePrice) * 100
                      : 0;
                  const statusLabel =
                    book.stockQty === 0
                      ? 'Rupture'
                      : book.stockQty <= book.minStock
                        ? 'Stock faible'
                        : 'En stock';
                  const statusColor =
                    book.stockQty === 0
                      ? 'text-red-700'
                      : book.stockQty <= book.minStock
                        ? 'text-amber-700'
                        : 'text-emerald-700';

                  const photoSrc = resolveBookPhoto(book, bookPhotos);

                  return (
                    <tr key={book.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 max-w-[290px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <ArticleThumbnail
                            src={photoSrc}
                            alt={book.title}
                            size="sm"
                            onClick={
                              photoSrc
                                ? () => setPreviewPhoto({ title: book.title, src: photoSrc })
                                : undefined
                            }
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{book.title}</p>
                            <p className="text-xs text-slate-500 truncate">{book.author}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {book.isbn}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[220px]">
                        <p className="truncate text-slate-800">{book.category}</p>
                        <p className="truncate text-slate-500">
                          {book.shelfLocation || '—'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(book.purchasePrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(book.salePrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {margin.toFixed(0)} %
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <p className={`text-xs font-mono tabular-nums font-semibold ${statusColor}`}>
                          {book.stockQty} · {statusLabel}
                        </p>
                        {(book.unitsPerPack || 1) > 1 && (() => {
                          const { packs, loose } = packBreakdown(book.stockQty, book.unitsPerPack);
                          const w = packWord(book.packLabel);
                          return (
                            <p className="text-[11px] font-medium text-blue-700 whitespace-nowrap">
                              {packs} {w}{packs > 1 ? 's' : ''}
                              {loose > 0 ? ` + ${loose} u.` : ''} · {book.unitsPerPack} u./{w}
                            </p>
                          );
                        })()}
                        <p className="text-[11px] font-mono tabular-nums text-slate-400">
                          Min. {book.minStock}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onQuickSell(book)}
                            disabled={book.stockQty === 0}
                            title="Vendre en caisse"
                            className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md disabled:opacity-30 cursor-pointer"
                          >
                            <ShoppingBag className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickRestock(book)}
                            title="Réapprovisionner (entrée de stock)"
                            className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                          >
                            <Truck className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustTarget(book);
                              setAdjustDelta(1);
                              setAdjustReason('Inventaire physique');
                              setAdjustError(null);
                            }}
                            title="Ajuster le stock"
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(book)}
                            title="Modifier la fiche"
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(book);
                            }}
                            title="Supprimer"
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      {/* Add / Edit Book Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingBook ? 'Modifier la fiche article' : 'Ajouter un article au catalogue'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBook} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Code article / SKU / ISBN *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.isbnMax}
                    value={formState.isbn}
                    onChange={(e) => setFormState({ ...formState, isbn: e.target.value })}
                    placeholder="CAH-96-A4 ou 9782070360024"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rayon / Famille *
                  </label>
                  <select
                    value={formState.category}
                    onChange={(e) =>
                      setFormState({ ...formState, category: e.target.value as BookCategory })
                    }
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  >
                    {BOOK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Désignation de l&apos;article / Titre *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.titleMax}
                  value={formState.title}
                  onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                  placeholder="Ex. Cahier 96p A4 Grands Carreaux, Stylo Bic, ou L'Étranger"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>

              {/* Photo de l'article */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="flex items-start gap-4">
                  <ArticleThumbnail
                    src={formState.photoData || formState.imageUrl}
                    alt={formState.title || 'Aperçu article'}
                    size="lg"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Photo de l&apos;article (optionnel)
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoFileChange}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={photoProcessing}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 disabled:opacity-60 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>
                            {photoProcessing
                              ? 'Optimisation…'
                              : formState.photoData || formState.imageUrl
                                ? 'Changer'
                                : 'Importer une photo'}
                          </span>
                        </button>
                        {(formState.photoData || formState.imageUrl) && (
                          <button
                            type="button"
                            onClick={() =>
                              setFormState((prev) => ({
                                ...prev,
                                photoData: '',
                                imageUrl: '',
                              }))
                            }
                            className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer"
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="url"
                      maxLength={FIELD_LIMITS.imageUrlMax}
                      value={formState.imageUrl || ''}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          imageUrl: e.target.value,
                          photoData: '',
                        }))
                      }
                      placeholder="Ou coller un lien image (https://…)"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Marque / Auteur *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.authorMax}
                    value={formState.author}
                    onChange={(e) => setFormState({ ...formState, author: e.target.value })}
                    placeholder="Ex. Bic, Maped, Conquérant, Albert Camus"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Emplacement / Étagère
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.shelfLocationMax}
                    value={formState.shelfLocation}
                    onChange={(e) => setFormState({ ...formState, shelfLocation: e.target.value })}
                    placeholder="Ex. Rayon A1, Comptoir"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix achat (DH)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formState.purchasePrice}
                    onChange={(e) =>
                      setFormState({ ...formState, purchasePrice: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix vente (DH)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formState.salePrice}
                    onChange={(e) =>
                      setFormState({ ...formState, salePrice: parseFloat(e.target.value) || 0 })
                    }
                    aria-invalid={Number(formState.salePrice) < Number(formState.purchasePrice)}
                    className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border rounded-lg focus:outline-none ${
                      Number(formState.salePrice) < Number(formState.purchasePrice)
                        ? 'border-red-400 focus:border-red-600'
                        : 'border-slate-200 focus:border-blue-700'
                    }`}
                  />
                  {Number(formState.salePrice) < Number(formState.purchasePrice) && (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      Inférieur au prix d&apos;achat
                    </p>
                  )}
                </div>
                {!editingBook && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Stock initial (unités)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={formState.stockQty}
                      readOnly={formState.packLabel !== 'Unité'}
                      onChange={(e) =>
                        setFormState({ ...formState, stockQty: parseInt(e.target.value, 10) || 0 })
                      }
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Seuil d&apos;alerte
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={formState.minStock}
                    onChange={(e) =>
                      setFormState({ ...formState, minStock: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-slate-600" />
                  <p className="text-xs font-semibold text-slate-800">
                    Conditionnement (cartons, boîtes…)
                  </p>
                </div>
                <p className="text-[11px] text-slate-500">
                  Pour les articles achetés en carton ou en boîte (stylos, crayons…). Le stock reste
                  compté en unités, les ventes continuent à l’unité.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Acheté par
                    </label>
                    <select
                      value={formState.packLabel || 'Unité'}
                      onChange={(e) => changePackLabel(e.target.value as PackLabel)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                    >
                      {PACK_LABELS.map((label) => (
                        <option key={label} value={label}>
                          {label === 'Unité' ? 'Unité (pas de colis)' : label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {formState.packLabel && formState.packLabel !== 'Unité' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Unités par {packWord(formState.packLabel)}
                      </label>
                      <input
                        type="number"
                        min="2"
                        step="1"
                        required
                        value={formState.unitsPerPack || ''}
                        onChange={(e) => changeUnitsPerPack(parseInt(e.target.value, 10))}
                        placeholder="Ex. 12"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                      />
                    </div>
                  )}
                  {!editingBook && formState.packLabel && formState.packLabel !== 'Unité' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nombre de {packWord(formState.packLabel)}s en stock
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={packCount}
                          onChange={(e) => changePackCount(parseInt(e.target.value, 10))}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Unités en vrac (hors {packWord(formState.packLabel)})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={looseCount}
                          onChange={(e) => changeLooseCount(parseInt(e.target.value, 10))}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                        />
                      </div>
                    </>
                  )}
                </div>
                {formState.packLabel && formState.packLabel !== 'Unité' && (formState.unitsPerPack || 0) > 1 && (() => {
                  const { packs, loose } = packBreakdown(formState.stockQty, formState.unitsPerPack);
                  const w = packWord(formState.packLabel);
                  return (
                    <p className="text-xs font-medium text-blue-700">
                      Stock : {formState.stockQty} unités = {packs} {w}{packs > 1 ? 's' : ''}
                      {loose > 0 ? ` + ${loose} unité${loose > 1 ? 's' : ''}` : ''}
                    </p>
                  );
                })()}
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {submitting
                    ? 'Enregistrement…'
                    : editingBook
                      ? 'Mettre à jour'
                      : 'Créer la fiche'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Ajuster le stock</h2>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustStock} className="p-6 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{adjustTarget.title}</p>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  Stock actuel : {adjustTarget.stockQty} unités
                </p>
              </div>

              {adjustError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {adjustError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Variation (+ entrée / - sortie)
                </label>
                <input
                  type="number"
                  step="1"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  Nouveau solde prévu : {Math.max(0, adjustTarget.stockQty + adjustDelta)} unités
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.reasonMax}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Inventaire physique, casse, retour…"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={adjusting}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {adjusting ? 'Validation…' : 'Valider l’ajustement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-2">
              Supprimer cet article ?
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Vous allez retirer <span className="font-semibold">{deleteTarget.title}</span> du
              catalogue actif. L&apos;historique des ventes et mouvements passés reste conservé.
            </p>
            {deleteError && (
              <p className="mb-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 break-words">
                {deleteError}
              </p>
            )}
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {deleting ? 'Suppression…' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox Preview Modal */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 truncate">{previewPhoto.title}</p>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={previewPhoto.src}
                alt={previewPhoto.title}
                referrerPolicy="no-referrer"
                className="max-h-80 w-auto rounded-lg object-contain border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
