import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { CustomerCategoriaMayorista } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { PencilLine, Plus, Users } from "lucide-react";
import "./clientes-premium.css";
import "./clientes-emerald.css";

import { DataTable } from "@/components/shared/data-table";
import { SearchField } from "@/components/shared/search-field";
import { ActiveBadge, CustomerCategoriaBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import { setCustomerActive } from "@/lib/actions/customers";
import { CustomerFormDialog } from "./CustomerFormDialog";

/** Catálogo de clientes mayoristas. */
const Clientes = () => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const includeInactive = params.get("inactivas") === "1";
  const setSearch = (texto: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (texto) next.set("q", texto);
    else next.delete("q");
    return next;
  }, { replace: true });
  const toggleInactive = () => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (prev.get("inactivas") === "1") next.delete("inactivas");
    else next.set("inactivas", "1");
    return next;
  }, { replace: true });
  const [categoriaFiltro, setCategoriaFiltro] = useState<CustomerCategoriaMayorista | undefined>(undefined);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return db.customers
      .filter((customer) => (includeInactive ? true : customer.isActive))
      .filter((customer) => {
        if (!categoriaFiltro) return true;
        const propia = customer.categoriaMayorista ?? "ambos";
        // "Ambos" vende también celulares y también repuestos: cuenta en los dos filtros.
        return propia === categoriaFiltro || propia === "ambos";
      })
      .filter(
        (customer) =>
          !needle ||
          customer.name.toLowerCase().includes(needle) ||
          (customer.taxId ?? "").toLowerCase().includes(needle) ||
          (customer.contactName ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [db.customers, search, includeInactive, categoriaFiltro]);

  const overview = useMemo(() => {
    const active = db.customers.filter((customer) => customer.isActive).length;
    return {
      total: db.customers.length,
      active,
      inactive: db.customers.length - active,
      orders: db.orders.length,
    };
  }, [db.customers, db.orders]);

  const categoryCounts = useMemo(() => {
    const available = db.customers.filter((customer) => includeInactive || customer.isActive);
    return {
      todos: available.length,
      celulares: available.filter((customer) => {
        const categoria = customer.categoriaMayorista ?? "ambos";
        return categoria === "celulares" || categoria === "ambos";
      }).length,
      repuestos: available.filter((customer) => {
        const categoria = customer.categoriaMayorista ?? "ambos";
        return categoria === "repuestos" || categoria === "ambos";
      }).length,
      ambos: available.filter((customer) => (customer.categoriaMayorista ?? "ambos") === "ambos").length,
    };
  }, [db.customers, includeInactive]);

  const ordersOf = (customerId: string) =>
    db.orders.filter((order) => order.customerId === customerId).length;

  return (
    <div className="nx-customers-premium nx-customers-crm nx-customers-compact nx-customers-emerald space-y-4">
      <section className="nx-crm-masthead" aria-label="Cartera comercial">
        <header className="nx-crm-page-heading nx-client-heading">
          <div className="nx-client-heading-title">
            <span className="nx-client-heading-icon"><Users aria-hidden="true" /></span>
            <div className="min-w-0">
              <h1>{t("customer.title")}</h1>
              <p>{t("customer.subtitle")}</p>
            </div>
          </div>
          <CustomerFormDialog trigger={<Button size="sm" className="nx-crm-create" aria-label={t("customer.new")}><Plus aria-hidden="true" /><span>{t("customer.new")}</span></Button>} />
        </header>
        <div className="nx-crm-ledger" aria-label="Resumen de clientes">
          {[
            { label: "En cartera", value: overview.total },
            { label: "Activos", value: overview.active },
            { label: "Inactivos", value: overview.inactive },
            { label: "Pedidos registrados", value: overview.orders },
          ].map(({ label, value }) => (
            <div className="nx-crm-ledger-item" key={label}>
              <span className="nx-crm-ledger-label">{label}</span>
              <strong className="nx-crm-ledger-number">{value.toLocaleString("es-CO")}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="nx-crm-directory" aria-label="Directorio de clientes">
        <div className="nx-crm-directory-heading">
          <div className="nx-crm-directory-heading-copy">
            <h2>Directorio de clientes</h2>
          </div>
          <span className="nx-crm-visible-count">
            {rows.length.toLocaleString("es-CO")} {rows.length === 1 ? "cliente visible" : "clientes visibles"}
          </span>
        </div>
      <div className="nx-clients-filters space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder={t("customer.searchPlaceholder")}
            className="nx-clients-search sm:max-w-md"
          />
          <Button
            variant="ghost"
            size="sm"
            className="nx-clients-inactive-toggle w-fit"
            aria-pressed={includeInactive}
            onClick={toggleInactive}
          >
            {t("customer.includeInactive")}<span className="nx-crm-toggle-track" aria-hidden="true"><span /></span>
          </Button>
        </div>

        <div className="nx-clients-category-tabs flex flex-wrap gap-2" role="group" aria-label="Filtrar clientes por categoría">
          {([undefined, "celulares", "repuestos", "ambos"] as const).map((opcion) => (
            <Button
              key={opcion ?? "todos"}
              type="button"
              size="sm"
              className="nx-clients-filter"
              aria-pressed={categoriaFiltro === opcion}
              aria-label={opcion ? t(`customerCat.${opcion}Corto`) : t("customer.filterAll")}
              variant="ghost"
              onClick={() => setCategoriaFiltro(opcion)}
            >
              {opcion ? t(`customerCat.${opcion}Corto`) : t("customer.filterAll")}
              <span className="nx-clients-filter-count" aria-hidden="true">
                {opcion ? categoryCounts[opcion] : categoryCounts.todos}
              </span>
            </Button>
          ))}
        </div>
      </div>

      <DataTable
        className="nx-clients-table"
        rows={rows}
        rowKey={(customer) => customer.id}
        emptyTitle={search || categoriaFiltro ? t("customer.emptyFilteredTitle") : t("customer.emptyTitle")}
        emptyDescription={
          search || categoriaFiltro ? t("customer.emptyFilteredDescription") : t("customer.emptyDescription")
        }
        emptyIcon={Users}
        emptyAction={
          !search && !categoriaFiltro ? (
            <CustomerFormDialog
              trigger={
                <Button>
                  <Plus />
                  {t("customer.new")}
                </Button>
              }
            />
          ) : undefined
        }
        renderCard={(customer) => (
          <div className="nx-clients-mobile-card">
            <span className="nx-clients-avatar" aria-hidden="true">{customer.name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? "").join("").toUpperCase()}</span>
            <div className="nx-clients-mobile-info">
              <p className="break-words font-semibold">{customer.name}</p>
              <p className="nx-clients-mobile-category">{t(`customerCat.${customer.categoriaMayorista ?? "ambos"}`)}</p>
              {customer.taxId ? <p className="font-tabular break-all text-xs text-muted-foreground">{customer.taxId}</p> : null}
              {customer.contactName || customer.phone || customer.email ? (
                <p className="break-words text-xs text-muted-foreground">{[customer.contactName, customer.phone, customer.email].filter(Boolean).join(" · ")}</p>
              ) : null}
            </div>
            <div className="nx-clients-mobile-status">
              <ActiveBadge isActive={customer.isActive} />
              <span className="nx-clients-mobile-orders">{ordersOf(customer.id)} {ordersOf(customer.id) === 1 ? "pedido" : "pedidos"}</span>
            </div>
            <div className="nx-clients-mobile-actions">
              <CustomerFormDialog customer={customer} trigger={<Button size="sm" variant="ghost" className="nx-clients-edit-btn" aria-label={`${t("common.edit")}: ${customer.name}`}><PencilLine aria-hidden="true" /></Button>} />
              <Button size="sm" variant="ghost" className="nx-clients-state-btn" onClick={() =>
                void runAction(
                  (db2, actor) => setCustomerActive(db2, actor, { id: customer.id, isActive: !customer.isActive }),
                  { success: "customer.updated", key: `cliente-activo:${customer.id}` },
                )
              }>{customer.isActive ? t("common.deactivate") : t("common.activate")}</Button>
            </div>
          </div>
        )}
        columns={[
          {
            key: "name",
            header: t("customer.name"),
            cell: (customer) => (
              <div className="nx-clients-name-cell">
                <span className="nx-clients-avatar" aria-hidden="true">
                  {customer.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0] ?? "").join("").toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="break-words font-semibold">{customer.name}</p>
                  {customer.contactName ? <p className="break-words text-xs text-muted-foreground">{customer.contactName}</p> : null}
                </div>
              </div>
            ),
          },
          {
            key: "taxId",
            header: t("customer.taxId"),
            cell: (customer) => (
              <span className="font-tabular text-sm">{customer.taxId ?? "—"}</span>
            ),
          },
          {
            key: "contact",
            header: t("customer.contact"),
            cell: (customer) => (
              <div className="text-sm">
                {customer.phone ? <p>{customer.phone}</p> : null}
                {customer.email ? <p className="break-all text-xs text-muted-foreground">{customer.email}</p> : null}
                {!customer.phone && !customer.email ? <span className="text-muted-foreground">—</span> : null}
              </div>
            ),
          },
          {
            key: "categoria",
            header: t("customer.categoriaColumn"),
            cell: (customer) => <CustomerCategoriaBadge categoria={customer.categoriaMayorista} />,
          },
          {
            key: "orders",
            header: t("customer.orders"),
            align: "right",
            cell: (customer) => (
              <span className="nx-clients-order-count font-tabular text-sm">{ordersOf(customer.id)}</span>
            ),
          },
          {
            key: "status",
            header: t("common.status"),
            cell: (customer) => <ActiveBadge isActive={customer.isActive} />,
          },
          {
            key: "actions",
            header: t("common.actions"),
            align: "right",
            cell: (customer) => (
              <div className="flex justify-end gap-1">
                <CustomerFormDialog
                  customer={customer}
                  trigger={
                    <Button size="sm" variant="ghost" className="nx-clients-edit-btn" aria-label={`${t("common.edit")}: ${customer.name}`}>
                      <PencilLine />
                    </Button>
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="nx-clients-state-btn"
                  onClick={() =>
                    void runAction(
                      (db2, actor) =>
                        setCustomerActive(db2, actor, {
                          id: customer.id,
                          isActive: !customer.isActive,
                        }),
                      { success: "customer.updated", key: `cliente-activo:${customer.id}` },
                    )
                  }
                >
                  {customer.isActive ? t("common.deactivate") : t("common.activate")}
                </Button>
              </div>
            ),
          },
        ]}
      />
      </section>
    </div>
  );
};

export default Clientes;
