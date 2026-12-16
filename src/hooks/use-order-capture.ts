import { useRef, useState } from "react";
import { createId } from "@/lib/db";
import { createOperationDraft, currentDraftScope, type DraftModule } from "@/lib/operation-drafts";

type Envelope<T> = { orderId: string; data: T };
export type OrderCaptureStatus = "empty" | "restored" | "saved" | "unavailable";

/** Stable order identity survives an ambiguous save; only a confirmed revision can be cleared. */
export function useOrderCapture<T>(userId: string | undefined, module: DraftModule, initial: () => T,
  validate: (value: unknown) => value is T, reset?: () => T) {
  const [session] = useState(() => {
    const scope = currentDraftScope(userId, module, "new");
    const engine = scope ? createOperationDraft<Envelope<T>>({ scope, validate: (value): value is Envelope<T> => {
      if (!value || typeof value !== "object") return false;
      const v = value as Partial<Envelope<T>>;
      return typeof v.orderId === "string" && /^[0-9a-f-]{36}$/i.test(v.orderId) && validate(v.data);
    } }) : null;
    const read = engine?.read();
    const saved = read?.status === "restored" ? read.snapshot : null;
    return { engine, saved, initial: saved?.payload ?? { orderId: createId(), data: initial() },
      status: (saved ? "restored" : read?.status === "empty" ? "empty" : "unavailable") as OrderCaptureStatus };
  });
  const [value, setValue] = useState(session.initial);
  const ref = useRef(session.initial);
  const rev = useRef(session.saved?.revision ?? null);
  const [status,setStatus] = useState<OrderCaptureStatus>(session.status);
  const write = (data: T): boolean => {
    const next = { ...ref.current, data };
    const result = session.engine?.save(next, rev.current);
    if (result?.status === "saved") {
      rev.current = result.snapshot.revision;
      ref.current = next; setValue(next); setStatus("saved");
      return true;
    }
    // No mutation of a previously protected capture on quota or revision failure.
    // With no workspace, allow in-memory editing but never submit.
    if (!session.engine) { ref.current = next; setValue(next); }
    setStatus("unavailable");
    return false;
  };
  const prepare = (data: T) => write(data) ? { orderId: ref.current.orderId, revision: rev.current! } : null;
  const clear = (revision: string, confirmed: boolean): boolean => {
    const result = confirmed ? session.engine?.clearConfirmed(revision) : session.engine?.discard(revision);
    if (result !== "removed" && result !== "empty") { setStatus("unavailable"); return false; }
    rev.current = null;
    const next = { orderId: createId(), data: (reset ?? initial)() };
    ref.current = next; setValue(next); setStatus("empty");
    return true;
  };
  return { data:value.data, orderId:value.orderId, status, write, prepare, clear,
    latest: () => ref.current.data, revision: () => rev.current };
}
