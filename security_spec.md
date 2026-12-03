# Security Specification (Firestore Rules TDD)

## 1. Data Invariants

1. **PII Isolation (`/users/{userId}`)**: A user profile document contains `email` and `displayName` and is strictly private (`allow get` only when `request.auth.uid == userId`; `allow list: if false` to prevent profile enumeration).
2. **Master Gate (`/users/{userId}/taskNotes/{taskNoteId}`)**: Every `taskNote` document is strictly subordinate to `/users/{userId}` (verified via `exists()` on create/update) and must enforce `ownerId == request.auth.uid` and `userId == request.auth.uid`.
3. **Strict Shape & Size Bounds**: Unknown fields (`shadow fields`) are rejected using `keys().hasAll(...)` and `keys().hasOnly(...)` on create, and `diff(...).affectedKeys().hasOnly(...)` on update. Every string property enforces explicit `.size()` limits matching `firebase-blueprint.json`.
4. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, `googleTaskId`, `taskListId`, and `createdAt` cannot be modified after creation. All `createdAt` (create) and `updatedAt` (create/update) values must equal `request.time`.
5. **Terminal State Locking**: Once a `TaskNote` transitions to `status == 'archived'`, no further updates are permitted.
6. **Verified Email Requirement**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
7. **Secure List Queries**: `allow list` on `taskNotes` validates `resource.data.ownerId == request.auth.uid` directly without `get()` or `exists()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Read**: Read `/users/userA` with `auth = null`.
2. **Cross-User PII Read**: Read `/users/userA` while authenticated as `userB`.
3. **Blanket User List**: List `/users` while authenticated as `userA`.
4. **Unverified Email Write**: Create `/users/userA` when `request.auth.token.email_verified == false`.
5. **Identity Spoofing on Profile**: Create `/users/userA` with `{ uid: "userB", ... }` while authenticated as `userA`.
6. **Shadow Field Injection**: Create `/users/userA` with an extra field `{ isAdmin: true }`.
7. **Invalid Document ID Poisoning**: Create `/users/userA/taskNotes/bad..id` or a 200-char document ID.
8. **Orphaned TaskNote (Missing Parent)**: Create `/users/userA/taskNotes/note1` when `/users/userA` does not exist.
9. **Client-Spoofed Timestamp**: Create `/users/userA/taskNotes/note1` with a hardcoded past `createdAt` instead of `serverTimestamp()`.
10. **Immutable Field Tampering**: Update `taskNotes/note1` changing `ownerId` or `googleTaskId`.
11. **Oversized Value Poisoning**: Update `taskNotes/note1` setting `notes` to a 2,500-character string (> 1000 maxLength).
12. **Mutation After Terminal Archive**: Update `taskNotes/note1` after `existing().status == 'archived'`.
