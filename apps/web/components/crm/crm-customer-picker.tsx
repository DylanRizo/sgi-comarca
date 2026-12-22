'use client';

import type { CrmCustomerRef } from '@sgi/contracts';
import { useState } from 'react';

import { crmApi } from '@/lib/http/crm-api';

/** Search the directory and choose one active record. */
export function CrmCustomerPicker({
  onSelect,
  selected,
}: Readonly<{
  onSelect: (customer: CrmCustomerRef | null) => void;
  selected: CrmCustomerRef | null;
}>) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<readonly CrmCustomerRef[] | null>(
    null,
  );
  const [failed, setFailed] = useState(false);

  async function search() {
    setFailed(false);
    try {
      const page = await crmApi.customers({ pageSize: 8, q: query.trim() });
      setResults(
        page.items.map(({ customerNumber, displayName, id }) => ({
          customerNumber,
          displayName,
          id,
        })),
      );
    } catch {
      setFailed(true);
    }
  }

  if (selected) {
    return (
      <div className="crm-picked">
        <span className="detail-label">Ficha</span>
        <strong>
          {selected.displayName} · {selected.customerNumber}
        </strong>
        <button
          className="link-button"
          onClick={() => {
            onSelect(null);
            setResults(null);
          }}
          type="button"
        >
          Cambiar ficha
        </button>
      </div>
    );
  }

  return (
    <div className="crm-picker">
      <label className="filter-field">
        <span>Buscar ficha</span>
        <input
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void search();
            }
          }}
          placeholder="Nombre, teléfono o CLI-…"
          type="search"
          value={query}
        />
      </label>
      <button
        className="secondary-button"
        onClick={() => void search()}
        type="button"
      >
        Buscar ficha
      </button>
      {failed ? (
        <p className="inline-error" role="alert">
          No se pudo buscar. Intenta de nuevo.
        </p>
      ) : null}
      {results ? (
        results.length === 0 ? (
          <p className="field-help">Sin coincidencias.</p>
        ) : (
          <ul aria-label="Fichas encontradas" className="crm-picker-results">
            {results.map((customer) => (
              <li key={customer.id}>
                <button
                  className="link-button"
                  onClick={() => onSelect(customer)}
                  type="button"
                >
                  {customer.displayName} · {customer.customerNumber}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
