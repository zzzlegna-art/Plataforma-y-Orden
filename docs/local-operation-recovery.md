# NEXORA — Phase 2.1 local recovery contract

The common engine lives in `src/lib/operation-drafts.ts`. It is independent of the backend and does not run timers, polling or background synchronization. No Supabase migrations or additional requests are required. Existing quick-order drafts remain untouched until their module-specific integration is validated.

## Integration rules
- Use the authenticated user, the active exclusively claimed Next slot, the configured backend, the module and a stable operation identifier. Do not use a shared default key.
- Restore once before permitting edits. Retain the revision returned by the engine, and synchronously save each accepted capture using that expected revision.
- Treat corrupt, unavailable, too-large and conflict states as explicit failures. Do not overwrite existing data, silently reset the draft, or claim autosave succeeded.
- Persist only the minimum capture fields needed to resume. Do not store credentials, access tokens, raw uploaded images, complete spreadsheets, database snapshots or unnecessary customer information.
- Keep the exact submitted revision before invoking the existing domain action. On confirmed success, clear only that revision. If the request fails or its outcome is unknown, retain the draft and use the phase 1 receipt review before any resubmission.
- Never reserve inventory, change server status, or claim an operation is confirmed based solely on a local draft. Restored references and serials must be validated against current server state when confirming.
- Discard only after explicit operator intent. Never discard unreadable drafts automatically.
- Local storage is not encrypted by this engine, is accessible to same-origin scripts, and is not a permission boundary. User/Next keys prevent accidental mixing; they do not protect against a compromised browser or someone with device access. Do not display another user's draft. Device loss, clearing browser data, private browsing and quota eviction can defeat local recovery.
- The 500,000 UTF-16 code-unit limit is a per-draft safety cap, not guaranteed available storage. Module integrations must test real payload sizes (especially large receptions) and handle limits visibly; consider compact representation or IndexedDB if needed.
- Revision checks assume the existing exclusive Next workspace claim. They do not provide atomic cross-tab compare-and-swap or cross-device synchronization. Server concurrency rules still apply.

## Release requirements
Test each module independently before activating it. The phase 2.1 engine alone does not change production workflows. Measure actual monthly uncached egress in Supabase Usage, with the existing target below 3 GB and ceiling of 5 GB. A local draft edit must generate zero additional Supabase requests; actual monthly traffic still depends on ordinary platform use.

## Phase 2.4 — Warranty intake
The warranty hub uses one local journal (`warranty/new`) with separate captures for IMEI, previous sales and inventory faults. Each holds individual and lot forms; switching the mode does not erase another mode. Only unit IDs and capture fields are retained, not the inventory database or historical query response. Current data and original domain validations remain authoritative.

Before registering, a frozen submission is persisted with one stable warranty UUID per row. It cannot be edited while the result is unknown. On explicit retry (after resolving any phase 1 pending receipt), an existing UUID created by the same operator is recognized without another warranty, movement or event; the remaining rows use the ordinary domain functions with the same IDs. A confirmed partial result removes only successful rows and keeps the failures and previous-sale conversion candidates. No automatic network retry or polling is added by this feature. Reopening a capture is a local read.

File contents are intentionally excluded: PDF/photos must be reselected after reopening. Confirmed new warranty IDs can receive the chosen attachment through the existing upload flow. Already recognized IDs are not automatically uploaded again; check the detail and attach missing documents explicitly. Attachment upload is not atomic with warranty intake and remains outside the durable capture guarantee. Temporary custody codes remain unchanged; the existing real-IMEI requirement still applies.

The recovery scope covers warranty intake, not edits, diagnoses, technical-service transitions or delivery dialogs. A partially typed value inside the shared serial scanner that has not been submitted is not captured. The 500,000 code-unit cap and existing local storage/privacy limitations apply. Production publication is deferred until phase 2 validation and release.

## Phase 2.5 — Recovery center
Open the user menu and choose Centro de recuperación. The authenticated route `/recuperacion` is loaded only on demand. It enumerates canonical keys for the currently claimed user/backend/Next only, validates each module's data with its existing validator, and shows a minimal summary from local data plus the already loaded inventory. No new Supabase query, polling or timer is used. Resume uses the original editor, including an explicit selector for existing reception journals and the shared rapid/Excel capture.

Discard is a local-only explicit confirmation, with a fresh scope, permission, receipt and exact-revision check. It never calls the domain action or deletes server records. Pending warranty submissions, unreadable or unsupported data and legacy formats cannot be discarded from the center. Older rapid/image captures are listed read-only and must be migrated through their editors. Unreviewed receipts and synchronization state block discard. The existing connection indicator remains responsible for authoritative receipt resolution; the center never resolves or resends them automatically. No cross-Next edits or cross-device sync are supported. Real device appearance and navigation remain part of phase 2.6.
