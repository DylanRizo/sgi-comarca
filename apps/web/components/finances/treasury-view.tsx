'use client';

import type {
  FinancialCategoryView,
  FinancialResponsibleView,
  TreasuryChoices,
  TreasuryEventView,
  TreasuryOverview,
} from '@sgi/contracts';
import { useEffect, useRef, useState } from 'react';

import { RetryButton } from '@/components/inventory/read-state';
import { ApiHttpError, apiRequest } from '@/lib/http/api-client';
import { financesApi } from '@/lib/http/finances-api';
import { formatMoney } from '@/lib/inventory/presentation';
import { useAuth } from '@/providers/auth-provider';
import { accountNames, AccountForm, managuaClock, MovementForm, movementNames, OpeningForm } from './treasury-forms';

const endpoint = '/api/v1/treasury';
const emptyChoices: TreasuryChoices = { closings: [], financeEntries: [], saleReceipts: [], cardCharges: [] };

type Screen = {
  overview: TreasuryOverview;
  choices: TreasuryChoices;
  users: readonly FinancialResponsibleView[];
  categories: readonly FinancialCategoryView[];
};
type Command = { path: string; key: string; body?: unknown };

function EventList({ events }: Readonly<{ events: TreasuryEventView[] }>) {
  if (!events.length) return <p>Todavía no hay movimientos.</p>;
  return (
    <div className="data-table-wrap">
      <table className="data-table">
        <thead><tr><th scope="col">Fecha en Managua</th><th scope="col">Movimiento</th><th scope="col">Cuentas</th><th scope="col">Resultado NIO</th></tr></thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td>{managuaClock.format(new Date(event.occurredAt))}</td>
              <td><strong>{movementNames[event.kind]}</strong><br />{event.note}<br />{event.actorName}</td>
              <td>{event.postings.map((posting) => (
                <div key={posting.accountName + posting.currency}>{posting.accountName} · {posting.currency} {posting.amount}</div>
              ))}</td>
              <td>{event.resultNio === null ? '—' : formatMoney(event.resultNio)}
                {event.exchangeDifferenceNio === null ? null : (
                  <div>Diferencial cambiario {formatMoney(event.exchangeDifferenceNio)}</div>
                )}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TreasuryView() {
  const { state, getCsrfToken } = useAuth();
  const permissions = state.kind === 'authenticated' ? state.session.permissions : [];
  const canRead = permissions.includes('treasury.read');
  const canManage = permissions.includes('treasury.manage');
  const canApprove = permissions.includes('treasury.adjustments.approve');
  const [screen, setScreen] = useState<Screen | null>(null);
  const [reload, setReload] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retry, setRetry] = useState<Command | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.all([
      apiRequest<TreasuryOverview>(endpoint, options),
      canManage ? apiRequest<TreasuryChoices>(endpoint + '/choices', options) : emptyChoices,
      canManage ? financesApi.responsibles(controller.signal) : [],
      canManage ? financesApi.categories(controller.signal) : [],
    ]).then(([overview, choices, users, categories]) => {
      if (controller.signal.aborted) return;
      setScreen({ overview, choices, users, categories });
      setError(null);
    }).catch(() => {
      if (!controller.signal.aborted) setError('No se pudo cargar Tesorería.');
    });
    return () => controller.abort();
  }, [canRead, canManage, reload]);

  async function send(command: Command) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setNotice(null);
    setError(null);
    try {
      const csrfToken = await getCsrfToken(retry !== null);
      await apiRequest<{ id: string }>(endpoint + command.path, {
        method: 'POST',
        csrfToken,
        idempotencyKey: command.key,
        ...(command.body === undefined ? {} : { body: command.body }),
      });
      setRetry(null);
      setNotice('Operación registrada.');
      setGeneration((value) => value + 1);
      setReload((value) => value + 1);
    } catch (requestError) {
      const known = requestError instanceof ApiHttpError && [400, 401, 403, 404, 409, 422].includes(requestError.status);
      setRetry(known && retry === null ? null : command);
      setError(known && requestError instanceof Error ? requestError.message :
        'La respuesta quedó pendiente de verificación. Reintentá el mismo envío.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function submit(path: string, body?: unknown) {
    if (retry || inFlight.current) return;
    void send({ path, key: crypto.randomUUID(), ...(body === undefined ? {} : { body }) });
  }

  if (!canRead || !screen) {
    return <main className="content-page" id="main-content">
      <h1>Tesorería</h1>
      <p>{state.kind === 'authenticated' && !canRead ? 'Tu cuenta requiere permiso para consultar Tesorería.' :
        error ?? 'Cargando Tesorería…'}</p>
      {error && canRead ? <RetryButton onRetry={() => setReload((value) => value + 1)} /> : null}
    </main>;
  }
  const { overview, choices, categories, users } = screen;
  const disabled = submitting || retry !== null;
  return (
    <main className="content-page" id="main-content">
      <header className="page-heading"><div>
        <p className="eyebrow">Finanzas</p>
        <h1>Tesorería</h1>
        {overview.openedAt ? <p>Apertura {managuaClock.format(new Date(overview.openedAt))} · Managua</p> :
          <p>La apertura está pendiente.</p>}
      </div></header>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {retry ? <button type="button" className="secondary-button" disabled={submitting} onClick={() => void send(retry)}>
        Reintentar el mismo envío
      </button> : null}
      <section className="totals-panel" aria-label="Saldos consolidados">
        <div><span className="detail-label">Dinero disponible</span><strong>{overview.availableNio === null ? 'Pendiente' : formatMoney(overview.availableNio)}</strong></div>
        <div><span className="detail-label">Dinero libre</span><strong>{overview.freeNio === null ? 'Pendiente' : formatMoney(overview.freeNio)}</strong></div>
        <div><span className="detail-label">Cambio NIO por USD</span><strong>{overview.rate?.value ?? 'Pendiente'}</strong>
          {overview.rate ? <span>{overview.rate.source === 'MANUAL' ? 'Manual' : 'Pago de tarjeta'} · {managuaClock.format(new Date(overview.rate.occurredAt))}</span> : null}</div>
      </section>
      {overview.byCurrency.length ? <ul aria-label="Saldos por moneda">{overview.byCurrency.map((row) => (
        <li key={row.currency}>{row.currency} · Disponible {row.available} · Deuda de tarjeta {row.debt}</li>
      ))}</ul> : null}
      {overview.unallocated.financeEntries || overview.unallocated.saleReceipts ? (
        <p role="status">Por vincular a una cuenta · {overview.unallocated.saleReceipts} recibos de venta y {overview.unallocated.financeEntries} asientos de Finanzas.</p>
      ) : null}
      <section className="content-panel" aria-labelledby="treasury-accounts">
        <h2 id="treasury-accounts">Cuentas</h2>
        {overview.accounts.length ? <div className="data-table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Cuenta</th><th scope="col">Tipo</th><th scope="col">Titular o custodio</th><th scope="col">Saldo</th></tr></thead>
          <tbody>{overview.accounts.map((account) => (
            <tr key={account.id}><td>{account.name}</td><td>{accountNames[account.kind]}</td>
              <td>{account.holderName ?? '—'}</td><td>{account.pockets.map((pocket) => (
                <div key={pocket.id}>{pocket.currency} · {pocket.balance ?? 'Pendiente'}</div>
              ))}</td></tr>
          ))}</tbody>
        </table></div> : <p>Todavía no hay cuentas configuradas.</p>}
        {canManage ? <details><summary>Agregar cuenta</summary><AccountForm key={generation} users={users} disabled={disabled} submit={submit} /></details> : null}
      </section>
      {canManage ? <section className="content-panel" aria-label={overview.openedAt ? 'Nuevo movimiento' : 'Apertura'}>
        {overview.openedAt ?
          <MovementForm key={generation} overview={overview} choices={choices} categories={categories} disabled={disabled} submit={submit} /> :
          <OpeningForm key={generation} overview={overview} choices={choices} disabled={disabled} submit={submit} />}
      </section> : null}
      <section className="content-panel" aria-labelledby="treasury-pending">
        <h2 id="treasury-pending">Ajustes pendientes</h2>
        {overview.pendingAdjustments.length ? <ul>{overview.pendingAdjustments.map((event) => (
          <li key={event.id}>
            <strong>{event.adjustment?.accountName} · {event.adjustment?.currency} {event.adjustment?.amount}</strong>
            <p>{event.note} · {event.actorName}</p>
            {canApprove ? <button className="secondary-button" type="button" disabled={disabled}
              onClick={() => {
                if (window.confirm('¿Aprobar y registrar este ajuste de Tesorería?')) {
                  submit('/adjustments/' + encodeURIComponent(event.id) + '/approve');
                }
              }}>Aprobar ajuste</button> : null}
          </li>
        ))}</ul> : <p>Sin ajustes pendientes.</p>}
      </section>
      <section className="content-panel" aria-labelledby="treasury-activity">
        <h2 id="treasury-activity">Movimientos recientes</h2>
        <EventList events={overview.recent} />
      </section>
    </main>
  );
}
