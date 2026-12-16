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
