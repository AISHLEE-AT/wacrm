## Summary

<!-- Describe the feature or bugfix applied across Web, Backend, and Flutter. -->

## Synchronized Platforms Updated

- [ ] **Web (`apps/web`)**: Updated UI/API route
- [ ] **Backend (`backend/`)**: Updated shared API / SSE contract (or N/A — UI only)
- [ ] **Flutter (`apps/supro_flutter`)**: Updated paired Flutter screen / `router.dart` / `ApiClient` (or N/A — WebView auto-inherits)
- [ ] **Parity Manifest (`packages/shared/parity-manifest.json`)**: Updated if routes, versions, or paired files changed (`npm run sync:fix`)

## Verification

- [ ] `npm run sync:verify` passes cleanly
- [ ] `cd apps/web && npx vitest run` passes
- [ ] `cd backend && node tests/test_modules_and_realtime.js` passes
- [ ] `cd apps/supro_flutter && flutter test` passes
