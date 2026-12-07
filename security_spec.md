# Security Specification & Payload-First Verification

## 1. Core Data Invariants
1. **PII Isolation**: `users/{userId}`, `appointments/{appointmentId}`, and `notifications/{notificationId}` are readable and queryable (`get` / `list`) strictly by their owner (`request.auth.uid`) or a verified Admin (`isAdmin()`).
2. **Prevent Self-Assigned Admin**: Users registering in `users/{userId}` can only set `role: "patient"` and cannot create or modify `admins/{adminId}` documents.
3. **Atomic Slot Locking**: Creating an `appointments/{appointmentId}` document requires `getAfter()` verification that the linked `availability_slots/{slotId}` document is marked `isBooked == true`, `bookedByUid == request.auth.uid`, and `appointmentId == appointmentId` in the same Firestore transaction.
4. **Terminal State Lock**: Once an appointment reaches `completed` or `cancelled`, non-admin users cannot update or re-open it.
5. **Strict Timestamp Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation, and `createdAt` is immutable on update.
6. **Public Catalog Read-Only**: `departments`, `doctors`, and `availability_slots` are publicly readable for booking availability discovery; catalog mutations are restricted to verified Admins (except atomic patient slot claim/release bound to `request.auth.uid`).

## 2. The "Dirty Dozen" Malicious Payloads (All Must Yield PERMISSION_DENIED)
1. **Unauthenticated Appointment Create**: Guest attempts to create `/appointments/appt_1` without `request.auth`.
2. **Unverified Email Bypass**: User with `email: "sirib1809@gmail.com"` and `email_verified: false` attempts admin write on `/doctors/doc_1`.
3. **Shadow Field Injection on User**: Patient attempts `users/{uid}` create with extra ghost field `isAdmin: true` or `role: "admin"`.
4. **Cross-Patient Appointment Read**: Authenticated Patient A attempts `get` or `list` on `/appointments` belonging to Patient B.
5. **Identity Spoofing on Appointment Create**: Patient A creates an appointment with `patientUid: "patient_B_uid"`.
6. **Orphan Appointment (Skipping Slot Lock)**: Patient A attempts to create `/appointments/appt_2` without atomically locking the referenced `/availability_slots/{slotId}` in the same transaction.
7. **Double-Booking Hijack**: Patient B attempts to overwrite an already-booked `/availability_slots/{slotId}` (`isBooked: true`) with `bookedByUid: patient_B`.
8. **Re-Opening Cancelled Appointment**: Patient A attempts to update an appointment from `status: "cancelled"` back to `status: "confirmed"`.
9. **Path Variable Poisoning**: Attacker attempts write to `/appointments/invalid$id!with*spaces` or a >128 char document ID.
10. **Denial-of-Wallet Oversized String**: Attacker submits a 2,000-character `patientName` or `notes` field on `/appointments`.
11. **Backdated Timestamp Tampering**: Attacker creates `/appointments/appt_3` with a forged past `createdAt` timestamp instead of `request.time`.
12. **Audit Log Tampering / Deletion**: Non-admin user attempts to read, update, or delete `/audit_logs/{logId}`.
