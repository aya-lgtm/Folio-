import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { onSnapshot } from 'firebase/firestore';
import { auth, handleFirestoreError, OperationType } from './lib/firebase';
import {
  buildUserCollectionsQueries,
  ensureUserProfile,
  seedSampleBookstoreData,
  updateBookstoreName,
} from './services/bookstoreService';
import {
  Book,
  BookPhoto,
  NavTab,
  PurchaseOrder,
  Sale,
  StockMovement,
  Supplier,
  UserProfile,
} from './types/bookstore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { SidebarLayout } from './components/SidebarLayout';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { PurchasesView } from './components/PurchasesView';
import { SalesView } from './components/SalesView';
import { MovementsView } from './components/MovementsView';

function BookstoreWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [books, setBooks] = useState<Book[]>([]);
  const [bookPhotos, setBookPhotos] = useState<Record<string, string>>({});
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<PurchaseOrder[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Cross-view triggers
  const [createBookSignal, setCreateBookSignal] = useState(0);
  const [createPurchaseSignal, setCreatePurchaseSignal] = useState(0);
  const [preselectedRestockBook, setPreselectedRestockBook] = useState<Book | null>(null);
  const [preselectedSellBook, setPreselectedSellBook] = useState<Book | null>(null);

  // 1. Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const prof = await ensureUserProfile(nextUser);
          setProfile(prof);
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
        setBooks([]);
        setBookPhotos({});
        setSuppliers([]);
        setPurchases([]);
        setSales([]);
        setMovements([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // 2. Live Firestore listeners (only active when authReady && user.uid)
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const queries = buildUserCollectionsQueries(uid);
    let resolvedCount = 0;
    const markLoaded = () => {
      resolvedCount += 1;
      if (resolvedCount >= 5) setDataLoading(false);
    };

    const unsubBooks = onSnapshot(
      queries.booksQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Book, 'id'>) }));
        list.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
        setBooks(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'books')
    );

    const unsubBookPhotos = onSnapshot(
      queries.bookPhotosQuery,
      (snap) => {
        const map: Record<string, string> = {};
        for (const d of snap.docs) {
          const data = d.data() as Omit<BookPhoto, 'id'>;
          if (data.dataUrl) {
            map[data.bookId || d.id] = data.dataUrl;
          }
        }
        setBookPhotos(map);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'bookPhotos')
    );

    const unsubSuppliers = onSnapshot(
      queries.suppliersQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }));
        list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        setSuppliers(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'suppliers')
    );

    const unsubPurchases = onSnapshot(
      queries.purchasesQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PurchaseOrder, 'id'>),
        }));
        list.sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setPurchases(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'purchases')
    );

    const unsubSales = onSnapshot(
      queries.salesQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Sale, 'id'>) }));
        list.sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setSales(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'sales')
    );

    const unsubMovements = onSnapshot(
      queries.movementsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StockMovement, 'id'>),
        }));
        list.sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setMovements(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'stockMovements')
    );

    return () => {
      unsubBooks();
      unsubBookPhotos();
      unsubSuppliers();
      unsubPurchases();
      unsubSales();
      unsubMovements();
    };
  }, [authReady, uid]);

  const lowStockCount = useMemo(
    () => books.filter((b) => b.stockQty <= b.minStock).length,
    [books]
  );
  const pendingOrdersCount = useMemo(
    () => purchases.filter((p) => p.status === 'ordered').length,
    [purchases]
  );

  async function handleRenameStore(newName: string) {
    if (!uid) return;
    await updateBookstoreName(uid, newName);
    setProfile((prev) => (prev ? { ...prev, bookstoreName: newName } : prev));
  }

  async function handleSeedDemo() {
    if (!uid) return;
    setSeeding(true);
    try {
      await seedSampleBookstoreData(uid);
    } finally {
      setSeeding(false);
    }
  }

  function handlePrimaryTopAction() {
    if (activeTab === 'inventory') {
      setCreateBookSignal((s) => s + 1);
    } else if (activeTab === 'purchases') {
      setCreatePurchaseSignal((s) => s + 1);
    } else {
      setActiveTab('sales');
    }
  }

  const primaryActionLabel =
    activeTab === 'inventory'
      ? 'Nouvel article'
      : activeTab === 'purchases'
        ? 'Entrée de stock'
        : 'Nouvelle vente';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Chargement de l&apos;espace librairie…</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const bookstoreName = profile?.bookstoreName || 'Ma Librairie';

  return (
    <SidebarLayout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      bookstoreName={bookstoreName}
      onRenameStore={handleRenameStore}
      userEmail={user.email || ''}
      userDisplayName={user.displayName || 'Libraire'}
      lowStockCount={lowStockCount}
      pendingOrdersCount={pendingOrdersCount}
      onSignOut={() => signOut(auth)}
      primaryActionLabel={primaryActionLabel}
      onPrimaryAction={handlePrimaryTopAction}
    >
      {activeTab === 'dashboard' && (
        <DashboardView
          books={books}
          bookPhotos={bookPhotos}
          purchases={purchases}
          sales={sales}
          movements={movements}
          loading={dataLoading}
          onNavigate={setActiveTab}
          onQuickRestock={(book) => {
            setPreselectedRestockBook(book);
            setActiveTab('purchases');
          }}
          onSeedDemoData={handleSeedDemo}
          seeding={seeding}
        />
      )}

      {activeTab === 'inventory' && (
        <InventoryView
          uid={user.uid}
          books={books}
          bookPhotos={bookPhotos}
          loading={dataLoading}
          openCreateModalSignal={createBookSignal}
          onQuickSell={(book) => {
            setPreselectedSellBook(book);
            setActiveTab('sales');
          }}
          onQuickRestock={(book) => {
            setPreselectedRestockBook(book);
            setActiveTab('purchases');
          }}
        />
      )}

      {activeTab === 'purchases' && (
        <PurchasesView
          uid={user.uid}
          books={books}
          bookPhotos={bookPhotos}
          suppliers={suppliers}
          purchases={purchases}
          loading={dataLoading}
          preselectedRestockBook={preselectedRestockBook}
          onClearPreselectedBook={() => setPreselectedRestockBook(null)}
          openCreatePurchaseSignal={createPurchaseSignal}
        />
      )}

      {activeTab === 'sales' && (
        <SalesView
          uid={user.uid}
          books={books}
          bookPhotos={bookPhotos}
          sales={sales}
          bookstoreName={bookstoreName}
          loading={dataLoading}
          preselectedSellBook={preselectedSellBook}
          onClearPreselectedBook={() => setPreselectedSellBook(null)}
        />
      )}

      {activeTab === 'movements' && (
        <MovementsView movements={movements} loading={dataLoading} />
      )}
    </SidebarLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BookstoreWorkspace />
    </ErrorBoundary>
  );
}
