'use client';

import type {
  CrmCustomerDetail,
  CrmCustomerPurchases,
  CrmProductInterestView,
} from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { InterestActions } from '@/components/crm/interest-actions';
import { InterestFormDialog } from '@/components/crm/interest-form-dialog';
import {
  formatCrmMoney,
  interestKindLabel,
  interestStatusBadge,
  saleLinkSourceLabel,
} from '@/lib/crm/presentation';
import { crmSalesApi } from '@/lib/http/crm-api';
import { formatQuantity } from '@/lib/inventory/presentation';
import {
  formatBusinessDate,
  paymentStatusLabel,
  saleStatusLabel,
  saleStatusTone,
} from '@/lib/sales/presentation';
import { useAuth } from '@/providers/auth-provider';

/** ADR-027 CRM-3: purchases from linked sales. Needs `sales.read`. */
function PurchasesSection({ customerId }: Readonly<{ customerId: string }>) {
  const [data, setData] = useState<CrmCustomerPurchases | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    crmSalesApi
      .purchases(customerId, { pageSize: 20 }, controller.signal)
      .then((loaded) => {
        setFailed(false);
        setData(loaded);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [customerId, reload]);

  return (
    <section className="detail-section" aria-labelledby="crm-purchases">
      <div className="section-heading">
        <h2 id="crm-purchases">Compras</h2>
      </div>
      {failed ? (
        <div className="form-feedback" data-tone="error" role="alert">
          No se pudieron cargar las compras.{' '}
          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Reintentar
          </button>
        </div>
      ) : !data ? (
        <p className="field-help">Cargando compras…</p>
      ) : (
        <>
          <div className="detail-grid" aria-label="Resumen de compras">
            <div>
              <span className="detail-label">Compras</span>
              <strong>{data.summary.purchaseCount}</strong>
            </div>
            {data.amountsVisible && data.summary.totalAmount !== null ? (
              <div>
                <span className="detail-label">Total comprado</span>
                <strong>{formatCrmMoney(data.summary.totalAmount)}</strong>
              </div>
            ) : null}
            <div>
              <span className="detail-label">Última compra</span>
              <strong>
                {data.summary.lastPurchaseDate
                  ? formatBusinessDate(data.summary.lastPurchaseDate)
                  : '—'}
              </strong>
            </div>
            {data.summary.cancelledCount > 0 ? (
              <div>
                <span className="detail-label">Anuladas</span>
                <strong>{data.summary.cancelledCount}</strong>
              </div>
            ) : null}
          </div>
          {data.sales.items.length === 0 ? (
            <p className="field-help">
              Sin ventas vinculadas. Una ficha pasa a «Cliente» con su primera
              venta vinculada que no esté anulada.
            </p>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <caption className="visually-hidden">Ventas vinculadas</caption>
                <thead>
                  <tr>
                    <th>Venta</th>
                    <th>Entrega</th>
                    <th>Pago</th>
                    {data.amountsVisible ? <th>Total</th> : null}
                    <th>Vínculo</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sales.items.map((sale) => (
                    <tr key={sale.linkId}>
                      <td data-label="Venta">
                        <div>
                          <Link href={`/sales/${sale.saleId}` as Route}>
                            {sale.saleNumber}
                          </Link>
                          <span className="detail-label">
                            {formatBusinessDate(sale.businessDate)}
                          </span>
                        </div>
                      </td>
                      <td data-label="Entrega">
                        <div>
                          <span
                            className="status-badge"
                            data-tone={saleStatusTone(sale.status)}
                          >
                            {saleStatusLabel(sale.status)}
                          </span>
                        </div>
                      </td>
                      <td data-label="Pago">
                        {sale.status === 'CANCELLED'
                          ? 'No aplica'
                          : paymentStatusLabel(sale.paymentStatus)}
                      </td>
                      {data.amountsVisible ? (
                        <td data-label="Total">
                          {sale.total ? formatCrmMoney(sale.total) : '—'}
                        </td>
                      ) : null}
                      <td data-label="Vínculo">
                        {saleLinkSourceLabel(sale.linkedVia)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.sales.pagination.totalItems > data.sales.items.length ? (
            <p className="field-help">
              Se muestran las {data.sales.items.length} más recientes de{' '}
              {data.sales.pagination.totalItems}.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/** ADR-027 CRM-3: products the customer asked about, and waitlist places. */
function InterestsSection({
  customer,
}: Readonly<{ customer: CrmCustomerDetail }>) {
  const { state } = useAuth();
  const canManage =
    state.kind === 'authenticated' &&
    state.session.permissions.includes('crm.manage') &&
    !customer.archived;
  const [items, setItems] = useState<readonly CrmProductInterestView[] | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    crmSalesApi
      .interests({ customerId: customer.id, pageSize: 50 }, controller.signal)
      .then((loaded) => {
        setFailed(false);
        setItems(loaded.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [customer.id, reload]);

  function refresh(message: string) {
    setAdding(false);
    setNotice(message);
    setReload((value) => value + 1);
  }

  return (
    <section className="detail-section" aria-labelledby="crm-interests">
      <div className="section-heading">
        <h2 id="crm-interests">Productos anotados</h2>
        {canManage ? (
          <button
            className="secondary-button"
            onClick={() => setAdding(true)}
            type="button"
          >
            Anotar producto
          </button>
        ) : null}
      </div>
      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}
      {failed ? (
        <div className="form-feedback" data-tone="error" role="alert">
          No se pudieron cargar los productos anotados.{' '}
          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Reintentar
          </button>
        </div>
      ) : !items ? (
        <p className="field-help">Cargando productos anotados…</p>
      ) : items.length === 0 ? (
        <p className="field-help">Sin productos anotados.</p>
      ) : (
        <ul className="crm-follow-up-list">
          {items.map((interest) => {
            const badge = interestStatusBadge(interest.status);
            return (
              <li className="crm-follow-up crm-interest" key={interest.id}>
                <div>
                  <strong>
                    {interest.product.name} · {interest.product.code}
                  </strong>
                  <span className="detail-label">
                    {interestKindLabel(interest.kind)}
                    {interest.waitlistPosition
                      ? ` · puesto ${interest.waitlistPosition}`
                      : ''}
                    {interest.quantity
                      ? ` · ${formatQuantity(interest.quantity)} u.`
                      : ''}
                    {interest.variantNote ? ` · ${interest.variantNote}` : ''}
                    {interest.availableQuantity !== null
                      ? ` · disponible ${formatQuantity(interest.availableQuantity)}`
                      : ''}
                  </span>
                  <span
                    className="status-badge"
                    data-active={badge.tone === 'active' ? 'true' : undefined}
                    data-tone={badge.tone === 'active' ? undefined : badge.tone}
                  >
                    {badge.label}
                  </span>
                </div>
                {canManage ? (
                  <InterestActions
                    interest={interest}
                    onChanged={(_, message) => refresh(message)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {adding ? (
        <InterestFormDialog
          customer={{
            customerNumber: customer.customerNumber,
            displayName: customer.displayName,
            id: customer.id,
          }}
          onCancel={() => setAdding(false)}
          onSaved={(saved) =>
            refresh(
              saved.waitlistPosition
                ? `Anotado en lista de espera, puesto ${saved.waitlistPosition}.`
                : 'Producto anotado.',
            )
          }
        />
      ) : null}
    </section>
  );
}

export function CustomerSalesSections({
  customer,
}: Readonly<{ customer: CrmCustomerDetail }>) {
  const { state } = useAuth();
  const canSeeSales =
    state.kind === 'authenticated' &&
    state.session.permissions.includes('sales.read');
  return (
    <>
      {canSeeSales ? <PurchasesSection customerId={customer.id} /> : null}
      <InterestsSection customer={customer} />
    </>
  );
}
