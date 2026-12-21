'use client';

import {
  crmLimits,
  type CrmChannelView,
  type CrmPersonRef,
  type CrmPipelineStageView,
  type CrmProductRef,
  type CrmRelationship,
  type CrmSegmentFilters,
  type CrmSegmentView,
} from '@sgi/contracts';
import { type FormEvent, useEffect, useState } from 'react';

import { useCrmCommand } from '@/lib/crm/use-crm-command';
import {
  crmApi,
  crmInsightsApi,
  crmPipelineApi,
  crmSalesApi,
} from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';
import { useAuth } from '@/providers/auth-provider';

interface Draft {
  name: string;
  description: string;
  relationship: '' | CrmRelationship;
  channelIds: string[];
  owner: string;
  locality: string;
  opportunity: '' | 'open' | 'none';
  stageId: string;
  minPurchases: string;
  purchasedWithinDays: string;
  noPurchaseForDays: string;
  product: CrmProductRef | null;
  waitlistOnly: boolean;
  noInteractionForDays: string;
  createdWithinDays: string;
}

function draftOf(segment: CrmSegmentView | undefined): Draft {
  const filters = segment?.filters ?? {};
  const text = (value: number | undefined) =>
    value === undefined ? '' : String(value);
  return {
    channelIds: [...(filters.channelIds ?? [])],
    createdWithinDays: text(filters.createdWithinDays),
    description: segment?.description ?? '',
    locality: filters.locality ?? '',
    minPurchases: text(filters.minPurchases),
    name: segment?.name ?? '',
    noInteractionForDays: text(filters.noInteractionForDays),
    noPurchaseForDays: text(filters.noPurchaseForDays),
    opportunity:
      filters.hasOpenOpportunity === true
        ? 'open'
        : filters.hasOpenOpportunity === false
          ? 'none'
          : '',
    owner: filters.ownerUserId ?? '',
    product: segment?.references.product ?? null,
    purchasedWithinDays: text(filters.purchasedWithinDays),
    relationship: filters.relationship ?? '',
    stageId: filters.stageId ?? '',
    waitlistOnly: filters.waitlistOnly ?? false,
  };
}

/** A whole number within bounds, or undefined when blank; NaN when wrong. */
function wholeNumber(value: string, maximum: number): number | undefined {
  const text = value.trim();
  if (!text) return undefined;
  const parsed = Number(text);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= maximum
    ? parsed
    : Number.NaN;
}

function filtersOf(draft: Draft): CrmSegmentFilters | null {
  const days = (value: string) => wholeNumber(value, crmLimits.segmentDays);
  const numbers = {
    createdWithinDays: days(draft.createdWithinDays),
    minPurchases: wholeNumber(draft.minPurchases, crmLimits.segmentPurchases),
    noInteractionForDays: days(draft.noInteractionForDays),
    noPurchaseForDays: days(draft.noPurchaseForDays),
    purchasedWithinDays: days(draft.purchasedWithinDays),
  };
  if (Object.values(numbers).some((value) => Number.isNaN(value))) return null;
  const filters: CrmSegmentFilters = {
    ...(draft.relationship ? { relationship: draft.relationship } : {}),
    ...(draft.channelIds.length > 0 ? { channelIds: draft.channelIds } : {}),
    ...(draft.owner ? { ownerUserId: draft.owner } : {}),
    ...(draft.locality.trim() ? { locality: draft.locality.trim() } : {}),
    ...(draft.opportunity === 'open'
      ? {
          hasOpenOpportunity: true,
          ...(draft.stageId ? { stageId: draft.stageId } : {}),
        }
      : {}),
    ...(draft.opportunity === 'none' ? { hasOpenOpportunity: false } : {}),
    ...(draft.product
      ? {
          interestProductId: draft.product.id,
          ...(draft.waitlistOnly ? { waitlistOnly: true } : {}),
        }
      : {}),
  };
  for (const [key, value] of Object.entries(numbers)) {
    if (value !== undefined) {
      (filters as Record<string, number>)[key] = value;
    }
  }
  return filters;
}

/** Create or edit a team-wide segment over the closed filter list. */
export function SegmentFormDialog({
  onCancel,
  onSaved,
  segment,
}: Readonly<{
  onCancel: () => void;
  onSaved: (segment: CrmSegmentView) => void;
  segment?: CrmSegmentView;
}>) {
  const { state } = useAuth();
  const canFilterPurchases =
    state.kind === 'authenticated' &&
    state.session.permissions.includes('sales.read');
  const command = useCrmCommand();
  const [draft, setDraft] = useState<Draft>(() => draftOf(segment));
  const [channels, setChannels] = useState<readonly CrmChannelView[]>([]);
  const [people, setPeople] = useState<readonly CrmPersonRef[]>([]);
  const [stages, setStages] = useState<readonly CrmPipelineStageView[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [products, setProducts] = useState<readonly CrmProductRef[] | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    // Each list is optional: the form still saves without one of them.
    crmApi
      .channels(controller.signal)
      .then(setChannels)
      .catch(() => undefined);
    crmApi
      .assignableUsers(controller.signal)
      .then(setPeople)
      .catch(() => undefined);
    crmPipelineApi
      .stages(controller.signal)
      .then((loaded) =>
        setStages(loaded.filter((stage) => stage.outcome === 'OPEN')),
      )
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  function change(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    command.changed();
  }

  const filters = filtersOf(draft);
  const empty = filters !== null && Object.keys(filters).length === 0;
  const canSubmit =
    draft.name.trim().length > 0 &&
    filters !== null &&
    !empty &&
    !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !filters) return;
    const description = draft.description.trim() || null;
    const saved = await command.run((csrf, key) =>
      segment
        ? crmInsightsApi.updateSegment(
            segment.id,
            {
              description,
              expectedVersion: segment.version,
              filters,
              name: draft.name.trim(),
            },
            csrf,
            key,
          )
        : crmInsightsApi.createSegment(
            { description, filters, name: draft.name.trim() },
            csrf,
            key,
          ),
    );
    if (saved) onSaved(saved);
  }

  async function searchProducts() {
    try {
      setProducts(await crmSalesApi.products(productQuery.trim()));
    } catch {
      setProducts([]);
    }
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !command.submitting);
  const title = segment ? 'Editar segmento' : 'Nuevo segmento';

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-segment-title"
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-segment-title">{title}</h2>
          <p>
            Lo ve todo el equipo. Sus fichas se calculan en cada consulta con
            estos filtros; las archivadas nunca entran.
          </p>
        </header>
        <form className="work-form" noValidate onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Nombre</span>
                <input
                  maxLength={crmLimits.segmentName}
                  onChange={(event) => change({ name: event.target.value })}
                  value={draft.name}
                />
              </label>
              <label className="filter-field">
                <span>Descripción (opcional)</span>
                <input
                  maxLength={crmLimits.segmentDescription}
                  onChange={(event) =>
                    change({ description: event.target.value })
                  }
                  value={draft.description}
                />
              </label>
            </div>

            <fieldset className="sale-lines">
              <legend>Ficha</legend>
              <div className="sale-form-grid">
                <label className="filter-field">
                  <span>Relación</span>
                  <select
                    onChange={(event) =>
                      change({
                        relationship: event.target.value as
                          '' | CrmRelationship,
                      })
                    }
                    value={draft.relationship}
                  >
                    <option value="">Clientes y prospectos</option>
                    <option value="CUSTOMER">Solo clientes</option>
                    <option value="PROSPECT">Solo prospectos</option>
                  </select>
                </label>
                <label className="filter-field">
                  <span>Responsable</span>
                  <select
                    onChange={(event) => change({ owner: event.target.value })}
                    value={draft.owner}
                  >
                    <option value="">Cualquiera</option>
                    <option value="UNASSIGNED">Sin responsable</option>
                    {people.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-field">
                  <span>Localidad contiene</span>
                  <input
                    maxLength={crmLimits.locality}
                    onChange={(event) =>
                      change({ locality: event.target.value })
                    }
                    value={draft.locality}
                  />
                </label>
                <label className="filter-field">
                  <span>Creada en los últimos (días)</span>
                  <input
                    inputMode="numeric"
                    onChange={(event) =>
                      change({ createdWithinDays: event.target.value })
                    }
                    value={draft.createdWithinDays}
                  />
                </label>
              </div>
              {channels.length > 0 ? (
                <div
                  aria-label="Canales de origen"
                  className="crm-inline-actions"
                  role="group"
                >
                  {channels.map((channel) => (
                    <label className="checkbox-field" key={channel.id}>
                      <input
                        checked={draft.channelIds.includes(channel.id)}
                        onChange={(event) =>
                          change({
                            channelIds: event.target.checked
                              ? [...draft.channelIds, channel.id]
                              : draft.channelIds.filter(
                                  (id) => id !== channel.id,
                                ),
                          })
                        }
                        type="checkbox"
                      />
                      <span>{channel.name}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </fieldset>

            <fieldset className="sale-lines">
              <legend>Actividad comercial</legend>
              <div className="sale-form-grid">
                <label className="filter-field">
                  <span>Oportunidad abierta</span>
                  <select
                    onChange={(event) =>
                      change({
                        opportunity: event.target.value as Draft['opportunity'],
                        stageId: '',
                      })
                    }
                    value={draft.opportunity}
                  >
                    <option value="">Indiferente</option>
                    <option value="open">Con oportunidad abierta</option>
                    <option value="none">Sin oportunidad abierta</option>
                  </select>
                </label>
                {draft.opportunity === 'open' && stages.length > 0 ? (
                  <label className="filter-field">
                    <span>Etapa</span>
                    <select
                      onChange={(event) =>
                        change({ stageId: event.target.value })
                      }
                      value={draft.stageId}
                    >
                      <option value="">Cualquier etapa abierta</option>
                      {stages.map((stage) => (
                        <option key={stage.id} value={stage.id}>
                          {stage.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="filter-field">
                  <span>Sin interacciones en (días)</span>
                  <input
                    inputMode="numeric"
                    onChange={(event) =>
                      change({ noInteractionForDays: event.target.value })
                    }
                    value={draft.noInteractionForDays}
                  />
                </label>
              </div>
              {draft.product ? (
                <div className="crm-picked">
                  <span className="detail-label">Producto anotado</span>
                  <strong>
                    {draft.product.name} · {draft.product.code}
                  </strong>
                  <label className="checkbox-field">
                    <input
                      checked={draft.waitlistOnly}
                      onChange={(event) =>
                        change({ waitlistOnly: event.target.checked })
                      }
                      type="checkbox"
                    />
                    <span>Solo lista de espera</span>
                  </label>
                  <button
                    className="link-button"
                    onClick={() =>
                      change({ product: null, waitlistOnly: false })
                    }
                    type="button"
                  >
                    Quitar producto
                  </button>
                </div>
              ) : (
                <div className="crm-picker">
                  <label className="filter-field">
                    <span>Producto anotado (opcional)</span>
                    <input
                      onChange={(event) => setProductQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void searchProducts();
                        }
                      }}
                      placeholder="Nombre o código"
                      type="search"
                      value={productQuery}
                    />
                  </label>
                  <button
                    className="secondary-button"
                    onClick={() => void searchProducts()}
                    type="button"
                  >
                    Buscar producto
                  </button>
                  {products ? (
                    products.length === 0 ? (
                      <p className="field-help">Sin productos activos.</p>
                    ) : (
                      <ul
                        aria-label="Productos encontrados"
                        className="crm-picker-results"
                      >
                        {products.map((product) => (
                          <li key={product.id}>
                            <button
                              className="link-button"
                              onClick={() => change({ product })}
                              type="button"
                            >
                              {product.name} · {product.code}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : null}
                </div>
              )}
            </fieldset>

            {canFilterPurchases ? (
              <fieldset className="sale-lines">
                <legend>Compras vinculadas</legend>
                <div className="sale-form-grid">
                  <label className="filter-field">
                    <span>Al menos (compras)</span>
                    <input
                      inputMode="numeric"
                      onChange={(event) =>
                        change({ minPurchases: event.target.value })
                      }
                      value={draft.minPurchases}
                    />
                  </label>
                  <label className="filter-field">
                    <span>Compró en los últimos (días)</span>
                    <input
                      inputMode="numeric"
                      onChange={(event) =>
                        change({ purchasedWithinDays: event.target.value })
                      }
                      value={draft.purchasedWithinDays}
                    />
                  </label>
                  <label className="filter-field">
                    <span>Sin comprar hace más de (días)</span>
                    <input
                      inputMode="numeric"
                      onChange={(event) =>
                        change({ noPurchaseForDays: event.target.value })
                      }
                      value={draft.noPurchaseForDays}
                    />
                  </label>
                </div>
              </fieldset>
            ) : (
              <p className="field-help">
                Los filtros de compras exigen acceso a ventas.
              </p>
            )}

            {filters === null ? (
              <div className="form-feedback" data-tone="warning" role="status">
                Los días van de 1 a {crmLimits.segmentDays} y las compras, de 1
                a {crmLimits.segmentPurchases}, en números enteros.
              </div>
            ) : empty ? (
              <div className="form-feedback" data-tone="warning" role="status">
                Elige al menos un filtro.
              </div>
            ) : null}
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
              {command.submitting ? 'Guardando…' : 'Guardar segmento'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
