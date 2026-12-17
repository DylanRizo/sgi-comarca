'use client';

import type { CrmCustomerRef, CrmSaleLinkState } from '@sgi/contracts';
import { crmLimits } from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';

import { CrmCustomerPicker } from '@/components/crm/crm-customer-picker';
import { formatCrmDateTime, saleLinkSourceLabel } from '@/lib/crm/presentation';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmSalesApi } from '@/lib/http/crm-api';
import { useAuth } from '@/providers/auth-provider';

type Mode = 'idle' | 'link' | 'revoke';

/**
 * ADR-027 CRM-3: the CRM customer of one sale. Only new sales can be linked,
 * so older, imported or cancelled sales just say so.
 */
export function SaleCrmLinkPanel({ saleId }: Readonly<{ saleId: string }>) {
  const { state: authState } = useAuth();
  const permissions =
    authState.kind === 'authenticated' ? authState.session.permissions : [];
  const canRead = permissions.includes('crm.read');
  const canLink = permissions.includes('crm.sales.link');
  const [state, setState] = useState<CrmSaleLinkState | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState<Mode>('idle');
  const [customer, setCustomer] = useState<CrmCustomerRef | null>(null);
  const [text, setText] = useState('');
  const command = useCrmCommand();

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    crmSalesApi
      .saleLink(saleId, controller.signal)
      .then((loaded) => {
        setFailed(false);
        setState(loaded);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [canRead, reload, saleId]);

  if (!canRead) return null;

  function start(next: Mode) {
    command.changed();
    setMode(next);
    setCustomer(null);
    setText('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = text.trim();
    if (!note) return;
    const result =
      mode === 'link'
        ? customer
          ? await command.run((csrf, key) =>
              crmSalesApi.linkSale(
                saleId,
                { customerId: customer.id, note },
                csrf,
                key,
              ),
            )
          : null
        : await command.run((csrf, key) =>
            crmSalesApi.revokeSaleLink(saleId, { reason: note }, csrf, key),
          );
    if (result) {
      setState(result);
      setMode('idle');
    }
  }

  const active = state?.active ?? null;

  return (
    <section
      aria-labelledby="sale-crm-heading"
      className="sale-actions crm-sale-link"
    >
      <div className="section-heading">
        <h2 id="sale-crm-heading">Cliente del CRM</h2>
        {canLink && mode === 'idle' && state ? (
          active ? (
            <button
              className="secondary-button"
              onClick={() => start('revoke')}
              type="button"
            >
              Revocar vínculo
            </button>
          ) : state.linkable ? (
            <button
              className="secondary-button"
              onClick={() => start('link')}
              type="button"
            >
              Vincular a una ficha
            </button>
          ) : null
        ) : null}
      </div>

      {failed ? (
        <div className="form-feedback" data-tone="error" role="alert">
          No se pudo consultar el vínculo con el CRM.{' '}
          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Reintentar
          </button>
        </div>
      ) : !state ? (
        <p className="field-help">Consultando el CRM…</p>
      ) : active ? (
        <div className="crm-sale-link-current">
          <Link
            className="table-link"
            href={`/crm/customers/${active.customer.id}` as Route}
          >
            {active.customer.displayName} · {active.customer.customerNumber}
          </Link>
          <span className="detail-label">
            {saleLinkSourceLabel(active.linkedVia)} ·{' '}
            {active.linkedBy.displayName} · {formatCrmDateTime(active.linkedAt)}
            {active.opportunity ? ` · ${active.opportunity.title}` : ''}
          </span>
          {active.note ? <p className="crm-notes">{active.note}</p> : null}
        </div>
      ) : (
        <p className="field-help">
          {state.linkable
            ? 'Sin ficha vinculada.'
            : 'Sin ficha vinculada. Solo se vinculan ventas nuevas, registradas después de activar el CRM y no anuladas.'}
        </p>
      )}

      {mode !== 'idle' ? (
        <form className="crm-sale-link-form" onSubmit={submit}>
          {mode === 'link' ? (
            <CrmCustomerPicker
              onSelect={(selected) => {
                command.changed();
                setCustomer(selected);
              }}
              selected={customer}
            />
          ) : null}
          <label className="filter-field">
            <span>
              {mode === 'link'
                ? 'Motivo del vínculo'
                : 'Motivo de la revocación'}
            </span>
            <textarea
              maxLength={
                mode === 'link'
                  ? crmLimits.saleLinkNote
                  : crmLimits.revokeReason
              }
              onChange={(event) => {
                command.changed();
                setText(event.target.value);
              }}
              required
              rows={2}
              value={text}
            />
          </label>
          {command.error ? (
            <div className="form-feedback" data-tone="error" role="alert">
              {command.error}
            </div>
          ) : null}
          <div className="crm-inline-actions">
            <button
              className="secondary-button"
              disabled={command.submitting}
              onClick={() => setMode('idle')}
              type="button"
            >
              Cancelar
            </button>
            <button
              className="primary-button"
              disabled={
                command.submitting ||
                !text.trim() ||
                (mode === 'link' && !customer)
              }
              type="submit"
            >
              {mode === 'link' ? 'Vincular' : 'Revocar'}
            </button>
          </div>
        </form>
      ) : null}

      {state && state.revoked.length > 0 ? (
        <details className="crm-sale-link-history">
          <summary>Vínculos revocados ({state.revoked.length})</summary>
          <ul>
            {state.revoked.map((link) => (
              <li key={link.id}>
                {link.customer.displayName} · {link.customer.customerNumber} ·{' '}
                revocado por {link.revokedBy?.displayName ?? '—'}
                {link.revokedAt
                  ? ` · ${formatCrmDateTime(link.revokedAt)}`
                  : ''}
                {link.revokeReason ? ` · ${link.revokeReason}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
