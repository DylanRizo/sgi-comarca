'use client';

import {
  crmContactKinds,
  crmLimits,
  type CrmChannelView,
  type CrmContactKind,
  type CrmCustomerDetail,
  type CrmDuplicateCandidate,
  type CrmPersonRef,
} from '@sgi/contracts';
import { Plus, Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import {
  createRequest,
  draftFromCustomer,
  draftProblems,
  emptyCustomerDraft,
  markPrimary,
  newContactDraft,
  settlePrimaries,
  type ContactDraft,
  type CustomerDraft,
  updateRequest,
} from '@/lib/crm/customer-draft';
import {
  contactKindLabel,
  crmMutationError,
  duplicateCandidates,
} from '@/lib/crm/presentation';
import { crmApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';
import { useAuth } from '@/providers/auth-provider';

/**
 * ADR-027 CRM-1. One dialog creates or edits a record. A possible duplicate is
 * shown, never silently merged or blocked: the person decides.
 */
export function CustomerFormDialog({
  customer,
  onCancel,
  onSaved,
}: Readonly<{
  customer?: CrmCustomerDetail;
  onCancel: () => void;
  onSaved: (customer: CrmCustomerDetail) => void;
}>) {
  const { getCsrfToken } = useAuth();
  const editing = customer !== undefined;
  const submissionRef = useRef(false);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [draft, setDraft] = useState<CustomerDraft>(() =>
    customer ? draftFromCustomer(customer) : emptyCustomerDraft(),
  );
  const [channels, setChannels] = useState<readonly CrmChannelView[]>([]);
  const [owners, setOwners] = useState<readonly CrmPersonRef[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<
    readonly CrmDuplicateCandidate[]
  >([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      crmApi.channels(controller.signal),
      crmApi.assignableUsers(controller.signal),
    ])
      .then(([loadedChannels, loadedOwners]) => {
        if (controller.signal.aborted) return;
        setChannels(loadedChannels);
        setOwners(loadedOwners);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, []);

  /** Any change is a new intent: new key, and earlier warnings no longer apply. */
  function change(update: (current: CustomerDraft) => CustomerDraft) {
    setDraft((current) => {
      const next = update(current);
      return next.contacts === current.contacts
        ? next
        : { ...next, contacts: settlePrimaries(next.contacts) };
    });
    setError(null);
    setDuplicates([]);
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  function changeContact(rowKey: string, patch: Partial<ContactDraft>) {
    change((current) => ({
      ...current,
      contacts: current.contacts.map((contact) =>
        contact.rowKey === rowKey ? { ...contact, ...patch } : contact,
      ),
    }));
  }

  const problems = draftProblems(draft);
  const acknowledging = duplicates.length > 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problems.length > 0 || submissionRef.current) return;
    submissionRef.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const csrf = await getCsrfToken();
      const saved = customer
        ? await crmApi.update(
            customer.id,
            updateRequest(draft, customer.version, acknowledging),
            csrf,
            idempotencyKeyRef.current,
          )
        : await crmApi.create(
            createRequest(draft, acknowledging),
            csrf,
            idempotencyKeyRef.current,
          );
      idempotencyKeyRef.current = crypto.randomUUID();
      onSaved(saved);
    } catch (submissionError) {
      const candidates = duplicateCandidates(submissionError);
      if (candidates.length > 0) {
        // Confirming is a different request, so it gets its own key.
        idempotencyKeyRef.current = crypto.randomUUID();
        setDuplicates(candidates);
      } else {
        setError(crmMutationError(submissionError));
      }
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !submitting);
  const titleId = 'crm-customer-form-title';

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id={titleId}>
            {editing ? 'Editar ficha' : 'Nuevo contacto comercial'}
          </h2>
          <p>
            Registra solo lo necesario para atender a la persona. La dirección
            completa no se guarda; usa la localidad para segmentar.
          </p>
        </header>

        <form className="work-form" noValidate onSubmit={submit}>
          {loadError ? (
            <div className="form-feedback" data-tone="warning" role="status">
              No se pudieron cargar los canales o responsables. Puedes guardar
              la ficha sin ellos.
            </div>
          ) : null}
          <fieldset disabled={submitting}>
            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Nombre</span>
                <input
                  autoComplete="off"
                  maxLength={crmLimits.displayName}
                  onChange={(event) =>
                    change((current) => ({
                      ...current,
                      displayName: event.target.value,
                    }))
                  }
                  required
                  value={draft.displayName}
                />
              </label>
              <label className="filter-field">
                <span>Tipo</span>
                <select
                  onChange={(event) =>
                    change((current) => ({
                      ...current,
                      kind:
                        event.target.value === 'BUSINESS'
                          ? 'BUSINESS'
                          : 'PERSON',
                    }))
                  }
                  value={draft.kind}
                >
                  <option value="PERSON">Persona</option>
                  <option value="BUSINESS">Negocio</option>
                </select>
              </label>
              <label className="filter-field">
                <span>Canal de origen</span>
                <select
                  onChange={(event) =>
                    change((current) => ({
                      ...current,
                      sourceChannelId: event.target.value,
                    }))
                  }
                  value={draft.sourceChannelId}
                >
                  <option value="">Sin especificar</option>
                  {customer?.sourceChannel &&
                  !channels.some(
                    (channel) => channel.id === customer.sourceChannel?.id,
                  ) ? (
                    <option value={customer.sourceChannel.id}>
                      {customer.sourceChannel.name}
                    </option>
                  ) : null}
                  {channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filter-field">
                <span>Responsable</span>
                <select
                  onChange={(event) =>
                    change((current) => ({
                      ...current,
                      ownerUserId: event.target.value,
                    }))
                  }
                  value={draft.ownerUserId}
                >
                  <option value="">Sin asignar</option>
                  {customer?.owner &&
                  !owners.some((owner) => owner.id === customer.owner?.id) ? (
                    <option value={customer.owner.id}>
                      {customer.owner.displayName}
                    </option>
                  ) : null}
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filter-field">
                <span>Localidad (opcional)</span>
                <input
                  maxLength={crmLimits.locality}
                  onChange={(event) =>
                    change((current) => ({
                      ...current,
                      locality: event.target.value,
                    }))
                  }
                  placeholder="Municipio o zona"
                  value={draft.locality}
                />
              </label>
            </div>

            <fieldset className="crm-contacts">
              <legend>Contactos</legend>
              {draft.contacts.length === 0 ? (
                <p className="field-help">
                  Agrega al menos un medio para responder, si lo tienes.
                </p>
              ) : null}
              {draft.contacts.map((contact, index) => (
                <div className="crm-contact-row" key={contact.rowKey}>
                  <label className="filter-field">
                    <span>Tipo de contacto {index + 1}</span>
                    <select
                      onChange={(event) =>
                        changeContact(contact.rowKey, {
                          isPrimary: false,
                          kind: event.target.value as CrmContactKind,
                        })
                      }
                      value={contact.kind}
                    >
                      {crmContactKinds.map((kind) => (
                        <option key={kind} value={kind}>
                          {contactKindLabel(kind)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="filter-field">
                    <span>Valor del contacto {index + 1}</span>
                    <input
                      autoComplete="off"
                      maxLength={crmLimits.contactValue}
                      onChange={(event) =>
                        changeContact(contact.rowKey, {
                          value: event.target.value,
                        })
                      }
                      required
                      value={contact.value}
                    />
                  </label>
                  <label className="filter-field">
                    <span>Etiqueta {index + 1} (opcional)</span>
                    <input
                      maxLength={crmLimits.contactLabel}
                      onChange={(event) =>
                        changeContact(contact.rowKey, {
                          label: event.target.value,
                        })
                      }
                      placeholder="Personal, trabajo…"
                      value={contact.label}
                    />
                  </label>
                  <label className="checkbox-field">
                    <input
                      checked={contact.isPrimary}
                      onChange={() =>
                        change((current) => ({
                          ...current,
                          contacts: markPrimary(
                            current.contacts,
                            contact.rowKey,
                          ),
                        }))
                      }
                      type="checkbox"
                    />
                    <span>Principal</span>
                  </label>
                  <button
                    aria-label={`Eliminar contacto ${index + 1}`}
                    className="icon-button"
                    onClick={() =>
                      change((current) => ({
                        ...current,
                        contacts: current.contacts.filter(
                          (candidate) => candidate.rowKey !== contact.rowKey,
                        ),
                      }))
                    }
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                </div>
              ))}
              <button
                className="secondary-button"
                disabled={draft.contacts.length >= crmLimits.contactPoints}
                onClick={() =>
                  change((current) => ({
                    ...current,
                    contacts: [...current.contacts, newContactDraft()],
                  }))
                }
                type="button"
              >
                <Plus aria-hidden="true" size={16} /> Agregar contacto
              </button>
              {editing ? (
                <p className="field-help">
                  Un contacto guardado no cambia de valor: al editar su texto se
                  guarda como contacto nuevo y el anterior queda en el
                  historial.
                </p>
              ) : null}
            </fieldset>

            <label className="filter-field">
              <span>Notas (opcional)</span>
              <textarea
                maxLength={crmLimits.notes}
                onChange={(event) =>
                  change((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
                rows={3}
                value={draft.notes}
              />
            </label>

            {acknowledging ? (
              <div
                className="form-feedback crm-duplicates"
                data-tone="warning"
                role="alert"
              >
                <p>
                  <strong>Posible ficha duplicada.</strong> Estos registros ya
                  tienen alguno de los contactos:
                </p>
                <ul>
                  {duplicates.map((candidate) => (
                    <li key={candidate.id}>
                      <Link
                        href={`/crm/customers/${candidate.id}` as Route}
                        target="_blank"
                      >
                        {candidate.customerNumber} · {candidate.displayName}
                      </Link>{' '}
                      ({candidate.matchedKinds.map(contactKindLabel).join(', ')}
                      {candidate.archived ? ', archivada' : ''})
                    </li>
                  ))}
                </ul>
                <p>
                  Si es otra persona (por ejemplo, comparten teléfono), guarda
                  de todos modos. Si es la misma, cancela y edita la ficha
                  existente.
                </p>
              </div>
            ) : null}

            {problems.length > 0 && draft.displayName ? (
              <div className="form-feedback" data-tone="warning" role="status">
                {problems.join(' ')}
              </div>
            ) : null}
            {error ? (
              <div className="form-feedback" data-tone="error" role="alert">
                {error}
              </div>
            ) : null}
          </fieldset>

          <footer className="dialog-actions">
            <button
              className="secondary-button"
              disabled={submitting}
              onClick={onCancel}
              type="button"
            >
              Cancelar
            </button>
            <button
              className="primary-button"
              disabled={problems.length > 0 || submitting}
              type="submit"
            >
              {submitting
                ? 'Guardando…'
                : acknowledging
                  ? 'Guardar de todos modos'
                  : editing
                    ? 'Guardar cambios'
                    : 'Crear ficha'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
