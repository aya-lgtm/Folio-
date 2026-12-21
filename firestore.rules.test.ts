/**
 * Security Rule Verification Spec for Folio Librairie
 * Verifies the "Dirty Dozen" adversarial payloads against DRAFT_firestore.rules / firestore.rules
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  description: string;
  payload?: Record<string, unknown>;
}

export const dirtyDozenTestCases: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Book Create',
    collectionPath: '/books/book_spoof_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Authenticated user attempts to create a book with another ownerId.',
    payload: { ownerId: 'attacker_other_uid', isbn: '9782070360024', title: 'L Étranger' },
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    collectionPath: '/books/book_unverified',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'User with email_verified == false attempts to write a book.',
  },
  {
    id: 3,
    name: 'PII Cross-Read',
    collectionPath: '/users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    description: 'User A attempts to read private profile containing email of User B.',
  },
  {
    id: 4,
    name: 'Shadow Field Injection',
    collectionPath: '/books/book_shadow',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Create payload includes extra ghost field isAdmin: true rejected by hasOnly.',
    payload: { isAdmin: true },
  },
  {
    id: 5,
    name: 'Path ID Poisoning',
    collectionPath: '/books/invalid$id_with_special_chars',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Invalid document ID rejected by isValidId regex guard.',
  },
  {
    id: 6,
    name: 'Negative Stock Injection',
    collectionPath: '/books/book_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Update sets stockQty to -5, rejected by isValidBook.',
    payload: { stockQty: -5 },
  },
  {
    id: 7,
    name: 'Timestamp Forgery',
    collectionPath: '/sales/sale_forged',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Client supplies past createdAt timestamp instead of request.time.',
  },
  {
    id: 8,
    name: 'Immutable Field Tampering',
    collectionPath: '/books/book_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Update attempts to change ownerId or createdAt on an existing book.',
  },
  {
    id: 9,
    name: 'Orphaned Purchase Order',
    collectionPath: '/purchases/po_orphan',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Purchase order references non-existent or foreign supplierId.',
  },
  {
    id: 10,
    name: 'Terminal State Bypass',
    collectionPath: '/purchases/po_received',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Attempt to revert a received purchase order back to ordered.',
    payload: { status: 'ordered' },
  },
  {
    id: 11,
    name: 'Stock Movement Tampering',
    collectionPath: '/stockMovements/mov_1',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    description: 'Attempt to delete or mutate immutable stock movement audit entry.',
  },
  {
    id: 12,
    name: 'Blanket List Query Scraping',
    collectionPath: '/books',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    description: 'Query without ownerId == auth.uid filter is rejected by rule-side resource check.',
  },
];
