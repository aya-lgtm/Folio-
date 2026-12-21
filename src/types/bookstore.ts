import { Timestamp } from 'firebase/firestore';

export const BOOK_CATEGORIES = [
  'Cahiers & Blocs',
  'Écriture & Stylos',
  'Cartables & Trousses',
  'Arts Plastiques & Dessin',
  'Géométrie & Calcul',
  'Classement & Bureau',
  'Papeterie & Ramettes',
  'Livres & Manuels',
  'Jeux Éducatifs & Divers',
  'Littérature',
  'Essais & Documents',
  'Jeunesse',
  'BD & Manga',
  'Scolaire & Universitaire',
  'Beaux-Arts & Pratique',
  'Policier & Imaginaire',
] as const;

export type BookCategory = (typeof BOOK_CATEGORIES)[number];

export const PACK_LABELS = ['Unité', 'Carton', 'Boîte', 'Paquet'] as const;
export type PackLabel = (typeof PACK_LABELS)[number];

export const PAYMENT_METHODS = [
  'Carte bancaire',
  'Espèces',
  'Chèque',
  'Virement',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type PurchaseStatus = 'ordered' | 'received' | 'cancelled';
export type SaleStatus = 'completed' | 'refunded';
export type MovementType = 'purchase' | 'sale' | 'adjustment';

export const FIELD_LIMITS = {
  idMax: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  isbnMin: 3,
  isbnMax: 30,
  isbnPattern: /^[a-zA-Z0-9_-]+$/,
  titleMax: 200,
  authorMax: 140,
  publisherMax: 120,
  shelfLocationMax: 60,
  supplierNameMax: 140,
  contactNameMax: 120,
  emailMax: 160,
  phoneMax: 40,
  notesMax: 500,
  summaryMax: 240,
  customerNameMax: 120,
  reasonMax: 200,
  imageUrlMax: 500,
  photoDataMax: 45000,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  bookstoreName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Book {
  id: string;
  ownerId: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  category: BookCategory;
  purchasePrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
  shelfLocation: string;
  packLabel?: PackLabel;
  unitsPerPack?: number;
  imageUrl?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface BookInput {
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  category: BookCategory;
  purchasePrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
  shelfLocation: string;
  packLabel?: PackLabel;
  unitsPerPack?: number;
  imageUrl?: string;
  photoData?: string;
}

export interface BookPhoto {
  id: string;
  ownerId: string;
  bookId: string;
  dataUrl: string;
  updatedAt: Timestamp;
}

export interface Supplier {
  id: string;
  ownerId: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  leadTimeDays: number;
  notes: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SupplierInput {
  name: string;
  contactName: string;
  email: string;
  phone: string;
  leadTimeDays: number;
  notes: string;
}

export interface PurchaseOrder {
  id: string;
  ownerId: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseStatus;
  itemCount: number;
  totalAmount: number;
  itemsSummary: string;
  notes: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PurchaseItem {
  id: string;
  ownerId: string;
  purchaseId: string;
  bookId: string;
  bookTitle: string;
  isbn: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseCartLine {
  bookId: string;
  bookTitle: string;
  isbn: string;
  quantity: number;
  unitCost: number;
}

export interface Sale {
  id: string;
  ownerId: string;
  receiptNumber: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  discountPercent: number;
  itemCount: number;
  totalAmount: number;
  totalCost: number;
  itemsSummary: string;
  status: SaleStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SaleItem {
  id: string;
  ownerId: string;
  saleId: string;
  bookId: string;
  bookTitle: string;
  isbn: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
}

export interface SaleCartLine {
  bookId: string;
  bookTitle: string;
  isbn: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  maxStock: number;
}

export interface StockMovement {
  id: string;
  ownerId: string;
  bookId: string;
  bookTitle: string;
  type: MovementType;
  quantityDelta: number;
  stockAfter: number;
  reference: string;
  reason: string;
  createdAt: Timestamp;
}

export type NavTab = 'dashboard' | 'inventory' | 'purchases' | 'sales' | 'movements';
