import { describe, expect, it } from "vitest";
import { cloneDb, DomainError, emptyDb } from "./db";
import { confirmReception, createReception } from "./actions/receptions";
import { applyReceptionHeader, applyReceptionJob, emptyReceptionDraft, isReceptionDraft, receptionJob, receptionPartsJob } from "./reception-recovery";
import { createOperationDraft, type DraftStorage } from "./operation-drafts";
import type { Actor, Product } from "./types";
const actor: Actor = { id:"fixture", email:"fixture@example.test", fullName:"Prueba", role:"admin" };
const now = "2026-01-01T14:23:00.000Z";
const product: Product = { id:"p1", sku:"TABLET", name:"Tablet", categoria:"tablet", minStock:0, isActive:true, createdAt:now, updatedAt:now };
const initial = () => { const db=emptyDb(); db.products.push(product, {...product,id:"parts",sku:"PARTS",categoria:"repuesto"}); return db; };
const journal = () => {
  const map = new Map<string,string>();
  const storage: DraftStorage = {getItem:k=>map.get(k)??null,setItem:(k,v)=>{map.set(k,v);},removeItem:k=>{map.delete(k);}};
  let i=0;
  return createOperationDraft({scope:{backend:"fixture",userId:actor.id,slot:1,module:"reception",operation:"new"},validate:isReceptionDraft,storage,revision:()=>String(++i)});
};
describe("recuperación de recepciones", () => {
  it("persists 76 pending serials and can resume without creating a second reception", () => {
    const db=initial(), local=journal();
    const jobs=Array.from({length:76},(_,i)=>receptionJob({serial:"TEST-"+String(i).padStart(4,"0"),productId:"p1",condition:"seminuevo"}));
    const draft={...emptyReceptionDraft(undefined,"2026-01-01"),receptionId:"stable-reception",jobs};
    expect(local.save(draft,null).status).toBe("saved");
    applyReceptionJob(db,actor,draft,jobs[0]); // commit, response lost
    const restored=local.read();
    if(restored.status!=="restored") throw Error("Missing draft");
    expect(restored.snapshot.payload.jobs).toHaveLength(76);
    for(const job of restored.snapshot.payload.jobs) applyReceptionJob(db,actor,restored.snapshot.payload,job);
    expect(db.receptions).toHaveLength(1);
    expect(db.receptionItems).toHaveLength(76);
    expect(db.units).toHaveLength(0);
    expect(db.movements).toHaveLength(0);
    expect(db.receptionItems.map(i=>i.id)).toEqual(jobs.map(j=>j.itemIds[0]));
    confirmReception(db,actor,{id:"stable-reception"});
    expect(db.units).toHaveLength(76);
    expect(db.movements).toHaveLength(76);
  });
  it("quantity retries do not duplicate generated replacement-part serials", () => {
    const db=initial(), job=receptionPartsJob("parts","nuevo",500);
    const draft={...emptyReceptionDraft(undefined,"2026-01-01"),receptionId:"parts-r",jobs:[job]};
    applyReceptionJob(db,actor,draft,job);
    const snapshot=cloneDb(db);
    applyReceptionJob(db,actor,draft,job);
    expect(db).toEqual(snapshot);
    expect(db.receptionItems).toHaveLength(500);
    expect(new Set(db.receptionItems.map(i=>i.serial)).size).toBe(500);
  });
  it("rejects a partial or incompatible existing batch rather than completing it blindly", () => {
    const db=initial(), job=receptionPartsJob("parts","nuevo",3);
    const draft={...emptyReceptionDraft(undefined,"2026-01-01"),receptionId:"parts-r",jobs:[job]};
    applyReceptionJob(db,actor,draft,job);
    db.receptionItems.pop();
    expect(()=>applyReceptionJob(db,actor,draft,job)).toThrow(DomainError);
    expect(db.receptionItems).toHaveLength(2);
  });
  it("rejects a retry against a confirmed or deleted reception", () => {
    const db=initial(), r=createReception(db,actor,{receivedAt:now}), job=receptionJob({serial:"TEST-0001",productId:"p1",condition:"nuevo"});
    const draft={...emptyReceptionDraft(r,"2026-01-01"),jobs:[job]};
    applyReceptionJob(db,actor,draft,job);
    confirmReception(db,actor,{id:r.id});
    expect(()=>applyReceptionJob(db,actor,draft,job)).toThrow(DomainError);
    expect(db.units).toHaveLength(1);
    const other=initial();
    expect(()=>applyReceptionJob(other,actor,draft,job)).toThrow(DomainError);
    expect(other.receptions).toHaveLength(0);
  });
  it("merges only modified fields and preserves original timestamp and other-device changes", () => {
    const db=initial(), r=createReception(db,actor,{receivedAt:now,reference:"original"});
    const draft=emptyReceptionDraft(r,"2026-01-01");
    draft.header.notes="nota local";
    r.reference="otra referencia";
    applyReceptionHeader(db,actor,draft);
    expect(r.reference).toBe("otra referencia");
    expect(r.notes).toBe("nota local");
    expect(r.receivedAt).toBe(now);
    draft.header.reference="conflicto";
    expect(()=>applyReceptionHeader(db,actor,draft)).toThrow(DomainError);
    expect(r.reference).toBe("otra referencia");
  });
  it("does not accept invalid or duplicate local identifiers", () => {
    const job=receptionPartsJob("parts","nuevo",2);
    const draft={...emptyReceptionDraft(undefined,"2026-01-01"),receptionId:"r",jobs:[job]};
    expect(isReceptionDraft(draft)).toBe(true);
    expect(isReceptionDraft({...draft,jobs:[job,job]})).toBe(false);
    expect(isReceptionDraft({...draft,jobs:[{...job,itemIds:[job.itemIds[0],job.itemIds[0]]}]})).toBe(false);
  });
});
