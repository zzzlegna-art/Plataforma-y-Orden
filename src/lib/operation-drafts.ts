import { NEXT_SESSION_KEY, slotFromString, type NextSlot } from "./next-workspaces";

/** Local drafts are captures, never stock reservations or server confirmations. */
export const DRAFT_MODULES = [
  "reception", "order", "quick-order", "excel-order", "image-order",
  "warranty", "warranty-batch",
] as const;
export type DraftModule = typeof DRAFT_MODULES[number];
export type DraftScope = Readonly<{
  backend: string;
  userId: string;
  slot: NextSlot;
  module: DraftModule;
  operation: string;
}>;
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type DraftSnapshot<T> = Readonly<{
  version: 1;
  revision: string;
  createdAt: number;
  updatedAt: number;
  payload: T;
}>;
export type DraftRead<T> =
  | { status: "empty" }
  | { status: "restored"; snapshot: DraftSnapshot<T> }
  | { status: "corrupt" | "unavailable" };
export type DraftWrite<T> =
  | { status: "saved"; snapshot: DraftSnapshot<T> }
  | { status: "conflict" | "corrupt" | "unavailable" | "invalid" | "too-large" };
export type DraftRemove = "removed" | "empty" | "conflict" | "corrupt" | "unavailable";

/** Per-draft cap in UTF-16 code units, not a promise of browser quota. */
export const MAX_DRAFT_LENGTH = 500_000;
const PREFIX = "nexora:recovery:v1:";
const validIdentifier = (value: string) => typeof value === "string" && value.trim().length > 0 && value.length <= 512;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const draftKey = (scope: DraftScope): string => {
  if (!validIdentifier(scope.backend) || !validIdentifier(scope.userId) ||
      !validIdentifier(scope.operation) || !DRAFT_MODULES.includes(scope.module) ||
      ![1, 2, 3].includes(scope.slot)) throw new Error("Invalid recovery scope");
  return PREFIX + [scope.backend, scope.userId, String(scope.slot), scope.module, scope.operation]
    .map(encodeURIComponent).join(":");
};

/** Enumerate only keys in the authenticated user's currently claimed workspace.
 * Never parse or read payloads belonging to another project, user or Next. */
export const listDraftScopes = (
  scope: Pick<DraftScope,"backend"|"userId"|"slot">,
  storage: Pick<Storage,"length"|"key"> = window.localStorage,
): DraftScope[] => {
  const prefix = PREFIX + [scope.backend,scope.userId,String(scope.slot)].map(encodeURIComponent).join(":") + ":";
  const found: DraftScope[] = [];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(prefix))continue;
    try{
      const parts=key.slice(prefix.length).split(":").map(decodeURIComponent);
      if(parts.length!==2 || !DRAFT_MODULES.includes(parts[0] as DraftModule))continue;
      const candidate:DraftScope={...scope,module:parts[0] as DraftModule,operation:parts[1]};
      if(draftKey(candidate)===key)found.push(candidate);
    }catch{/* Ignore noncanonical or malformed keys. */}
  }
  return found;
};

/** Never choose a default user or workspace when the context is missing. */
export const currentDraftScope = (
  userId: string | undefined, module: DraftModule, operation: string,
): DraftScope | null => {
  if (!userId || typeof window === "undefined") return null;
  try {
    const slot = slotFromString(window.sessionStorage.getItem(NEXT_SESSION_KEY));
    const backend = import.meta.env.VITE_SUPABASE_URL;
    if (!slot || !backend) return null;
    const scope = { backend, userId, slot, module, operation };
    draftKey(scope);
    return scope;
  } catch { return null; }
};

const defaultStorage = () => window.localStorage;
type Options<T> = {
  scope: DraftScope;
  /** Runtime validation belongs to the module, not the generic engine. */
  validate: (value: unknown) => value is T;
  storage?: DraftStorage;
  now?: () => number;
  revision?: () => string;
};

/**
 * Each module explicitly reads, edits, and clears a draft. No background
 * traffic, timers, cloud SDK, credentials or server writes.
 * Expected revisions protect newer captures from stale confirmations.
 * Synchronous checks rely on the existing exclusive Next workspace claim;
 * they are not a distributed transaction or cross-device lock.
 */
export const createOperationDraft = <T>(options: Options<T>) => {
  const key = draftKey(options.scope);
  const storage = () => options.storage ?? defaultStorage();
  const clock = options.now ?? Date.now;
  const revision = options.revision ?? (() => crypto.randomUUID());

  const read = (): DraftRead<T> => {
    let raw: string | null;
    try { raw = storage().getItem(key); }
    catch { return { status: "unavailable" }; }
    if (raw === null) return { status: "empty" };
    try {
      if (raw.length > MAX_DRAFT_LENGTH) return { status: "corrupt" };
      const value: unknown = JSON.parse(raw);
      if (!isRecord(value) || value.version !== 1 ||
          typeof value.revision !== "string" || !validIdentifier(value.revision) ||
          typeof value.createdAt !== "number" || !Number.isSafeInteger(value.createdAt) ||
          typeof value.updatedAt !== "number" || !Number.isSafeInteger(value.updatedAt) ||
          value.createdAt < 0 || value.updatedAt < value.createdAt ||
          !options.validate(value.payload)) return { status: "corrupt" };
      return { status: "restored", snapshot: {
        version: 1, revision: value.revision, createdAt: value.createdAt,
        updatedAt: value.updatedAt, payload: value.payload,
      } };
    } catch { return { status: "corrupt" }; }
  };

  /** expectedRevision=null means the caller explicitly observed an empty draft. */
  const save = (payload: T, expectedRevision: string | null): DraftWrite<T> => {
    const previous = read();
    if (previous.status === "unavailable" || previous.status === "corrupt") return { status: previous.status };
    const old = previous.status === "restored" ? previous.snapshot : null;
    if ((old?.revision ?? null) !== expectedRevision) return { status: "conflict" };
    let snapshot: DraftSnapshot<T>;
    let raw: string;
    try {
      if (!options.validate(payload)) return { status: "invalid" };
      const serialized = JSON.stringify(payload);
      if (serialized === undefined) return { status: "invalid" };
      if (serialized.length > MAX_DRAFT_LENGTH) return { status: "too-large" };
      const copy: unknown = JSON.parse(serialized);
      if (!options.validate(copy)) return { status: "invalid" };
      const time = clock();
      const nextRevision = revision();
      if (!Number.isSafeInteger(time) || time < 0 || !validIdentifier(nextRevision) ||
          nextRevision === old?.revision) return { status: "invalid" };
      snapshot = { version: 1, revision: nextRevision,
        createdAt: old?.createdAt ?? time, updatedAt: Math.max(time, old?.updatedAt ?? time),
        payload: copy };
      raw = JSON.stringify(snapshot);
      if (raw.length > MAX_DRAFT_LENGTH) return { status: "too-large" };
    } catch { return { status: "invalid" }; }
    try {
      const target = storage();
      target.setItem(key, raw);
      if (target.getItem(key) !== raw) return { status: "conflict" };
      return { status: "saved", snapshot };
    } catch { return { status: "unavailable" }; }
  };

  const remove = (expectedRevision: string): DraftRemove => {
    const previous = read();
    if (previous.status !== "restored") return previous.status;
    if (previous.snapshot.revision !== expectedRevision) return "conflict";
    try {
      storage().removeItem(key);
      return storage().getItem(key) === null ? "removed" : "conflict";
    } catch { return "unavailable"; }
  };

  return {
    key, read, save,
    /** Call only after the server confirmed this exact submitted revision. */
    clearConfirmed: remove,
    /** Call only after an explicit user discard. Never auto-delete a draft. */
    discard: remove,
  };
};
