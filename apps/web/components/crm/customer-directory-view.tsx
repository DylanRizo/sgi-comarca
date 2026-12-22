'use client';

import type {
  CrmChannelView,
  CrmCustomerListQuery,
  CrmCustomerSummary,
  CrmRelationship,
  CrmSegmentView,
  PaginatedData,
} from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';

import { CustomerFormDialog } from '@/components/crm/customer-form-dialog';
import { PaginationControls } from '@/components/inventory/pagination-controls';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import {
  contactKindLabel,
  customerBadge,
  customerKindLabel,
} from '@/lib/crm/presentation';
import { crmApi, crmInsightsApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

interface DirectoryDraft {
  q: string;
  segmentId: string;
  relationship: '' | CrmRelationship;
  channelId: string;
  mine: boolean;
  includeArchived: boolean;
}

const emptyDraft: DirectoryDraft = {
  segmentId: '',
  channelId: '',
  includeArchived: false,
  mine: false,
  q: '',
  relationship: '',
};

/** ADR-027 CRM-1: the shared customer and prospect directory. */
export function CustomerDirectoryView({
  initialSegmentId,
  openCreate = false,
}: Readonly<{ initialSegmentId?: string; openCreate?: boolean }>) {
  const router = useRouter();
  const { refreshSession, state: authState } = useAuth();
  const userId =
    authState.kind === 'authenticated' ? authState.session.userId : '';
  const canManage =
    authState.kind === 'authenticated' &&
    authState.session.permissions.includes('crm.manage');
  const [creating, setCreating] = useState(openCreate && canManage);
  const [draft, setDraft] = useState<DirectoryDraft>({
    ...emptyDraft,
    segmentId: initialSegmentId ?? '',
  });
  const [filters, setFilters] = useState<CrmCustomerListQuery>(
    initialSegmentId ? { segmentId: initialSegmentId } : {},
  );
  const [segments, setSegments] = useState<readonly CrmSegmentView[]>([]);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [customers, setCustomers] =
    useState<PaginatedData<CrmCustomerSummary> | null>(null);
  const [channels, setChannels] = useState<readonly CrmChannelView[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmApi
        .customers({ ...filters, page, pageSize: 25 }, controller.signal)
        .then((loaded) => {
          setError(null);
          setCustomers(loaded);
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
  }, [filters, page, refreshSession, reload]);

  useEffect(() => {
    const controller = new AbortController();
    crmApi
      .channels(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setChannels(loaded);
      })
      // The filter is optional; the directory still works without it.
      .catch(() => undefined);
    crmInsightsApi
      .segments({}, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setSegments(loaded);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setPage(1);
    const q = draft.q.trim();
    setFilters({
      ...(q ? { q } : {}),
      ...(draft.segmentId ? { segmentId: draft.segmentId } : {}),
      ...(draft.relationship ? { relationship: draft.relationship } : {}),
      ...(draft.channelId ? { channelId: draft.channelId } : {}),
      ...(draft.mine && userId ? { ownerUserId: userId } : {}),
      ...(draft.includeArchived ? { includeArchived: true } : {}),
    });
  }

  const errorPresentation = error ? presentReadError(error) : null;
  const filtered = Object.keys(filters).length > 0;

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Clientes y prospectos</h1>
          <p>
            Directorio compartido del equipo. Una ficha es «Cliente» cuando
            tiene una venta vinculada; mientras tanto es «Prospecto».
          </p>
        </div>
        <div className="page-heading-actions">
          {customers ? (
            <span className="result-count">
              {customers.pagination.totalItems} fichas
            </span>
          ) : null}
          {canManage ? (
            <button
              className="primary-button"
              onClick={() => setCreating(true)}
              type="button"
            >
              Nuevo contacto
            </button>
          ) : null}
        </div>
      </header>

      <form
        aria-label="Buscar en el directorio"
        className="filter-bar crm-filters"
        onSubmit={submit}
        role="search"
      >
        <label className="filter-field crm-search">
          <span>Buscar</span>
          <input
            maxLength={120}
            onChange={(event) =>
              setDraft((current) => ({ ...current, q: event.target.value }))
            }
            placeholder="Nombre, teléfono, usuario o CLI-…"
            type="search"
            value={draft.q}
          />
        </label>
        {segments.length > 0 ? (
          <label className="filter-field">
            <span>Segmento</span>
            <select
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  segmentId: event.target.value,
                }))
              }
              value={draft.segmentId}
            >
              <option value="">Todas las fichas</option>
              {segments.map((segment) => (
                <option key={segment.id} value={segment.id}>
                  {segment.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="filter-field">
          <span>Relación</span>
          <select
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                relationship: event.target.value as '' | CrmRelationship,
              }))
            }
            value={draft.relationship}
          >
            <option value="">Todas</option>
            <option value="PROSPECT">Prospectos</option>
            <option value="CUSTOMER">Clientes</option>
          </select>
        </label>
        <label className="filter-field">
          <span>Canal</span>
          <select
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                channelId: event.target.value,
              }))
            }
            value={draft.channelId}
          >
            <option value="">Todos los canales</option>
            {channels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.name}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-field">
          <input
            checked={draft.mine}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                mine: event.target.checked,
              }))
            }
            type="checkbox"
          />
          <span>Mis clientes</span>
        </label>
        <label className="checkbox-field">
          <input
            checked={draft.includeArchived}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                includeArchived: event.target.checked,
              }))
            }
            type="checkbox"
          />
          <span>Incluir archivadas</span>
        </label>
        <button className="primary-button" type="submit">
          Buscar
        </button>
      </form>

      {loading ? (
        <ReadState title="Cargando directorio">
          <p>Consultando las fichas comerciales…</p>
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
      ) : customers?.items.length === 0 ? (
        <ReadState title={filtered ? 'Sin resultados' : 'Directorio vacío'}>
          <p>
            {filtered
              ? 'Ninguna ficha coincide con la búsqueda.'
              : 'Todavía no hay fichas comerciales registradas.'}
          </p>
        </ReadState>
      ) : customers ? (
        <>
          <div className="data-table-wrap">
            <table className="data-table crm-table">
              <thead>
                <tr>
                  <th>Ficha</th>
                  <th>Relación</th>
                  <th>Contacto principal</th>
                  <th>Canal</th>
                  <th>Responsable</th>
                  <th>Localidad</th>
                </tr>
              </thead>
              <tbody>
                {customers.items.map((customer) => {
                  const badge = customerBadge(customer);
                  return (
                    <tr key={customer.id}>
                      <td data-label="Ficha">
                        <div>
                          <Link
                            aria-label={`Abrir la ficha de ${customer.displayName}`}
                            className="table-link"
                            href={`/crm/customers/${customer.id}` as Route}
                          >
                            <strong>{customer.displayName}</strong>
                          </Link>
                          <span className="detail-label">
                            {customer.customerNumber} ·{' '}
                            {customerKindLabel(customer.kind)}
                          </span>
                        </div>
                      </td>
                      <td data-label="Relación">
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
                      </td>
                      <td data-label="Contacto principal">
                        <div>
                          {customer.primaryContact ? (
                            <>
                              <span className="detail-label">
                                {contactKindLabel(customer.primaryContact.kind)}
                              </span>
                              {customer.primaryContact.value}
                            </>
                          ) : (
                            'Sin contacto'
                          )}
                        </div>
                      </td>
                      <td data-label="Canal">
                        {customer.sourceChannel?.name ?? 'Sin especificar'}
                      </td>
                      <td data-label="Responsable">
                        {customer.owner?.displayName ?? 'Sin asignar'}
                      </td>
                      <td data-label="Localidad">{customer.locality ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationControls
            onPage={(next) => {
              setLoading(true);
              setPage(next);
            }}
            pagination={customers.pagination}
          />
        </>
      ) : null}

      {creating ? (
        <CustomerFormDialog
          onCancel={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            router.push(`/crm/customers/${saved.id}` as Route);
          }}
        />
      ) : null}
    </main>
  );
}
