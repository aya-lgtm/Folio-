import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  generateDocumentId,
  generateReferenceCode,
  roundMoney,
  sanitizeIsbn,
  truncateString,
} from '../lib/formatters';
import { isValidExternalImageUrl, isValidPhotoDataUrl } from '../lib/imageUtils';
import {
  Book,
  BookInput,
  FIELD_LIMITS,
  PACK_LABELS,
  PackLabel,
  PaymentMethod,
  PurchaseCartLine,
  PurchaseItem,
  PurchaseOrder,
  Sale,
  SaleCartLine,
  SaleItem,
  Supplier,
  SupplierInput,
  UserProfile,
} from '../types/bookstore';

function normalizePack(input: { packLabel?: PackLabel; unitsPerPack?: number }): {
  packLabel: PackLabel;
  unitsPerPack: number;
} {
  const label: PackLabel = PACK_LABELS.includes(input.packLabel as PackLabel)
    ? (input.packLabel as PackLabel)
    : 'Unité';
  if (label === 'Unité') return { packLabel: 'Unité', unitsPerPack: 1 };
  const units = Math.min(100000, Math.max(1, Math.round(Number(input.unitsPerPack) || 1)));
  return { packLabel: label, unitsPerPack: units };
}

export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const payload = {
      uid: user.uid,
      displayName: truncateString(user.displayName || 'Libraire', 120),
      email: truncateString(user.email || '', 200),
      bookstoreName: 'Ma Librairie',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const createdSnap = await getDoc(ref);
    return createdSnap.exists() ? (createdSnap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBookstoreName(uid: string, bookstoreName: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      bookstoreName: truncateString(bookstoreName || 'Ma Librairie', 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createBook(uid: string, input: BookInput): Promise<string> {
  const bookId = generateDocumentId('bk');
  const path = `books/${bookId}`;
  const cleanIsbn = sanitizeIsbn(input.isbn);
  if (cleanIsbn.length < FIELD_LIMITS.isbnMin) {
    throw new Error('Le code article / ISBN doit contenir au moins 3 caractères valides.');
  }
  const cleanPhotoData = (input.photoData || '').trim();
  const cleanImageUrl = cleanPhotoData ? '' : (input.imageUrl || '').trim();
  if (cleanImageUrl && !isValidExternalImageUrl(cleanImageUrl)) {
    throw new Error('L’URL de la photo doit commencer par https:// ou http:// (max 500 caractères).');
  }
  if (cleanPhotoData && !isValidPhotoDataUrl(cleanPhotoData)) {
    throw new Error('Le format ou la taille de la photo importée est invalide.');
  }

  if (Math.round(input.salePrice * 100) < Math.round(input.purchasePrice * 100)) {
    throw new Error('Le prix de vente ne peut pas être inférieur au prix d’achat.');
  }

  const initialStock = Math.max(0, Math.round(input.stockQty));
  const minStock = Math.max(0, Math.round(input.minStock));

  try {
    const batch = writeBatch(db);
    const bookRef = doc(db, 'books', bookId);
    batch.set(bookRef, {
      ownerId: uid,
      isbn: cleanIsbn,
      title: truncateString(input.title, FIELD_LIMITS.titleMax),
      author: truncateString(input.author, FIELD_LIMITS.authorMax),
      publisher: truncateString(input.publisher || '', FIELD_LIMITS.publisherMax),
      category: input.category,
      purchasePrice: roundMoney(Math.max(0, input.purchasePrice)),
      salePrice: roundMoney(Math.max(0, input.salePrice)),
      stockQty: initialStock,
      minStock,
      shelfLocation: truncateString(input.shelfLocation || '', FIELD_LIMITS.shelfLocationMax),
      ...normalizePack(input),
      imageUrl: cleanImageUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (cleanPhotoData) {
      batch.set(doc(db, 'bookPhotos', bookId), {
        ownerId: uid,
        bookId,
        dataUrl: cleanPhotoData,
        updatedAt: serverTimestamp(),
      });
    }

    if (initialStock > 0) {
      const movId = generateDocumentId('mov');
      batch.set(doc(db, 'stockMovements', movId), {
        ownerId: uid,
        bookId,
        bookTitle: truncateString(input.title, FIELD_LIMITS.titleMax),
        type: 'adjustment',
        quantityDelta: initialStock,
        stockAfter: initialStock,
        reference: generateReferenceCode('INIT'),
        reason: 'Stock initial à la création de fiche',
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return bookId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBook(
  uid: string,
  bookId: string,
  input: Omit<BookInput, 'stockQty'>,
  hadPhoto = false
): Promise<void> {
  const path = `books/${bookId}`;
  const cleanIsbn = sanitizeIsbn(input.isbn);
  if (cleanIsbn.length < FIELD_LIMITS.isbnMin) {
    throw new Error('Le code article / ISBN doit contenir au moins 3 caractères valides.');
  }
  if (Math.round(input.salePrice * 100) < Math.round(input.purchasePrice * 100)) {
    throw new Error('Le prix de vente ne peut pas être inférieur au prix d’achat.');
  }
  const cleanPhotoData = (input.photoData || '').trim();
  const cleanImageUrl = cleanPhotoData ? '' : (input.imageUrl || '').trim();
  if (cleanImageUrl && !isValidExternalImageUrl(cleanImageUrl)) {
    throw new Error('L’URL de la photo doit commencer par https:// ou http:// (max 500 caractères).');
  }
  if (cleanPhotoData && !isValidPhotoDataUrl(cleanPhotoData)) {
    throw new Error('Le format ou la taille de la photo importée est invalide.');
  }

  try {
    const photoRef = doc(db, 'bookPhotos', bookId);
    const batch = writeBatch(db);

    batch.update(doc(db, 'books', bookId), {
      isbn: cleanIsbn,
      title: truncateString(input.title, FIELD_LIMITS.titleMax),
      author: truncateString(input.author, FIELD_LIMITS.authorMax),
      publisher: truncateString(input.publisher || '', FIELD_LIMITS.publisherMax),
      category: input.category,
      purchasePrice: roundMoney(Math.max(0, input.purchasePrice)),
      salePrice: roundMoney(Math.max(0, input.salePrice)),
      minStock: Math.max(0, Math.round(input.minStock)),
      shelfLocation: truncateString(input.shelfLocation || '', FIELD_LIMITS.shelfLocationMax),
      ...normalizePack(input),
      imageUrl: cleanImageUrl,
      updatedAt: serverTimestamp(),
    });

    if (cleanPhotoData) {
      batch.set(photoRef, {
        ownerId: uid,
        bookId,
        dataUrl: cleanPhotoData,
        updatedAt: serverTimestamp(),
      });
    } else if (hadPhoto) {
      batch.delete(photoRef);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBook(bookId: string, hasPhoto = false): Promise<void> {
  const path = `books/${bookId}`;
  try {
    const photoRef = doc(db, 'bookPhotos', bookId);
    // On ne lit pas la photo : les règles refusent la lecture d'un document inexistant.
    if (hasPhoto) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'books', bookId));
      batch.delete(photoRef);
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'books', bookId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adjustBookStock(
  uid: string,
  book: Book,
  delta: number,
  reason: string
): Promise<void> {
  const roundedDelta = Math.round(delta);
  if (roundedDelta === 0) return;

  const path = `books/${book.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const bookRef = doc(db, 'books', book.id);
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists()) {
        throw new Error('Livre introuvable dans le catalogue.');
      }
      const current = bookSnap.data() as Book;
      const nextStock = current.stockQty + roundedDelta;
      if (nextStock < 0) {
        throw new Error(`Le stock ne peut pas être négatif (actuel : ${current.stockQty}).`);
      }

      tx.update(bookRef, {
        stockQty: nextStock,
        updatedAt: serverTimestamp(),
      });

      const movRef = doc(db, 'stockMovements', generateDocumentId('mov'));
      tx.set(movRef, {
        ownerId: uid,
        bookId: book.id,
        bookTitle: truncateString(current.title, FIELD_LIMITS.titleMax),
        type: 'adjustment',
        quantityDelta: roundedDelta,
        stockAfter: nextStock,
        reference: generateReferenceCode('AJU'),
        reason: truncateString(reason || 'Ajustement manuel d’inventaire', FIELD_LIMITS.reasonMax),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('stock ne peut pas')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createSupplier(uid: string, input: SupplierInput): Promise<string> {
  const supplierId = generateDocumentId('sup');
  const path = `suppliers/${supplierId}`;
  try {
    await setDoc(doc(db, 'suppliers', supplierId), {
      ownerId: uid,
      name: truncateString(input.name, FIELD_LIMITS.supplierNameMax),
      contactName: truncateString(input.contactName || '', FIELD_LIMITS.contactNameMax),
      email: truncateString(input.email || '', FIELD_LIMITS.emailMax),
      phone: truncateString(input.phone || '', FIELD_LIMITS.phoneMax),
      leadTimeDays: Math.max(0, Math.min(365, Math.round(input.leadTimeDays))),
      notes: truncateString(input.notes || '', FIELD_LIMITS.notesMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return supplierId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const STORE_SUPPLIER_NAME = 'Achat en magasin';

/**
 * Fournisseur par défaut pour les achats faits en personne (sans fournisseur précis).
 * Créé automatiquement la première fois ; on ne le relit pas (les règles refusent la
 * lecture d'un document inexistant), on s'appuie sur la liste déjà chargée.
 */
export async function ensureStoreSupplier(uid: string, suppliers: Supplier[]): Promise<Supplier> {
  const supplierId = `sup_magasin_${uid}`.slice(0, 128);
  const found = suppliers.find((sup) => sup.id === supplierId);
  if (found) return found;
  try {
    await setDoc(doc(db, 'suppliers', supplierId), {
      ownerId: uid,
      name: STORE_SUPPLIER_NAME,
      contactName: '',
      email: '',
      phone: '',
      leadTimeDays: 0,
      notes: 'Créé automatiquement pour les achats faits en personne.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `suppliers/${supplierId}`);
  }
  return { id: supplierId, ownerId: uid, name: STORE_SUPPLIER_NAME } as Supplier;
}

export async function updateSupplier(supplierId: string, input: SupplierInput): Promise<void> {
  const path = `suppliers/${supplierId}`;
  try {
    await updateDoc(doc(db, 'suppliers', supplierId), {
      name: truncateString(input.name, FIELD_LIMITS.supplierNameMax),
      contactName: truncateString(input.contactName || '', FIELD_LIMITS.contactNameMax),
      email: truncateString(input.email || '', FIELD_LIMITS.emailMax),
      phone: truncateString(input.phone || '', FIELD_LIMITS.phoneMax),
      leadTimeDays: Math.max(0, Math.min(365, Math.round(input.leadTimeDays))),
      notes: truncateString(input.notes || '', FIELD_LIMITS.notesMax),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSupplier(supplierId: string): Promise<void> {
  const path = `suppliers/${supplierId}`;
  try {
    await deleteDoc(doc(db, 'suppliers', supplierId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mergePurchaseLines(lines: PurchaseCartLine[]): PurchaseCartLine[] {
  const map = new Map<string, PurchaseCartLine>();
  for (const line of lines) {
    const qty = Math.max(1, Math.round(line.quantity));
    const cost = roundMoney(Math.max(0, line.unitCost));
    const existing = map.get(line.bookId);
    if (existing) {
      existing.quantity += qty;
      existing.unitCost = cost;
    } else {
      map.set(line.bookId, {
        ...line,
        quantity: qty,
        unitCost: cost,
      });
    }
  }
  return Array.from(map.values());
}

export async function createPurchaseOrder(
  uid: string,
  supplier: Supplier,
  rawLines: PurchaseCartLine[],
  status: 'ordered' | 'received',
  notes: string
): Promise<string> {
  const lines = mergePurchaseLines(rawLines);
  if (lines.length === 0) {
    throw new Error('Ajoutez au moins un livre au bon d’achat.');
  }

  const purchaseId = generateDocumentId('po');
  const orderNumber = generateReferenceCode('ACH');
  const path = `purchases/${purchaseId}`;

  const itemCount = lines.reduce((acc, l) => acc + l.quantity, 0);
  const totalAmount = roundMoney(lines.reduce((acc, l) => acc + l.quantity * l.unitCost, 0));
  const summaryRaw =
    lines.length === 1
      ? `${lines[0].quantity}× ${lines[0].bookTitle}`
      : `${lines[0].quantity}× ${lines[0].bookTitle} (+${lines.length - 1} autre${lines.length - 1 > 1 ? 's' : ''})`;
  const itemsSummary = truncateString(summaryRaw, FIELD_LIMITS.summaryMax);

  try {
    await runTransaction(db, async (tx) => {
      // Read phase first (required by Firestore transactions)
      const bookSnapshots = new Map<string, Book>();
      for (const line of lines) {
        const snap = await tx.get(doc(db, 'books', line.bookId));
        if (!snap.exists()) {
          throw new Error(`Livre introuvable : ${line.bookTitle}`);
        }
        bookSnapshots.set(line.bookId, { ...(snap.data() as Omit<Book, 'id'>), id: snap.id });
      }

      const poRef = doc(db, 'purchases', purchaseId);
      tx.set(poRef, {
        ownerId: uid,
        orderNumber,
        supplierId: supplier.id,
        supplierName: truncateString(supplier.name, FIELD_LIMITS.supplierNameMax),
        status,
        itemCount,
        totalAmount,
        itemsSummary,
        notes: truncateString(notes || '', FIELD_LIMITS.notesMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const itemId = generateDocumentId(`pi${i}`);
        const itemRef = doc(db, 'purchases', purchaseId, 'items', itemId);
        tx.set(itemRef, {
          ownerId: uid,
          purchaseId,
          bookId: line.bookId,
          bookTitle: truncateString(line.bookTitle, FIELD_LIMITS.titleMax),
          isbn: truncateString(line.isbn, FIELD_LIMITS.isbnMax),
          quantity: line.quantity,
          unitCost: line.unitCost,
          lineTotal: roundMoney(line.quantity * line.unitCost),
        });

        if (status === 'received') {
          const currentBook = bookSnapshots.get(line.bookId)!;
          const nextStock = currentBook.stockQty + line.quantity;
          tx.update(doc(db, 'books', line.bookId), {
            stockQty: nextStock,
            purchasePrice: line.unitCost,
            updatedAt: serverTimestamp(),
          });

          const movRef = doc(db, 'stockMovements', generateDocumentId(`mov${i}`));
          tx.set(movRef, {
            ownerId: uid,
            bookId: line.bookId,
            bookTitle: truncateString(line.bookTitle, FIELD_LIMITS.titleMax),
            type: 'purchase',
            quantityDelta: line.quantity,
            stockAfter: nextStock,
            reference: orderNumber,
            reason: truncateString(`Réception ${supplier.name}`, FIELD_LIMITS.reasonMax),
            createdAt: serverTimestamp(),
          });
        }
      }
    });

    return purchaseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getPurchaseItems(uid: string, purchaseId: string): Promise<PurchaseItem[]> {
  const path = `purchases/${purchaseId}/items`;
  try {
    const q = query(
      collection(db, 'purchases', purchaseId, 'items'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function receivePurchaseOrder(uid: string, purchase: PurchaseOrder): Promise<void> {
  const items = await getPurchaseItems(uid, purchase.id);
  if (items.length === 0) {
    throw new Error('Ce bon d’achat ne contient aucune ligne à réceptionner.');
  }
  const path = `purchases/${purchase.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const poRef = doc(db, 'purchases', purchase.id);
      const poSnap = await tx.get(poRef);
      if (!poSnap.exists()) {
        throw new Error('Bon d’achat introuvable.');
      }
      const poData = poSnap.data() as PurchaseOrder;
      if (poData.status !== 'ordered') {
        throw new Error('Ce bon d’achat a déjà été traité.');
      }

      const bookSnapshots = new Map<string, Book>();
      for (const item of items) {
        const bSnap = await tx.get(doc(db, 'books', item.bookId));
        if (bSnap.exists()) {
          bookSnapshots.set(item.bookId, { ...(bSnap.data() as Omit<Book, 'id'>), id: bSnap.id });
        }
      }

      tx.update(poRef, {
        status: 'received',
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const currentBook = bookSnapshots.get(item.bookId);
        if (!currentBook) continue;
        const nextStock = currentBook.stockQty + item.quantity;
        tx.update(doc(db, 'books', item.bookId), {
          stockQty: nextStock,
          purchasePrice: item.unitCost,
          updatedAt: serverTimestamp(),
        });

        const movRef = doc(db, 'stockMovements', generateDocumentId(`mov${i}`));
        tx.set(movRef, {
          ownerId: uid,
          bookId: item.bookId,
          bookTitle: truncateString(item.bookTitle, FIELD_LIMITS.titleMax),
          type: 'purchase',
          quantityDelta: item.quantity,
          stockAfter: nextStock,
          reference: purchase.orderNumber,
          reason: truncateString(`Réception ${purchase.supplierName}`, FIELD_LIMITS.reasonMax),
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelPurchaseOrder(purchaseId: string): Promise<void> {
  const path = `purchases/${purchaseId}`;
  try {
    await updateDoc(doc(db, 'purchases', purchaseId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mergeSaleLines(lines: SaleCartLine[]): SaleCartLine[] {
  const map = new Map<string, SaleCartLine>();
  for (const line of lines) {
    const qty = Math.max(1, Math.round(line.quantity));
    const existing = map.get(line.bookId);
    if (existing) {
      existing.quantity += qty;
    } else {
      map.set(line.bookId, { ...line, quantity: qty });
    }
  }
  return Array.from(map.values());
}

export async function createSale(
  uid: string,
  rawLines: SaleCartLine[],
  customerName: string,
  paymentMethod: PaymentMethod,
  discountPercent: number
): Promise<{ saleId: string; receiptNumber: string }> {
  const lines = mergeSaleLines(rawLines);
  if (lines.length === 0) {
    throw new Error('Le panier de vente est vide.');
  }
  const cleanDiscount = Math.max(0, Math.min(100, roundMoney(discountPercent)));
  const saleId = generateDocumentId('sl');
  const receiptNumber = generateReferenceCode('VTE');
  const path = `sales/${saleId}`;

  try {
    await runTransaction(db, async (tx) => {
      const bookSnapshots = new Map<string, Book>();
      for (const line of lines) {
        const bSnap = await tx.get(doc(db, 'books', line.bookId));
        if (!bSnap.exists()) {
          throw new Error(`Ouvrage introuvable : ${line.bookTitle}`);
        }
        const bData = { ...(bSnap.data() as Omit<Book, 'id'>), id: bSnap.id };
        if (bData.stockQty < line.quantity) {
          throw new Error(
            `Stock insuffisant pour « ${bData.title} » (${bData.stockQty} disponible${bData.stockQty > 1 ? 's' : ''}).`
          );
        }
        bookSnapshots.set(line.bookId, bData);
      }

      const subtotal = lines.reduce((acc, l) => acc + l.quantity * l.unitPrice, 0);
      const totalAmount = roundMoney(subtotal * (1 - cleanDiscount / 100));
      const totalCost = roundMoney(
        lines.reduce((acc, l) => {
          const b = bookSnapshots.get(l.bookId)!;
          return acc + l.quantity * b.purchasePrice;
        }, 0)
      );
      const itemCount = lines.reduce((acc, l) => acc + l.quantity, 0);
      const summaryRaw =
        lines.length === 1
          ? `${lines[0].quantity}× ${lines[0].bookTitle}`
          : `${lines[0].quantity}× ${lines[0].bookTitle} (+${lines.length - 1} autre${lines.length - 1 > 1 ? 's' : ''})`;

      tx.set(doc(db, 'sales', saleId), {
        ownerId: uid,
        receiptNumber,
        customerName: truncateString(customerName.trim() || 'Client comptoir', FIELD_LIMITS.customerNameMax),
        paymentMethod,
        discountPercent: cleanDiscount,
        itemCount,
        totalAmount,
        totalCost,
        itemsSummary: truncateString(summaryRaw, FIELD_LIMITS.summaryMax),
        status: 'completed',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const liveBook = bookSnapshots.get(line.bookId)!;
        const unitPrice = roundMoney(liveBook.salePrice);
        const unitCost = roundMoney(liveBook.purchasePrice);
        const nextStock = liveBook.stockQty - line.quantity;

        const itemId = generateDocumentId(`si${i}`);
        tx.set(doc(db, 'sales', saleId, 'items', itemId), {
          ownerId: uid,
          saleId,
          bookId: line.bookId,
          bookTitle: truncateString(liveBook.title, FIELD_LIMITS.titleMax),
          isbn: truncateString(liveBook.isbn, FIELD_LIMITS.isbnMax),
          quantity: line.quantity,
          unitPrice,
          unitCost,
          lineTotal: roundMoney(line.quantity * unitPrice),
        });

        tx.update(doc(db, 'books', line.bookId), {
          stockQty: nextStock,
          updatedAt: serverTimestamp(),
        });

        const movRef = doc(db, 'stockMovements', generateDocumentId(`mov${i}`));
        tx.set(movRef, {
          ownerId: uid,
          bookId: line.bookId,
          bookTitle: truncateString(liveBook.title, FIELD_LIMITS.titleMax),
          type: 'sale',
          quantityDelta: -line.quantity,
          stockAfter: nextStock,
          reference: receiptNumber,
          reason: truncateString(
            `Vente ${paymentMethod} · ${customerName.trim() || 'Client comptoir'}`,
            FIELD_LIMITS.reasonMax
          ),
          createdAt: serverTimestamp(),
        });
      }
    });

    return { saleId, receiptNumber };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Stock insuffisant')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getSaleItems(uid: string, saleId: string): Promise<SaleItem[]> {
  const path = `sales/${saleId}/items`;
  try {
    const q = query(
      collection(db, 'sales', saleId, 'items'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SaleItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function refundSale(uid: string, sale: Sale): Promise<void> {
  const items = await getSaleItems(uid, sale.id);
  const path = `sales/${sale.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const saleRef = doc(db, 'sales', sale.id);
      const saleSnap = await tx.get(saleRef);
      if (!saleSnap.exists()) {
        throw new Error('Ticket de vente introuvable.');
      }
      const sData = saleSnap.data() as Sale;
      if (sData.status !== 'completed') {
        throw new Error('Cette vente a déjà été remboursée.');
      }

      const bookSnapshots = new Map<string, Book>();
      for (const item of items) {
        const bSnap = await tx.get(doc(db, 'books', item.bookId));
        if (bSnap.exists()) {
          bookSnapshots.set(item.bookId, { ...(bSnap.data() as Omit<Book, 'id'>), id: bSnap.id });
        }
      }

      tx.update(saleRef, {
        status: 'refunded',
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const liveBook = bookSnapshots.get(item.bookId);
        if (!liveBook) continue;
        const nextStock = liveBook.stockQty + item.quantity;

        tx.update(doc(db, 'books', item.bookId), {
          stockQty: nextStock,
          updatedAt: serverTimestamp(),
        });

        const movRef = doc(db, 'stockMovements', generateDocumentId(`mov${i}`));
        tx.set(movRef, {
          ownerId: uid,
          bookId: item.bookId,
          bookTitle: truncateString(item.bookTitle, FIELD_LIMITS.titleMax),
          type: 'adjustment',
          quantityDelta: item.quantity,
          stockAfter: nextStock,
          reference: sale.receiptNumber,
          reason: 'Retour / remboursement client',
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function seedSampleBookstoreData(uid: string): Promise<void> {
  const path = 'books';
  try {
    // Guard against duplicate seeding: check if user already has books
    const existingSnap = await getDocs(
      query(collection(db, 'books'), where('ownerId', '==', uid), limit(1))
    );
    if (!existingSnap.empty) {
      throw new Error('Votre catalogue contient déjà des ouvrages.');
    }

    const batch = writeBatch(db);

    const sampleSuppliers = [
      {
        id: generateDocumentId('sup'),
        name: 'Papeterie Générale du Maghreb',
        contactName: 'Nadia Benali',
        email: 'commandes@pgm-papeterie.ma',
        phone: '05 22 45 18 90',
        leadTimeDays: 2,
        notes: 'Cahiers, stylos, fournitures scolaires & bureau — Franco dès 1 500 DH.',
      },
      {
        id: generateDocumentId('sup'),
        name: 'Sochepress Diffusion',
        contactName: 'Karim Tazi',
        email: 'pro@sochepress.ma',
        phone: '05 22 40 02 23',
        leadTimeDays: 3,
        notes: 'Manuels scolaires, romans, parascolaire et Beaux-Arts.',
      },
    ];

    for (const sup of sampleSuppliers) {
      batch.set(doc(db, 'suppliers', sup.id), {
        ownerId: uid,
        name: sup.name,
        contactName: sup.contactName,
        email: sup.email,
        phone: sup.phone,
        leadTimeDays: sup.leadTimeDays,
        notes: sup.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const sampleBooks: Array<BookInput> = [
      {
        isbn: 'CAH-96-A4',
        title: 'Cahier 96 pages A4 Grands Carreaux',
        author: 'Conquérant',
        publisher: 'Hamelin',
        category: 'Cahiers & Blocs',
        purchasePrice: 7.5,
        salePrice: 12.0,
        stockQty: 45,
        minStock: 15,
        shelfLocation: 'Rayon Cahiers C1',
      },
      {
        isbn: 'BIC-CRISTAL-BL',
        title: 'Stylo Bille Cristal Bleu (Pointe Moyenne)',
        author: 'Bic',
        publisher: 'Société Bic',
        category: 'Écriture & Stylos',
        purchasePrice: 1.5,
        salePrice: 3.0,
        stockQty: 120,
        minStock: 30,
        shelfLocation: 'Comptoir Écriture E1',
      },
      {
        isbn: 'MAPED-12-COL',
        title: 'Boîte de 12 Crayons de Couleur Strong',
        author: 'Maped',
        publisher: 'Maped France',
        category: 'Arts Plastiques & Dessin',
        purchasePrice: 14.0,
        salePrice: 22.0,
        stockQty: 6,
        minStock: 10,
        shelfLocation: 'Rayon Dessin D2',
      },
      {
        isbn: 'GEO-KIT-30',
        title: 'Kit Géométrie 4 Pièces (Règle 30cm, Équerre, Rapporteur)',
        author: 'Maped',
        publisher: 'Maped France',
        category: 'Géométrie & Calcul',
        purchasePrice: 11.0,
        salePrice: 18.0,
        stockQty: 24,
        minStock: 8,
        shelfLocation: 'Rayon Scolaire S1',
      },
      {
        isbn: 'TRS-DBL-NR',
        title: 'Trousse Scolaire Double Compartiment Noire',
        author: 'Oxford',
        publisher: 'Hamelin',
        category: 'Cartables & Trousses',
        purchasePrice: 35.0,
        salePrice: 55.0,
        stockQty: 0,
        minStock: 5,
        shelfLocation: 'Présentoir Rentrée',
      },
      {
        isbn: 'RAM-A4-80G',
        title: 'Ramette Papier A4 80g (500 feuilles)',
        author: 'Navigator',
        publisher: 'The Navigator Co.',
        category: 'Papeterie & Ramettes',
        purchasePrice: 38.0,
        salePrice: 52.0,
        stockQty: 14,
        minStock: 6,
        shelfLocation: 'Réserve Bureau B1',
      },
      {
        isbn: '9782070360024',
        title: "L'Étranger — Édition Poche",
        author: 'Albert Camus',
        publisher: 'Gallimard (Folio)',
        category: 'Livres & Manuels',
        purchasePrice: 24.0,
        salePrice: 38.0,
        stockQty: 12,
        minStock: 4,
        shelfLocation: 'Rayon Livres L1',
      },
    ];

    for (const bk of sampleBooks) {
      const bookId = generateDocumentId('bk');
      batch.set(doc(db, 'books', bookId), {
        ownerId: uid,
        ...bk,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.includes('déjà des ouvrages')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function buildUserCollectionsQueries(uid: string) {
  return {
    booksQuery: query(
      collection(db, 'books'),
      where('ownerId', '==', uid),
      limit(250)
    ),
    bookPhotosQuery: query(
      collection(db, 'bookPhotos'),
      where('ownerId', '==', uid),
      limit(250)
    ),
    suppliersQuery: query(
      collection(db, 'suppliers'),
      where('ownerId', '==', uid),
      limit(100)
    ),
    purchasesQuery: query(
      collection(db, 'purchases'),
      where('ownerId', '==', uid),
      limit(100)
    ),
    salesQuery: query(
      collection(db, 'sales'),
      where('ownerId', '==', uid),
      limit(100)
    ),
    movementsQuery: query(
      collection(db, 'stockMovements'),
      where('ownerId', '==', uid),
      limit(150)
    ),
  };
}
