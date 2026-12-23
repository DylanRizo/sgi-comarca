'use client';

import type { CrmContactPointView, CrmCustomerDetail } from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { ArchiveCustomerDialog } from '@/components/crm/archive-customer-dialog';
import { CustomerCommercialSections } from '@/components/crm/customer-commercial-sections';
import { CustomerSalesSections } from '@/components/crm/customer-sales-sections';
import { CustomerFormDialog } from '@/components/crm/customer-form-dialog';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import {
  contactKindLabel,
  crmMutationError,
  customerBadge,
  customerKindLabel,
  formatCrmDateTime,
} from '@/lib/crm/presentation';
import { whatsAppLink } from '@/lib/crm/whatsapp-link';
import { crmApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

/**
 * ADR-029 stage A. Opens the chat in another tab; the SGI cannot know whether a
 * message was sent, so it records nothing by itself.
 */
function WhatsAppAction({
  onOpened,
  point,
}: Readonly<{ onOpened: () => void; point: CrmContactPointView }>) {
  const href = whatsAppLink(point.value);
  if (!href) {
    return (
      <span className="detail-label">
        Número incompleto para WhatsApp. Agrégalo de nuevo con + y el código de
        país.
      </span>
    );
  }
  return (
    <a
      className="table-link"
      href={href}
      onClick={onOpened}
      rel="noopener noreferrer"
      target="_blank"
    >
      Abrir en WhatsApp
      <span className="visually-hidden">
        {' '}
        el {point.value} (se abre en otra pestaña)
      </span>
    </a>
  );
}

/** ADR-027 CRM-1 customer record. Activity, opportunities and purchases follow. */
export function CustomerDetailView({
  customerId,
}: Readonly<{ customerId: string }>) {
  const { getCsrfToken, refreshSession, state: authState } = useAuth();
  const [customer, setCustomer] = useState<CrmCustomerDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [whatsAppOpened, setWhatsAppOpened] = useState(false);
  const [recording, setRecording] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const restoreKeyRef = useRef(crypto.randomUUID());

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmApi
        .customer(customerId, controller.signal)
        .then((loaded) => {
          setError(null);
          setCustomer(loaded);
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
  }, [customerId, refreshSession, reload]);

  // Hiding controls is presentation; the backend authorizes every command.
  const canManage =
    authState.kind === 'authenticated' &&
    authState.session.permissions.includes('crm.manage');

  async function restore(current: CrmCustomerDetail) {
    if (restoring) return;
    setRestoring(true);
    setActionError(null);
    try {
      const restored = await crmApi.restore(
        current.id,
        { expectedVersion: current.version },
        await getCsrfToken(),
        restoreKeyRef.current,
      );
      restoreKeyRef.current = crypto.randomUUID();
      setCustomer(restored);
      setNotice('Ficha restaurada.');
    } catch (restoreError) {
      setActionError(crmMutationError(restoreError));
    } finally {
      setRestoring(false);
    }
  }

  const errorPresentation = error ? presentReadError(error) : null;
  const badge = customer ? customerBadge(customer) : null;

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">
            <Link href={'/crm' as Route}>Clientes</Link>
          </p>
          <h1>{customer ? customer.displayName : 'Ficha comercial'}</h1>
          {customer ? (
            <p>
              {customer.customerNumber} · {customerKindLabel(customer.kind)}
            </p>
          ) : null}
        </div>
        <div className="page-heading-actions">
          {badge ? (
            <span
              className="status-badge"
              data-active={badge.tone === 'active' ? 'true' : undefined}
              data-tone={badge.tone === 'active' ? undefined : badge.tone}
            >
              {badge.label}
            </span>
          ) : null}
          {customer && canManage && !customer.archived ? (
            <>
              <button
                className="primary-button"
                onClick={() => {
                  setNotice(null);
                  setEditing(true);
                }}
                type="button"
              >
                Editar ficha
              </button>
              <button
                className="secondary-button"
                onClick={() => {
                  setNotice(null);
                  setArchiving(true);
                }}
                type="button"
              >
                Archivar
              </button>
            </>
          ) : null}
          {customer && canManage && customer.archived ? (
            <button
              className="primary-button"
              disabled={restoring}
              onClick={() => void restore(customer)}
              type="button"
            >
              {restoring ? 'Restaurando…' : 'Restaurar ficha'}
            </button>
          ) : null}
        </div>
      </header>

      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}
      {actionError ? (
        <div className="form-feedback" data-tone="error" role="alert">
          {actionError}
        </div>
      ) : null}

      {loading ? (
        <ReadState title="Cargando ficha">
          <p>Consultando la ficha comercial…</p>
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
      ) : customer ? (
        <>
          {customer.archived ? (
            <div className="form-feedback" data-tone="warning" role="status">
              Archivada
              {customer.archivedAt
                ? ' el ' + formatCrmDateTime(customer.archivedAt)
                : ''}
              {customer.archivedBy
                ? ' por ' + customer.archivedBy.displayName
                : ''}
              . Motivo: {customer.archiveReason}
            </div>
          ) : null}
          <section className="detail-grid" aria-label="Resumen de la ficha">
            <div>
              <span className="detail-label">Relación</span>
              <strong>
                {customer.relationship === 'CUSTOMER' ? 'Cliente' : 'Prospecto'}
              </strong>
            </div>
            <div>
              <span className="detail-label">Responsable</span>
              <strong>{customer.owner?.displayName ?? 'Sin asignar'}</strong>
            </div>
            <div>
              <span className="detail-label">Canal de origen</span>
              <strong>
                {customer.sourceChannel?.name ?? 'Sin especificar'}
              </strong>
            </div>
            <div>
              <span className="detail-label">Localidad</span>
              <strong>{customer.locality ?? 'Sin localidad'}</strong>
            </div>
            <div>
              <span className="detail-label">Registrada</span>
              <strong>{formatCrmDateTime(customer.createdAt)}</strong>
              <span className="detail-label">
                por {customer.createdBy.displayName}
              </span>
            </div>
          </section>

          <section className="detail-section" aria-labelledby="crm-contacts">
            <div className="section-heading">
              <h2 id="crm-contacts">Contactos</h2>
            </div>
            {customer.contactPoints.length === 0 ? (
              <ReadState title="Sin contactos">
                <p>Esta ficha todavía no tiene medios de contacto.</p>
              </ReadState>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tipo</th>
                      <th>Contacto</th>
                      <th>Etiqueta</th>
                      <th>Principal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customer.contactPoints.map((point) => (
                      <tr key={point.id}>
                        <td data-label="Tipo">
                          {contactKindLabel(point.kind)}
                        </td>
                        <td data-label="Contacto">
                          <div className="crm-contact-value">
                            <strong>{point.value}</strong>
                            {point.kind === 'WHATSAPP' ? (
                              <WhatsAppAction
                                onOpened={() => setWhatsAppOpened(true)}
                                point={point}
                              />
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Etiqueta">{point.label ?? '—'}</td>
                        <td data-label="Principal">
                          {point.isPrimary ? 'Sí' : 'No'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {whatsAppOpened && canManage && !customer.archived ? (
              <div
                className="form-feedback crm-whatsapp-prompt"
                data-tone="info"
                role="status"
              >
                <span>
                  WhatsApp se abrió en otra pestaña. Si conversaron, anótalo: el
                  SGI no registra nada por sí solo.
                </span>
                <div className="crm-whatsapp-prompt-actions">
                  <button
                    className="secondary-button"
                    onClick={() => setRecording(true)}
                    type="button"
                  >
                    Anotar conversación
                  </button>
                  <button
                    className="secondary-button"
                    onClick={() => setWhatsAppOpened(false)}
                    type="button"
                  >
                    Ahora no
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          <section className="detail-section" aria-labelledby="crm-notes">
            <div className="section-heading">
              <h2 id="crm-notes">Notas</h2>
            </div>
            <p className="crm-notes">{customer.notes ?? 'Sin notas.'}</p>
          </section>

          <CustomerSalesSections customer={customer} />
          <CustomerCommercialSections
            customer={customer}
            onRecordingChange={setRecording}
            onRecorded={() => setWhatsAppOpened(false)}
            recording={recording}
          />
        </>
      ) : null}

      {editing && customer ? (
        <CustomerFormDialog
          customer={customer}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            setCustomer(saved);
            setNotice('Cambios guardados.');
          }}
        />
      ) : null}
      {archiving && customer ? (
        <ArchiveCustomerDialog
          customer={customer}
          onArchived={(archived) => {
            setArchiving(false);
            setCustomer(archived);
            setNotice('Ficha archivada.');
          }}
          onCancel={() => setArchiving(false)}
        />
      ) : null}
    </main>
  );
}
