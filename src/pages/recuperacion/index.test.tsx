// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AppContext, type AppValue } from "@/store/contexts";
import { emptyDb } from "@/lib/db";
import { createOperationDraft, currentDraftScope } from "@/lib/operation-drafts";
import { isNormalOrderCapture } from "@/lib/order-recovery";
import { NEXT_SESSION_KEY } from "@/lib/next-workspaces";
import RecoveryCenter from "./index";
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn()}}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key==="common.cancel"?"Cancelar":key})}));
const db=emptyDb(), user={id:"fixture",email:"fixture@example.test",fullName:"Fixture",role:"admin" as const};
const store:AppValue={db,user,role:"admin",ready:true,run:vi.fn(),aplicarCambios:vi.fn(),refrescar:vi.fn(),login:vi.fn(),logout:vi.fn(),leerOperacionPendiente:()=>null};
const capture={orderId:"11111111-1111-4111-8111-111111111111",data:{customerId:"customer",lines:[{productId:"p1",quantity:2,condition:"nuevo" as const}]}};
const save=()=>{const engine=createOperationDraft({scope:currentDraftScope(user.id,"order","new")!,validate:(v:unknown):v is typeof capture=>!!v&&typeof v==="object"&&isNormalOrderCapture((v as typeof capture).data)});expect(engine.save(capture,null).status).toBe("saved");return engine;};
const open=(app=store)=>render(<AppContext.Provider value={app}><MemoryRouter><RecoveryCenter/></MemoryRouter></AppContext.Provider>);
beforeEach(()=>{vi.stubEnv("VITE_SUPABASE_URL","https://fixture.supabase.co");localStorage.clear();sessionStorage.setItem(NEXT_SESSION_KEY,"1");vi.clearAllMocks();});
afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();vi.unstubAllEnvs();});
describe("Centro de recuperación · interfaz",()=>{
  it("abre la captura con enlace correcto y exige confirmación explícita al descartar",async()=>{
    const engine=save(),u=userEvent.setup();open();
    expect(screen.getByRole("heading",{name:"Centro de recuperación"})).toBeTruthy();
    expect(screen.getByRole("link",{name:"Continuar"}).getAttribute("href")).toBe("/pedidos/nuevo");
    await u.click(screen.getByRole("button",{name:"Descartar Pedido normal"}));
    const dialog=await screen.findByRole("alertdialog");
    expect(engine.read().status).toBe("restored");
    await u.click(within(dialog).getByRole("button",{name:"Cancelar"}));
    expect(engine.read().status).toBe("restored");
    await u.click(screen.getByRole("button",{name:"Descartar Pedido normal"}));
    await u.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Descartar copia local"}));
    expect(engine.read().status).toBe("empty");
    expect(await screen.findByText("No hay capturas pendientes")).toBeTruthy();
    expect(store.run).not.toHaveBeenCalled();
    expect(store.refrescar).not.toHaveBeenCalled();
  });
  it("bloquea descarte durante guardados sin conciliar y actualizar solo lee local",async()=>{
    const engine=save(),u=userEvent.setup();
    open({...store,estadoConexion:{guardando:false,sincronizando:false,sincronizacionPendiente:true}});
    expect((screen.getByRole("button",{name:"Descartar Pedido normal"}) as HTMLButtonElement).disabled).toBe(true);
    await u.click(screen.getByRole("button",{name:"Actualizar lista local"}));
    expect(engine.read().status).toBe("restored");
    expect(store.run).not.toHaveBeenCalled();
    expect(store.refrescar).not.toHaveBeenCalled();
  });
});
