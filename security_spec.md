# Security Specification — Folio Librairie

## 1. Data Invariants
1. **Strict Ownership**: Every document in `books`, `suppliers`, `purchases`, `sales`, `stockMovements`, and subcollections (`purchases/{purchaseId}/items`, `sales/{saleId}/items`) MUST carry `ownerId == request.auth.uid` on creation and preserve `ownerId` immutably on updates.
2. **Verified Identity**: All writes and reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User profile documents in `/users/{userId}` (containing `email` and `displayName`) are readable and writable ONLY by the matching `request.auth.uid == userId`.
4. **Relational Integrity & Atomicity**:
   - Every `PurchaseOrder` must reference an existing `supplierId` owned by the same `request.auth.uid`.
   - Every `PurchaseItem` must belong to an existing or batch-created `PurchaseOrder` (`existsAfter`) owned by `request.auth.uid`, and reference an existing `bookId` owned by `request.auth.uid`.
   - Every `SaleItem` must belong to an existing or batch-created `Sale` (`existsAfter`) owned by `request.auth.uid`, and reference an existing `bookId` owned by `request.auth.uid`.
   - Every `StockMovement` must reference an existing `bookId` owned by `request.auth.uid` and is append-only (no update or delete).
5. **Terminal State Locking**:
   - Once a `PurchaseOrder` reaches `status == 'received'` or `status == 'cancelled'`, it cannot transition again.
   - Once a `Sale` reaches `status == 'refunded'`, it cannot transition again.
6. **Temporal & Numeric Integrity**:
   - `createdAt == request.time` on create and is immutable on update.
   - `updatedAt == request.time` on create and update.
   - Prices (`purchasePrice`, `salePrice`, `unitCost`, `unitPrice`, `totalAmount`) are non-negative numbers; `stockQty >= 0`, `minStock >= 0`, `quantity > 0`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Book Create**: `{ ownerId: "other_user_uid", isbn: "9782070360024", ... }` -> **PERMISSION_DENIED**.
2. **Unverified Email Write**: Authenticated token with `email_verified: false` writing to `/books/b1` -> **PERMISSION_DENIED**.
3. **PII Cross-Read**: User A calling `get(/users/userB)` -> **PERMISSION_DENIED**.
4. **Shadow Field Injection**: Creating a book with an extra ghost key `{ ..., isAdmin: true }` -> **PERMISSION_DENIED** (`hasOnly` check).
5. **Path ID Poisoning**: Creating `/books/` with a 200-char ID or invalid characters (`foo$bar`) -> **PERMISSION_DENIED** (`isValidId`).
6. **Negative Stock Injection**: Updating `/books/b1` with `stockQty: -5` -> **PERMISSION_DENIED**.
7. **Timestamp Forgery**: Creating a sale with `createdAt` set to a past client timestamp instead of `request.time` -> **PERMISSION_DENIED**.
8. **Immutable Field Tampering**: Updating a book while changing `ownerId` or `createdAt` -> **PERMISSION_DENIED**.
9. **Orphaned Purchase Order**: Creating `/purchases/p1` referencing a `supplierId` that does not exist or belongs to another user -> **PERMISSION_DENIED**.
10. **Terminal State Bypass**: Updating a `'received'` purchase order back to `'ordered'` -> **PERMISSION_DENIED**.
11. **Stock Movement Tampering**: Attempting to update or delete an audit entry in `/stockMovements/m1` -> **PERMISSION_DENIED**.
12. **Blanket List Query Scraping**: Calling `list` on `/books` without `where('ownerId', '==', uid)` -> **PERMISSION_DENIED** (`resource.data.ownerId == request.auth.uid`).
