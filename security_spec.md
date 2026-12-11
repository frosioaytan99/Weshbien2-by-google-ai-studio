# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. Every document in `/users/{userId}` and `/workspace_bookmarks/{bookmarkId}` must have `ownerId == request.auth.uid`.
2. Users must have a verified email (`request.auth.token.email_verified == true`) to perform writes.
3. No PII (`email`, `phone`, `address`) is stored in public or shared Firestore paths.
4. All document IDs (`userId`, `bookmarkId`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. All string fields enforce explicit `.size()` bounds and enum allowlists; all timestamps require `request.time`.
6. Updates only allow explicit `affectedKeys().hasOnly(...)` fields and keep `ownerId` immutable.

## 2. Dirty Dozen Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/uid123`.
2. Unauthenticated write on `/workspace_bookmarks/bm1`.
3. Cross-user read (`list` without `where('ownerId', '==', uid)`) on `/workspace_bookmarks`.
4. Spoofed `ownerId` on create (`/workspace_bookmarks/bm1` with `ownerId: "victimUid"`).
5. Shadow field injection (`{ ownerId: uid, product: "drive", resourceId: "1", title: "x", isAdmin: true, createdAt: serverTimestamp }`).
6. Unverified email write (`email_verified: false` attempting create on `/users/{uid}`).
7. Path variable poisoning (`/workspace_bookmarks/../../../etc/passwd` or 500-char ID).
8. Client-forged timestamp (`createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`).
9. Type confusion on enum (`product: "evil_service"` or `themeMode: 123`).
10. Oversized string payload (`title` > 160 chars or `url` > 512 chars).
11. Ownership transfer on update (`update` changing `ownerId` from `uid` to `otherUid`).
12. Unlisted collection access (`/secret_tokens/doc1` blocked by catch-all deny rule).
