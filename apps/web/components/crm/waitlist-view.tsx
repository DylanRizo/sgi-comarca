'use client';

import type { CrmWaitlistBoard } from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { InterestActions } from '@/components/crm/interest-actions';
import { InterestFormDialog } from '@/components/crm/interest-form-dialog';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import { formatCrmDateTime, interestStatusBadge } from '@/lib/crm/presentation';
import { crmSalesApi } from '@/lib/http/crm-api';
import { formatQuantity } from '@/lib/inventory/presentation';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

/**
 * ADR-027 CRM-3: who is waiting for which product, in order of arrival.
 * Availability is informative and needs `inventory.read`; nothing reserves
 * stock or advances a place by itself.
 */
export function WaitlistView() {
  const { refreshSession, state } = useAuth();
  const permissions =
    state.kind === 'authenticated' ? state.session.permissions : [];
  const canManage = permissions.includes('crm.manage');
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<CrmWaitlistBoard | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmSalesApi
        .waitlist(query ? { q: query } : {}, controller.signal)
        .then((loaded) => {
          setError(null);
          setData(loaded);
        })
        .catch((requestError: unknown) => {
          if (controller.signal.aborted) return;
          setError(requestError);
          void refreshSession().catch(() => undefined);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);
    return () => {
      window.clearTimeout(scheduled);
      controller.abort();
    };
  }, [query, refreshSession, reload]);

  function refresh(message: string) {
    setAdding(false);
    setNotice(message);
    setReload((value) => value + 1);
  }

  const errorPresentation = error ? presentReadError(error) : null;
  const waiting =
    data?.groups.reduce((total, group) => total + group.entries.length, 0) ?? 0;

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Lista de espera</h1>
          <p>
            Clientes que esperan un producto, por orden de llegada. Anotar no
            aparta inventario.
          </p>
        </div>
        <div className="page-heading-actions">
          {data ? (
            <span className="result-count">{waiting} en espera</span>
          ) : null}
          {canManage ? (
            <button
              className="primary-button"
              onClick={() => setAdding(true)}
              type="button"
            >
              Anotar producto
            </button>
          ) : null}
        </div>
      </header>

      <form
        className="filter-bar crm-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setLoading(true);
          setQuery(draft.trim());
        }}
        role="search"
      >
        <label className="filter-field">
          <span>Producto</span>
          <input
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Nombre o código"
            type="search"
            value={draft}
          />
        </label>
        <button className="secondary-button" type="submit">
          Buscar
        </button>
      </form>

      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}

      {loading && !data ? (
        <ReadState title="Cargando lista de espera">
          <p>Consultando quién espera cada producto…</p>
        </ReadState>
      ) : errorPresentation ? (
        <ReadState
          action={
            <RetryButton
              onRetry={() => {
                setLoading(true);
                setReload((value) => value + 1);
              }}
            />
          }
          title={errorPresentation.title}
          tone={errorPresentation.tone}
        >
          <p>{errorPresentation.message}</p>
        </ReadState>
      ) : !data || data.groups.length === 0 ? (
        <ReadState title="Nadie en espera">
          <p>
            {query
              ? 'Ningún producto con ese texto tiene clientes en espera.'
              : 'Cuando anotes a un cliente en lista de espera aparecerá aquí.'}
          </p>
        </ReadState>
      ) : (
        <>
          {data.groups.map((group) => (
            <section
              aria-labelledby={`crm-waitlist-${group.product.id}`}
              className="detail-section"
              key={group.product.id}
            >
              <div className="section-heading crm-waitlist-heading">
                <h2 id={`crm-waitlist-${group.product.id}`}>
                  {group.product.name}
                  <span className="detail-label"> · {group.product.code}</span>
                </h2>
                <span className="detail-label">
                  {group.waiting} en espera
                  {group.notified > 0 ? ` · ${group.notified} avisados` : ''}
                  {group.availableQuantity !== null
                    ? ` · disponible ${formatQuantity(group.availableQuantity)}`
                    : ''}
                </span>
              </div>
              <ol className="crm-follow-up-list">
                {group.entries.map((entry) => {
                  const badge = interestStatusBadge(entry.status);
                  return (
                    <li className="crm-follow-up crm-interest" key={entry.id}>
                      <div>
                        <strong>
                          {entry.waitlistPosition}.{' '}
                          <Link
                            className="table-link"
                            href={
                              `/crm/customers/${entry.customer.id}` as Route
                            }
                          >
                            {entry.customer.displayName}
                          </Link>
                        </strong>
                        <span className="detail-label">
                          Anotado {formatCrmDateTime(entry.createdAt)}
                          {entry.quantity
                            ? ` · ${formatQuantity(entry.quantity)} u.`
                            : ''}
                          {entry.variantNote ? ` · ${entry.variantNote}` : ''}
                          {entry.notifiedAt
                            ? ` · avisado ${formatCrmDateTime(entry.notifiedAt)}`
                            : ''}
                        </span>
                        <span
                          className="status-badge"
                          data-active={
                            badge.tone === 'active' ? 'true' : undefined
                          }
                          data-tone={
                            badge.tone === 'active' ? undefined : badge.tone
                          }
                        >
                          {badge.label}
                        </span>
                      </div>
                      {canManage ? (
                        <InterestActions
                          interest={entry}
                          onChanged={(_, message) => refresh(message)}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {data.truncated ? (
            <p className="field-help">
              Hay más productos con clientes en espera. Busca un producto para
              acotar la lista.
            </p>
          ) : null}
        </>
      )}

      {adding ? (
        <InterestFormDialog
          onCancel={() => setAdding(false)}
          onSaved={(saved) =>
            refresh(
              saved.waitlistPosition
                ? `${saved.customer.displayName} anotado en el puesto ${saved.waitlistPosition}.`
                : 'Producto anotado.',
            )
          }
        />
      ) : null}
    </main>
  );
}
