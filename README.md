# ಆರೋಗ್ಯ ಸಹಾಯಕ — Kannada AI Hospital Appointment Booking System

An academic full-stack healthcare appointment platform built for Kannada-speaking citizens and elderly users, powered by **Sarvam AI** (`saaras:v4`, `sarvam-105b-conversations`, `bulbul:v4-flash`, `mayura:v1`), **Firebase Authentication**, and **Cloud Firestore**.

> **Academic Demonstration Notice:** All hospital departments, doctors, and appointment records in this project are fictional and intended solely for academic demonstration. This system never generates medical diagnoses, medication advice, or treatment plans.

## Core Architecture

```
Kannada Voice → Sarvam Speech-to-Text (saaras:v4) → Sarvam Conversational AI (sarvam-105b-conversations)
→ Backend Validation & Asia/Kolkata Date Extraction → Cloud Firestore Transaction
→ Kannada Response → Sarvam Text-to-Speech (bulbul:v4-flash)
```

## Features

- **Kannada AI Voice & Text Assistant**: Record Kannada or Kannada-English mixed speech via `MediaRecorder`, review/edit transcriptions, converse naturally with `sarvam-105b-conversations`, translate messages with `mayura:v1`, and listen to responses synthesized by `bulbul:v4-flash`.
- **Natural Kannada Date & Time Resolution (`Asia/Kolkata`)**: Understands `ಇಂದು`, `ನಾಳೆ`, `ನಾಡಿದ್ದು`, `ಬೆಳಿಗ್ಗೆ`, `ಮಧ್ಯಾಹ್ನ`, `ಸಂಜೆ`, and `ಮುಂದಿನ ಸೋಮವಾರ`.
- **Transactional Slot Locking**: Firestore `runTransaction` atomically locks `availability_slots` and creates `appointments` + `notifications` + `audit_logs`, eliminating double-booking and past-date bookings.
- **AI-Independent Manual Booking**: Complete conventional booking form across 8 departments and 16 fictional doctors that works even if Sarvam AI is unavailable.
- **Patient Dashboard**: View upcoming/completed/cancelled appointments, reschedule, cancel, download receipts, and replay Kannada voice confirmation.
- **Hospital Admin Dashboard & AI Diagnostics**: Role-protected admin console (`sirib1809@gmail.com`) with charts, CSV export, doctor/department/slot CRUD, audit logs, and live Sarvam + Firestore diagnostic probes.

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure Secrets:**
   Set `SARVAM_API_KEY` in the AI Studio Secrets panel (or `.env` for local runs). Never prefix secrets with `VITE_`.
3. **Run development server (port 3000):**
   ```bash
   npm run dev
   ```
4. **Initialize Hospital Catalog:**
   Sign in as the admin account (`sirib1809@gmail.com`), open **Admin**, and click **Initialize Hospital Database (8 Depts, 16 Doctors)** to seed Firestore.
5. **Build & Verify:**
   ```bash
   npm run lint
   npm run build
   node --test firestore.rules.test.ts
   npx eslint firestore.rules
   ```
