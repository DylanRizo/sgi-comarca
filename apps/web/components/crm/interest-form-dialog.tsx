'use client';

import {
  crmLimits,
  type CrmCustomerRef,
  type CrmInterestKind,
  type CrmProductInterestView,
  type CrmProductRef,
} from '@sgi/contracts';
import { type FormEvent, useState } from 'react';

import { CrmCustomerPicker } from '@/components/crm/crm-customer-picker';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmSalesApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';

const quantityPattern = /^(?:0|[1-9]\d{0,13})(?:\.\d{1,4})?$/u;

/** Note a product a customer asked about, or give them a waitlist place. */
export function InterestFormDialog({
  customer,
  onCancel,
  onSaved,
}: Readonly<{
  customer?: CrmCustomerRef;
  onCancel: () => void;
  onSaved: (interest: CrmProductInterestView) => void;
}>) {
  const command = useCrmCommand();
  const [selected, setSelected] = useState<CrmCustomerRef | null>(
    customer ?? null,
  );
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<readonly CrmProductRef[] | null>(
    null,
  );
  const [searchFailed, setSearchFailed] = useState(false);
  const [product, setProduct] = useState<CrmProductRef | null>(null);
  const [kind, setKind] = useState<CrmInterestKind>('WAITLIST');
  const [quantity, setQuantity] = useState('');
  const [variantNote, setVariantNote] = useState('');

  function change(apply: () => void) {
    apply();
    command.changed();
  }

  async function searchProducts() {
    setSearchFailed(false);
    try {
      setProducts(await crmSalesApi.products(query.trim()));
    } catch {
      setSearchFailed(true);
    }
  }

  const quantityText = quantity.trim();
  const quantityValid =
    quantityText === '' ||
    (quantityPattern.test(quantityText) && Number(quantityText) > 0);
  const canSubmit =
    selected !== null &&
    product !== null &&
    quantityValid &&
    !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selected || !product) return;
    const saved = await command.run((csrf, key) =>
      crmSalesApi.createInterest(
        {
          customerId: selected.id,
          kind,
          productId: product.id,
          quantity: quantityText || null,
          variantNote: variantNote.trim() || null,
        },
        csrf,
        key,
      ),
    );
    if (saved) onSaved(saved);
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !command.submitting);

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-interest-title"
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-interest-title">Anotar producto</h2>
          <p>
            Anotar no aparta inventario. La lista de espera respeta el orden de
            llegada y nadie avanza de estado sin que una persona lo marque.
          </p>
        </header>
        <form className="work-form" noValidate onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            {customer ? (
              <p>
                <span className="detail-label">Ficha</span>
                <strong>
                  {customer.displayName} · {customer.customerNumber}
                </strong>
              </p>
            ) : (
              <CrmCustomerPicker
                onSelect={(picked) => change(() => setSelected(picked))}
                selected={selected}
              />
            )}

            {product ? (
              <div className="crm-picked">
                <span className="detail-label">Producto</span>
                <strong>
                  {product.name} · {product.code}
                </strong>
                <button
                  className="link-button"
                  onClick={() => change(() => setProduct(null))}
                  type="button"
                >
                  Cambiar producto
                </button>
              </div>
            ) : (
              <div className="crm-picker">
                <label className="filter-field">
                  <span>Buscar producto</span>
                  <input
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void searchProducts();
                      }
                    }}
                    placeholder="Nombre o código"
                    type="search"
                    value={query}
                  />
                </label>
                <button
                  className="secondary-button"
                  onClick={() => void searchProducts()}
                  type="button"
                >
                  Buscar producto
                </button>
                {searchFailed ? (
                  <p className="inline-error" role="alert">
                    No se pudo buscar. Intenta de nuevo.
                  </p>
                ) : null}
                {products ? (
                  products.length === 0 ? (
                    <p className="field-help">
                      Sin productos activos con ese texto.
                    </p>
                  ) : (
                    <ul
                      aria-label="Productos encontrados"
                      className="crm-picker-results"
                    >
                      {products.map((entry) => (
                        <li key={entry.id}>
                          <button
                            className="link-button"
                            onClick={() => change(() => setProduct(entry))}
                            type="button"
                          >
                            {entry.name} · {entry.code}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                ) : null}
              </div>
            )}

            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Tipo</span>
                <select
                  onChange={(event) =>
                    change(() => setKind(event.target.value as CrmInterestKind))
                  }
                  value={kind}
                >
                  <option value="WAITLIST">Lista de espera</option>
                  <option value="INTEREST">Interés</option>
                </select>
              </label>
              <label className="filter-field">
                <span>Cantidad (opcional)</span>
                <input
                  aria-invalid={quantityValid ? undefined : true}
                  inputMode="decimal"
                  onChange={(event) =>
                    change(() => setQuantity(event.target.value))
                  }
                  placeholder="1"
                  value={quantity}
                />
              </label>
              <label className="filter-field">
                <span>Variante (opcional)</span>
                <input
                  maxLength={crmLimits.variantNote}
                  onChange={(event) =>
                    change(() => setVariantNote(event.target.value))
                  }
                  placeholder="Color, talla o modelo"
                  value={variantNote}
                />
              </label>
            </div>
            {quantityValid ? null : (
              <div className="form-feedback" data-tone="warning" role="status">
                La cantidad debe ser mayor que cero, con hasta cuatro decimales.
              </div>
            )}
            {command.error ? (
              <div className="form-feedback" data-tone="error" role="alert">
                {command.error}
              </div>
            ) : null}
          </fieldset>
          <footer className="dialog-actions">
            <button
              className="secondary-button"
              disabled={command.submitting}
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
              {command.submitting ? 'Guardando…' : 'Anotar producto'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
