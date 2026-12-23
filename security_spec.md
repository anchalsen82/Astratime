# Firestore Security Specification — KLU Time Continuous Day Order

## 1. Data Invariants
1. `/settings/dayOrder` is non-PII public university scheduling configuration. Any student/device may `get` it so Continuous Day Order updates apply automatically to all users.
2. Only a verified Admin (`request.auth.token.email_verified == true` AND either email matches the bootstrapped admin `anchalsen82@gmail.com` OR `/admins/{request.auth.uid}` exists) may `create`, `update`, or `delete` `/settings/{settingId}` or `/admins/{adminUid}`.
3. Collection listing (`list`) is denied on both `/settings` and `/admins` since clients only read exact document IDs.
4. Every string, array, and document ID is strictly type-checked and bounded (`semesterName` 1–120 chars, dates match `^\d{4}-\d{2}-\d{2}$`, `startDayOrder` in `[1, 2, 3, 4, 5]`, `holidays <= 120`, `specialWorkingDays <= 100`, `overrides <= 100`, `updatedAt == request.time`, `updatedBy == request.auth.uid`).
5. No shadow/ghost fields are allowed (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` + full blueprint validator on update).

## 2. The "Dirty Dozen" Malicious Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated write to `/settings/dayOrder`.
2. Authenticated non-admin student writes `{ enabled: false }` to `/settings/dayOrder`.
3. Spoofed admin email (`email: 'anchalsen82@gmail.com'`, `email_verified: false`).
4. Shadow/ghost field injection (`{ ..., isSuperAdmin: true }`).
5. Invalid `startDayOrder` (`startDayOrder: 6` or `startDayOrder: 0` or `"3"`).
6. Invalid date format (`semesterStartDate: "21-12-2026"`).
7. Oversized `semesterName` (`"A".repeat(121)`).
8. Oversized `holidays` array (`121` entries — Denial of Wallet guard).
9. Poisoned first element in `holidays` array (`holidays: ["not-a-map"]`).
10. Client-forged `updatedAt` timestamp (not equal to `request.time`).
11. Identity spoofing on `updatedBy` (`updatedBy: "some-other-uid"`).
12. Path ID poisoning (`/settings/bad$id!!`) or `list` query on `/admins`.
