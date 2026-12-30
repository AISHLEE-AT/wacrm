<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

---

# 🚨 AGENT & DEVELOPER RULES — READ THIS FIRST EVERY SESSION

## ✅ Project Location — ALWAYS USE `D:\W`

- Root directory: `D:\W` (never edit scratch copies on `C:`).
- Web App (Next.js): `D:\W\apps\web` (`https://aisology.win`, `https://crm.aisology.win`)
- Mobile App (Flutter Flagship): `D:\W\apps\supro_flutter` (`com.supro.app.supro_flutter`)
- Legacy React Native (`D:\W\apps\mobile`): **RETIRED / READ-ONLY.** Do NOT build, update, or ship APKs from `apps/mobile`.
- Backend API & SSE Hub (`Express + PostgreSQL`): `D:\W\backend` (`https://api.aisology.win` on OCI `152.67.7.216`)
- Shared Single Source of Truth: `D:\W\packages\shared\parity-manifest.json` & `D:\W\packages\shared\config.ts`

---

## 🔄 MANDATORY: Simultaneous Web ↔ Backend ↔ Flutter Sync Rule

**Whenever a new feature, route, bugfix, config update, or business logic change is made in Web (`apps/web`), you MUST update Flutter (`apps/supro_flutter`) and Backend (`backend/`) in the SAME task — NEVER ship Web-only logic or drift.**

1. **Same Business Truth on OCI (`backend/`):**
   - Put shared pricing, catalogs, curriculum schedules, job feeds, tour packages, ledger calculations, and real-time events in `D:\W\backend` (`/api/...` and SSE `/api/events/stream`) so Web and Flutter stay 100% consistent without duplicating logic twice.
2. **Every Web Route / Feature Must Work in Flutter (`apps/supro_flutter`):**
   - High-frequency consumer, GPS, voice, or offline modules (`RideO`, `DriveO`, `TutO`, `TestO`, `SIA`, `AgrO`, `RentO`, `DealO`, `GroupO`, `MoneyO`, `TourO`, `TvO`, `Career`) use native Flutter UI wired to `ApiClient` (`api.aisology.win`) + `OfflineCacheService`.
   - Complex web/admin tools (`Inbox`, `Flows`, `Broadcasts`, `Automations`, `Contacts`, `Pipelines`, `Settings`, `Wallet`, `TaskO`, `TradeO`, `ToolsO`, `Video Studio`) must stay registered in `apps/supro_flutter/lib/core/router.dart` via `ModuleWebView` (or native API views) AND listed in `packages/shared/parity-manifest.json`.
3. **Update Manifest Together:**
   - Whenever adding/renaming a dashboard route, admin permission, official email, or shared API contract:
     - Update `packages/shared/parity-manifest.json`
     - Run `npm run sync:fix` (syncs `backend/config/parityManifest.json`)
     - Update `apps/supro_flutter/lib/...`
4. **Never Leave Unverified Drift — Run Parity Gate Before Done:**
   - Run `npm run sync:verify` (must pass `0` issues)
   - Run `npm run sync:diff` to confirm paired Flutter/Backend targets were updated alongside Web changes
   - Run Web (`cd D:\W\apps\web; npx vitest run`), Backend (`cd D:\W\backend; node tests/test_modules_and_realtime.js` etc.), and Flutter (`cd D:\W\apps\supro_flutter; flutter test --no-pub`)!

---

## 📱 Flutter Android Build & R2 Distribution

- Build release APKs (R8 minified + split-per-abi): `build_release_apk.bat` (`flutter build apk --release --split-per-abi --obfuscate --split-debug-info=build/debug-info`)
- Upload flagship Flutter APKs to Cloudflare R2 (`r2.aisology.win`): `node scripts/upload_apk_to_r2.js`
- Official Admin Phones: `6381029380`, `916381029380`
- Official Emails (`aisology.win`): `hello@`, `support@`, `admin@`, `privacy@`, `legal@`, `partners@`, `grievance@`, `security@`, `info@`, `noreply@aisology.win` (legacy admin login fallback: `aishleetechnology@gmail.com`)
