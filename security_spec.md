# SITAB Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Strict RBAC Source of Truth**: Every role check (`ADMIN`, `PETUGAS`, `GURU`, `ORANG_TUA`) is resolved from `/users/{request.auth.uid}` or the verified bootstrapped admin email (`d.gener154@gmail.com` with `email_verified == true`). Client-supplied roles on uninvited registration can NEVER exceed `ORANG_TUA`.
2. **PII Isolation**: `/users/{uid}` (emails) and `/students/{siswaId}` (parent names & phone numbers) are never readable via blanket `isSignedIn()`. `GURU` can only read students/transactions in their `assignedClassIds`; `ORANG_TUA` can only read students/transactions/withdrawals in their `linkedStudentIds`.
3. **Zero-Trust NIS + Nama Lengkap Parent Claim**: `/parentLinks/{claimKey}` forbids `list` completely (`allow list: if false`). A verified parent may only `get` by exact SHA-256 hash of `nis::normalizedName` and can only link a student whose `claimKey` exists in `/parentLinks`.
4. **Petugas Withdrawal Separation**: `PETUGAS` can record `SETORAN` transactions (`JUMLAH_PENARIKAN == 0`) and submit `MENUNGGU` withdrawal requests, but can NEVER create `PENARIKAN` transactions or approve/reject withdrawals.
5. **Immutable Financial Ledger & Audit Trail**: Transactions, withdrawals, and audit logs can NEVER be hard-deleted (`allow delete: if false`). Withdrawals lock once they leave `MENUNGGU` (`DISETUJUI` / `DITOLAK`).
6. **Strict Schema & Size Guards**: Every document ID is validated via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string has explicit `.size()` bounds, every array has `.size() <= 20`, and every write enforces strict `hasAll`/`hasOnly` or `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Assigned Admin Privilege Escalation**: Regular user creates `/users/{ownUid}` with `ROLE: "ADMIN"`.
2. **Email Spoofing Without Verification**: Unverified auth token (`email_verified: false`) attempting admin read/write with `d.gener154@gmail.com`.
3. **Shadow Field Injection on Student Create**: Admin sends extra ghost key `isSuperStudent: true` in `/students/{id}`.
4. **Parent Directory Scraping (`list` on `parentLinks`)**: Authenticated parent executes `list` query on `/parentLinks`.
5. **Cross-Class Teacher Sneak Read**: `GURU` assigned only to `["KLS-1A"]` attempts `get` on student in `KLS-2B`.
6. **Cross-Child Parent Read**: `ORANG_TUA` linked only to `["SIS-1"]` attempts `get` on transaction for `SIS-2`.
7. **Petugas Unauthorized Withdrawal Approval**: `PETUGAS` updates `/withdrawals/{id}` setting `STATUS: "DISETUJUI"`.
8. **Petugas Direct Withdrawal Transaction**: `PETUGAS` creates `/transactions/{id}` with `JENIS_TRANSAKSI: "PENARIKAN"`.
9. **Terminal State Tampering on Approved Withdrawal**: Re-updating a withdrawal whose existing `STATUS` is `"DISETUJUI"`.
10. **Audit Log Deletion / Forgery**: Authenticated user attempts `delete` on `/auditLogs/{id}` or `create` with `USER_ID != request.auth.uid`.
11. **ID Poisoning / Resource Exhaustion**: Attempting `create` on `/students/{200-char-invalid-id}` or oversized `NAMA_SISWA` (> 120 chars).
12. **Self-Role Upgrade on Profile Update**: `ORANG_TUA` updates own `/users/{ownUid}` changing `ROLE` from `"ORANG_TUA"` to `"ADMIN"`.
