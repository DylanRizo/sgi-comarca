'use client';

import type {
  CrmCustomerRef,
  ProductInventoryView,
  SaleCreationStatus,
  SaleView,
  WarehouseSummary,
} from '@sgi/contracts';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import { CrmCustomerPicker } from '@/components/crm/crm-customer-picker';
import { ApiHttpError } from '@/lib/http/api-client';
import { crmSalesApi } from '@/lib/http/crm-api';
import { inventoryApi } from '@/lib/http/inventory-api';
import { salesApi } from '@/lib/http/sales-api';
import { formatMoney, formatQuantity } from '@/lib/inventory/presentation';
import {
  previewSaleDraft,
  saleDraftIssueMessage,
  type SaleDraftLine,
} from '@/lib/sales/create-sale-draft';
import { useAuth } from '@/providers/auth-provider';
import { SaleProductField } from './sale-product-field';
import { useModalDialog } from '@/lib/use-modal-dialog';

function createSaleError(error: unknown): string {
  if (error instanceof ApiHttpError) {
    if (error.code === 'SALE_INSUFFICIENT_STOCK') {
      return 'El stock cambió y ya no alcanza. Actualiza los datos antes de intentarlo de nuevo.';
    }
    if (error.code === 'SALE_BALANCE_NOT_FOUND') {
      return 'Algún producto no tiene saldo en la bodega elegida. Corrige esa línea.';
    }
    if (error.code === 'SALE_COST_MISSING') {
      return 'Un producto no tiene costo registrado en esa bodega. Regístralo antes de vender.';
    }
    if (error.code === 'SALE_PRICE_MISSING') {
      return 'Un producto no tiene precio de referencia. Escribe un precio en esa línea.';
    }
    if (error.code === 'SALE_CUSTOMER_LINK_INVALID') {
      return 'La ficha elegida ya no se puede vincular (por ejemplo, se archivó). Quítala o elige otra.';
    }
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') {
      return 'La venta cambió durante el envío. Cierra el formulario y vuelve a iniciarla.';
    }
    if (error.status === 401) return 'La sesión ya no es válida.';
    if (error.status === 403) return 'No tienes permiso para registrar ventas.';
    if (error.status === 409) {
      return 'La venta entró en conflicto con otro cambio de inventario. Actualiza los datos.';
    }
    if (error.status === 422) {
      return 'Alguna línea no es vendible con los datos actuales. Revísala.';
    }
    if (error.status === 400) return 'Revisa la fecha, las líneas y el envío.';
  }
  return 'No fue posible registrar la venta. No se reintentará automáticamente.';
}

const emptyLine: SaleDraftLine = {
  productId: '',
  quantity: '',
  unitPrice: '',
  warehouseId: '',
};

/** The business date is a civil date in the operating timezone. */
function todayInManagua(): string {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Managua',
    year: 'numeric',
  }).format(new Date());
}

export function CreateSaleDialog({
  onCancel,
  onSuccess,
}: Readonly<{
  onCancel: () => void;
  onSuccess: (sale: SaleView) => void;
}>) {
  const { getCsrfToken, state: authState } = useAuth();
  const submissionRef = useRef(false);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [businessDate, setBusinessDate] = useState(todayInManagua);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<readonly SaleDraftLine[]>([emptyLine]);
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<readonly ProductInventoryView[]>([]);
  const [shippingAmount, setShippingAmount] = useState('');
  const [salesChannelText, setSalesChannelText] = useState('');
  const [delivererText, setDelivererText] = useState('');
  const [deliveryPlace, setDeliveryPlace] = useState('');
  const [paymentMethodText, setPaymentMethodText] = useState('');
  const [observations, setObservations] = useState('');
  const [status, setStatus] = useState<SaleCreationStatus>('IN_TRANSIT');
  const [submitting, setSubmitting] = useState(false);
  const [warehouses, setWarehouses] = useState<readonly WarehouseSummary[]>([]);
  // ADR-027 CRM-3: only for people who may link, once links are activated.
  const permissions =
    authState.kind === 'authenticated' ? authState.session.permissions : [];
  const mayLinkCustomer =
    permissions.includes('crm.read') && permissions.includes('crm.sales.link');
  const [crmLinksActive, setCrmLinksActive] = useState(false);
  const [customer, setCustomer] = useState<CrmCustomerRef | null>(null);

  useEffect(() => {
    if (!mayLinkCustomer) return;
    const controller = new AbortController();
    crmSalesApi
      .settings(controller.signal)
      .then((settings) => setCrmLinksActive(settings.active))
      // Without the setting the sale is still recorded, just without a link.
      .catch(() => undefined);
    return () => controller.abort();
  }, [mayLinkCustomer]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const inventory = await inventoryApi.allInventory(controller.signal);
      const warehousePage = await inventoryApi.warehouses(controller.signal);
      return { inventory, warehousePage };
    })()
      .then(({ inventory, warehousePage }) => {
        setProducts(inventory);
        setWarehouses(warehousePage.items);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(createSaleError(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const availableByPair = new Map<string, string>();
  const referencePriceByPair = new Map<string, string | null>();
  for (const inventory of products) {
    for (const balance of inventory.balances) {
      const pair = [inventory.product.id, balance.warehouse.id].join(':');
      availableByPair.set(pair, balance.quantity);
      referencePriceByPair.set(pair, balance.currentUnitPrice);
    }
  }

  const preview = previewSaleDraft(
    {
      businessDate,
      delivererText,
      deliveryPlace,
      lines,
      observations,
      paymentMethodText,
      salesChannelText,
      shippingAmount,
      status,
    },
    availableByPair,
    referencePriceByPair,
  );
  const canSubmit = preview.kind === 'valid' && !submitting && !loading;

  /** Any change is a new intent, so it gets a fresh idempotency key. */
  function changeIntent(action: () => void) {
    action();
    setError(null);
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  function updateLine(index: number, patch: Partial<SaleDraftLine>) {
    changeIntent(() =>
      setLines((current) =>
        current.map((line, position) =>
          position === index ? { ...line, ...patch } : line,
        ),
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || preview.kind !== 'valid' || submissionRef.current) return;
    submissionRef.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const sale = await salesApi.create(
        customer
          ? { ...preview.request, crmCustomerId: customer.id }
          : preview.request,
        await getCsrfToken(),
        idempotencyKeyRef.current,
      );
      idempotencyKeyRef.current = crypto.randomUUID();
      onSuccess(sale);
    } catch (submissionError) {
      setError(createSaleError(submissionError));
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  }

  const issueMessage =
    preview.kind === 'invalid' && lines.some((line) => line.productId)
      ? saleDraftIssueMessage(preview.issue)
      : null;

  // FASE 10B. Escape, focus trap and focus restoration for this
  // aria-modal dialog; disabled while a submission is in flight, matching
  // the close control.
  const dialogRef = useModalDialog<HTMLElement>(onCancel, !submitting);

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="create-sale-title"
        aria-modal="true"
        className="adjustment-dialog sale-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="create-sale-title">Registrar venta</h2>
          <p>
            El servidor calcula precios y totales y asigna el número de venta.
            El pago siempre queda pendiente al registrar.
          </p>
        </header>

        {loading ? (
          <p>Cargando productos y bodegas…</p>
        ) : (
          <form onSubmit={submit}>
            <div className="sale-form-grid">
              <div className="filter-field sale-seller-field">
                <span>Vendedor</span>
                <strong>
                  {authState.kind === 'authenticated'
                    ? authState.session.displayName
                    : 'Sesión no disponible'}
                </strong>
                <small>Se asigna automáticamente a tu cuenta.</small>
              </div>
              <label className="filter-field">
                <span>Fecha</span>
                <input
                  onChange={(event) =>
                    changeIntent(() => setBusinessDate(event.target.value))
                  }
                  required
                  type="date"
                  value={businessDate}
                />
              </label>
              <label className="filter-field">
                <span>Entrega</span>
                <select
                  onChange={(event) =>
                    changeIntent(() =>
                      setStatus(event.target.value as SaleCreationStatus),
                    )
                  }
                  value={status}
                >
                  <option value="IN_TRANSIT">En tránsito</option>
                  <option value="COMPLETED">Completada</option>
                </select>
              </label>
              <label className="filter-field">
                <span>Envío (C$)</span>
                <input
                  inputMode="decimal"
                  onChange={(event) =>
                    changeIntent(() => setShippingAmount(event.target.value))
                  }
                  placeholder="0.00"
                  value={shippingAmount}
                />
              </label>
            </div>

            {mayLinkCustomer && crmLinksActive ? (
              <fieldset className="sale-lines">
                <legend>Cliente (opcional)</legend>
                <CrmCustomerPicker
                  onSelect={(selected) =>
                    changeIntent(() => setCustomer(selected))
                  }
                  selected={customer}
                />
                <small className="field-help">
                  La venta queda vinculada a esa ficha del CRM al registrarse.
                </small>
              </fieldset>
            ) : null}

            {/*
              Logistics is separated from the cart on purpose: product, amount
              and quantity are typed on every sale, while channel and address
              are context. Mixing them slows down the frequent path.
            */}
            <fieldset className="sale-lines">
              <legend>Logística y canal</legend>
              <div className="sale-form-grid">
                <label className="filter-field">
                  <span>Canal de venta</span>
                  <select
                    onChange={(event) =>
                      changeIntent(() =>
                        setSalesChannelText(event.target.value),
                      )
                    }
                    value={salesChannelText}
                  >
                    <option value="">Sin especificar</option>
                    <option value="Facebook Marketplace">
                      Facebook Marketplace
                    </option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Instagram">Instagram</option>
                    <option value="TikTok">TikTok</option>
                    <option value="Presencial/Local">Presencial/Local</option>
                    <option value="Otro">Otro</option>
                  </select>
                </label>
                <label className="filter-field">
                  <span>Método de pago</span>
                  <select
                    onChange={(event) =>
                      changeIntent(() =>
                        setPaymentMethodText(event.target.value),
                      )
                    }
                    value={paymentMethodText}
                  >
                    <option value="">Sin especificar</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Digital">Digital</option>
                  </select>
                </label>
                <label className="filter-field">
                  <span>Repartidor</span>
                  <input
                    maxLength={200}
                    onChange={(event) =>
                      changeIntent(() => setDelivererText(event.target.value))
                    }
                    placeholder="Quién lo lleva"
                    value={delivererText}
                  />
                </label>
                <label className="filter-field">
                  <span>Dirección</span>
                  <input
                    maxLength={500}
                    onChange={(event) =>
                      changeIntent(() => setDeliveryPlace(event.target.value))
                    }
                    placeholder="Dirección o punto de encuentro"
                    value={deliveryPlace}
                  />
                </label>
              </div>
              <label className="filter-field">
                <span>Observaciones</span>
                <textarea
                  maxLength={1000}
                  onChange={(event) =>
                    changeIntent(() => setObservations(event.target.value))
                  }
                  placeholder="Notas del pedido"
                  rows={2}
                  value={observations}
                />
              </label>
            </fieldset>

            <fieldset className="sale-lines">
              <legend>Líneas</legend>
              {lines.map((line, index) => {
                const pair = [line.productId, line.warehouseId].join(':');
                const stock = availableByPair.get(pair);
                const reference = referencePriceByPair.get(pair) ?? null;
                return (
                  <div className="sale-line" key={index}>
                    <SaleProductField
                      formatQuantity={formatQuantity}
                      inventory={products}
                      onSelect={(productId) => updateLine(index, { productId })}
                      value={line.productId}
                    />
                    <label>
                      <span>Bodega</span>
                      <select
                        onChange={(event) =>
                          updateLine(index, { warehouseId: event.target.value })
                        }
                        value={line.warehouseId}
                      >
                        <option value="">Selecciona…</option>
                        {warehouses.map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id}>
                            {warehouse.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Cantidad</span>
                      <input
                        inputMode="decimal"
                        onChange={(event) =>
                          updateLine(index, { quantity: event.target.value })
                        }
                        value={line.quantity}
                      />
                    </label>
                    <label>
                      <span>Precio (opcional)</span>
                      <input
                        inputMode="decimal"
                        onChange={(event) =>
                          updateLine(index, { unitPrice: event.target.value })
                        }
                        placeholder={reference ?? 'Sin referencia'}
                        value={line.unitPrice}
                      />
                    </label>
                    <p className="sale-line-hint">
                      {line.productId && line.warehouseId
                        ? stock
                          ? 'Disponible: ' + formatQuantity(stock)
                          : 'Sin saldo en esa bodega'
                        : 'Selecciona producto y bodega'}
                    </p>
                    {lines.length > 1 ? (
                      <button
                        className="secondary-button"
                        onClick={() =>
                          changeIntent(() =>
                            setLines((current) =>
                              current.filter(
                                (_, position) => position !== index,
                              ),
                            ),
                          )
                        }
                        type="button"
                      >
                        Quitar línea
                      </button>
                    ) : null}
                  </div>
                );
              })}
              <button
                className="secondary-button"
                onClick={() =>
                  changeIntent(() =>
                    setLines((current) => [...current, emptyLine]),
                  )
                }
                type="button"
              >
                Agregar línea
              </button>
            </fieldset>

            {preview.kind === 'valid' ? (
              <div
                className="adjustment-preview"
                data-valid="true"
                role="status"
              >
                Estimado: {formatMoney(preview.estimatedTotal)} con envío
                incluido. El servidor recalcula y su resultado es el definitivo.
              </div>
            ) : issueMessage ? (
              <div className="form-feedback" data-tone="warning" role="status">
                {issueMessage}
              </div>
            ) : null}

            {error ? (
              <div className="form-feedback" data-tone="error" role="alert">
                {error}
              </div>
            ) : null}

            <footer className="dialog-actions">
              <button
                className="secondary-button"
                onClick={onCancel}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="primary-button"
                disabled={!canSubmit}
                type="submit"
              >
                {submitting ? 'Registrando…' : 'Registrar venta'}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}
