import { useRef, useState } from "react";
import { createOperationDraft, currentDraftScope } from "@/lib/operation-drafts";
import { emptyWarrantyCapture, isWarrantyCapture, type WarrantyCapture } from "@/lib/warranty-recovery";

/** One durable revision protects all intake modes and a frozen submission. */
export const useWarrantyCapture=(userId?:string)=>{
  const [session]=useState(()=>{
    const scope=currentDraftScope(userId,"warranty","new");
    const engine=scope?createOperationDraft({scope,validate:isWarrantyCapture}):null;
    const read=engine?.read();
    const saved=read?.status==="restored"?read.snapshot:null;
    return {engine,saved,initial:saved?.payload??emptyWarrantyCapture(),
      status:saved?"restored" as const:read?.status==="empty"?"empty" as const:"unavailable" as const};
  });
  const [data,setData]=useState(session.initial);
  const latest=useRef(session.initial);
  const revision=useRef(session.saved?.revision??null);
  const [status,setStatus]=useState<"empty"|"restored"|"saved"|"unavailable">(session.status);
  const write=(next:WarrantyCapture):boolean=>{
    const saved=session.engine?.save(next,revision.current);
    if(saved?.status!=="saved"){
      // No durable scope: permit viewing and editing, never authorize submission.
      // In a claimed scope, preserve the previous protected capture on failure.
      if(!session.engine&&!next.pending){latest.current=next;setData(next);}
      setStatus("unavailable");return false;
    }
    revision.current=saved.snapshot.revision;
    latest.current=saved.snapshot.payload;setData(saved.snapshot.payload);setStatus("saved");
    return true;
  };
  const patch=(fn:(current:WarrantyCapture)=>WarrantyCapture):boolean=>{
    if(latest.current.pending)return false;
    return write(fn(latest.current));
  };
  return {data,status,latest:()=>latest.current,write,patch};
};
