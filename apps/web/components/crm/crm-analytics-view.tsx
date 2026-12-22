'use client';

import type { CrmAnalytics, CrmSegmentView } from '@sgi/contracts';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';

import { ReadState, RetryButton } from '@/components/inventory/read-state';
import { managuaDay } from '@/lib/crm/managua-time';
import {
  formatCrmMoney,
  formatCrmRatio,
  interactionKindLabel,
} from '@/lib/crm/presentation';
import { crmInsightsApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

interface Range {
  from: string;
  to: string;
  segmentId: string;
}

function defaultRange(): Range {
  const now = new Date();
  return {
    from: managuaDay(new Date(now.getTime() - 29 * 86_400_000)),
    segmentId: '',
    to: managuaDay(now),
  };
}

function Kpi({
  label,
  note,
  tone,
  value,
}: Readonly<{
  label: string;
  note?: string;
  tone?: 'warning';
  value: string;
}>) {
  return (
    <div className="kpi-card">
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value" data-tone={tone}>
        {value}
      </strong>
      {note ? <span className="kpi-note">{note}</span> : null}
    </div>
  );
}

/** One magnitude, one hue; the number beside it carries the value. */
function Bar({ value, maximum }: Readonly<{ value: number; maximum: number }>) {
  const width = maximum === 0 ? 0 : Math.max(2, (value / maximum) * 100);
  return (
    <span aria-hidden="true" className="crm-bar">
      <span style={{ width: `${String(width)}%` }} />
    </span>
  );
}

function Section({
  children,
  id,
  title,
}: Readonly<{ children: ReactNode; id: string; title: string }>) {
  return (
    <section aria-labelledby={id} className="detail-section">
      <div className="section-heading">
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

const hiddenAmount = 'Exige acceso financiero';

/** The coverage in words, so a partial figure never reads as complete. */
function coverageSentence(
  coverage: NonNullable<CrmAnalytics['sales']>['coverage'],
): string {
  const { linkedSales, totalSales, unlinkedSales } = coverage;
  if (totalSales === 0) {
    return 'No hay ventas completadas en el periodo desde la activación.';
  }
  const sales = totalSales === 1 ? 'venta completada' : 'ventas completadas';
  const verb = linkedSales === 1 ? 'tiene' : 'tienen';
  const rest =
    unlinkedSales === 0
      ? ''
      : ` ${String(unlinkedSales)} sin ficha no ${unlinkedSales === 1 ? 'entra' : 'entran'} en estas cifras.`;
  return `Cobertura ${formatCrmRatio(coverage.ratio)}: ${String(linkedSales)} de ${String(totalSales)} ${sales} del periodo ${verb} ficha.${rest}`;
}

function money(value: string | null): string {
  return value === null ? '—' : formatCrmMoney(value);
}

function Report({ data }: Readonly<{ data: CrmAnalytics }>) {
  const { activity, demand, pipeline, portfolio, sales } = data;
  const maxChannel = Math.max(
    0,
    ...portfolio.byChannel.map((row) => row.records),
  );
  const maxStage = Math.max(0, ...pipeline.openByStage.map((row) => row.open));
  const maxKind = Math.max(0, ...activity.byKind.map((row) => row.count));
  const maxDemand = Math.max(
    0,
    ...demand.topProducts.map((row) => row.interests + row.waitlist),
  );
  return (
    <>
      <Section id="crm-analytics-portfolio" title="Cartera">
        <div className="kpi-grid">
          <Kpi label="Fichas activas" value={String(portfolio.activeRecords)} />
          <Kpi label="Clientes" value={String(portfolio.customers)} />
          <Kpi label="Prospectos" value={String(portfolio.prospects)} />
          <Kpi
            label="Nuevas en el periodo"
            value={String(portfolio.newRecords)}
          />
        </div>
        {portfolio.byChannel.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">
                Conversión por canal de origen
              </caption>
              <thead>
                <tr>
                  <th>Canal de origen</th>
                  <th>Fichas</th>
                  <th>Clientes</th>
                  <th>Conversión</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.byChannel.map((row) => (
                  <tr key={row.channel?.id ?? 'none'}>
                    <td data-label="Canal de origen">
                      {row.channel?.name ?? 'Sin canal'}
                    </td>
                    <td data-label="Fichas">
                      <div className="crm-bar-cell">
                        <Bar maximum={maxChannel} value={row.records} />
                        <span>{row.records}</span>
                      </div>
                    </td>
                    <td data-label="Clientes">{row.customers}</td>
                    <td data-label="Conversión">
                      {formatCrmRatio(row.conversion)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <Section id="crm-analytics-pipeline" title="Embudo">
        <div className="kpi-grid">
          <Kpi label="Oportunidades creadas" value={String(pipeline.created)} />
          <Kpi label="Ganadas" value={String(pipeline.won)} />
          <Kpi label="Perdidas" value={String(pipeline.lost)} />
          <Kpi
            label="Tasa de cierre"
            note="Ganadas sobre cerradas en el periodo"
            value={formatCrmRatio(pipeline.winRate)}
          />
          <Kpi
            label="Días hasta ganar"
            note="Promedio desde que se creó"
            value={pipeline.averageDaysToWin ?? '—'}
          />
        </div>
        {pipeline.openByStage.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">
                Oportunidades abiertas por etapa
              </caption>
              <thead>
                <tr>
                  <th>Etapa</th>
                  <th>Abiertas ahora</th>
                  <th>Monto estimado</th>
                </tr>
              </thead>
              <tbody>
                {pipeline.openByStage.map((row) => (
                  <tr key={row.stage.id}>
                    <td data-label="Etapa">{row.stage.name}</td>
                    <td data-label="Abiertas ahora">
                      <div className="crm-bar-cell">
                        <Bar maximum={maxStage} value={row.open} />
                        <span>{row.open}</span>
                      </div>
                    </td>
                    <td data-label="Monto estimado">
                      {pipeline.amountsVisible
                        ? money(row.estimatedTotal)
                        : hiddenAmount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <Section id="crm-analytics-activity" title="Actividad">
        <div className="kpi-grid">
          <Kpi label="Interacciones" value={String(activity.interactions)} />
          <Kpi
            label="Seguimientos completados"
            value={String(activity.followUpsCompleted)}
          />
          <Kpi
            label="Completados a tiempo"
            note={`${String(activity.followUpsOnTime)} de ${String(activity.followUpsCompleted)}`}
            value={formatCrmRatio(activity.onTimeRatio)}
          />
          <Kpi
            label="Seguimientos vencidos ahora"
            value={String(activity.followUpsOverdueNow)}
            {...(activity.followUpsOverdueNow > 0
              ? { tone: 'warning' as const }
              : {})}
          />
        </div>
        {activity.byKind.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">
                Interacciones por tipo
              </caption>
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Interacciones</th>
                </tr>
              </thead>
              <tbody>
                {activity.byKind.map((row) => (
                  <tr key={row.kind}>
                    <td data-label="Tipo">{interactionKindLabel(row.kind)}</td>
                    <td data-label="Interacciones">
                      <div className="crm-bar-cell">
                        <Bar maximum={maxKind} value={row.count} />
                        <span>{row.count}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <Section id="crm-analytics-sales" title="Ventas vinculadas">
        {data.salesState === 'HIDDEN' ? (
          <p className="field-help">
            Las cifras de ventas exigen acceso a ventas.
          </p>
        ) : data.salesState === 'NOT_ACTIVE' || !sales ? (
          <p className="field-help">
            El vínculo entre el CRM y las ventas todavía no está activado.
          </p>
        ) : (
          <>
            <div className="chart-coverage">
              <div
                aria-label={`Cobertura: ${formatCrmRatio(sales.coverage.ratio)} de ${String(sales.coverage.totalSales)} ventas`}
                className="chart-coverage-track"
                role="img"
              >
                <span
                  style={{
                    width: `${String(Number(sales.coverage.ratio ?? 0) * 100)}%`,
                  }}
                />
              </div>
              <p>{coverageSentence(sales.coverage)}</p>
            </div>
            <div className="kpi-grid">
              <Kpi
                label="Ventas vinculadas"
                value={String(sales.linkedSales)}
              />
              <Kpi
                label="Clientes que compraron"
                value={String(sales.purchasingCustomers)}
              />
              <Kpi
                label="Clientes nuevos"
                note="Primera compra en el periodo"
                value={String(sales.newCustomers)}
              />
              <Kpi
                label="Clientes que repiten"
                note="Dos o más compras en el periodo"
                value={String(sales.repeatCustomers)}
              />
              <Kpi
                label="Ingresos vinculados"
                value={sales.amountsVisible ? money(sales.linkedRevenue) : '—'}
                {...(sales.amountsVisible ? {} : { note: hiddenAmount })}
              />
              <Kpi
                label="Ingreso medio por cliente"
                value={
                  sales.amountsVisible
                    ? money(sales.averageRevenuePerCustomer)
                    : '—'
                }
                {...(sales.amountsVisible ? {} : { note: hiddenAmount })}
              />
            </div>
            {sales.byChannel.length > 0 ? (
              <div className="data-table-wrap">
                <table className="data-table">
                  <caption className="visually-hidden">
                    Compras por canal de origen
                  </caption>
                  <thead>
                    <tr>
                      <th>Canal de origen</th>
                      <th>Clientes que compraron</th>
                      <th>Ingresos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.byChannel.map((row) => (
                      <tr key={row.channel?.id ?? 'none'}>
                        <td data-label="Canal de origen">
                          {row.channel?.name ?? 'Sin canal'}
                        </td>
                        <td data-label="Clientes que compraron">
                          {row.customers}
                        </td>
                        <td data-label="Ingresos">
                          {sales.amountsVisible
                            ? money(row.revenue)
                            : hiddenAmount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        )}
      </Section>

      <Section id="crm-analytics-demand" title="Demanda">
        <div className="kpi-grid">
          <Kpi
            label="Intereses abiertos"
            value={String(demand.openInterests)}
          />
          <Kpi label="En lista de espera" value={String(demand.openWaitlist)} />
        </div>
        {demand.topProducts.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">
                Productos con más demanda abierta
              </caption>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Demanda abierta</th>
                  <th>Intereses</th>
                  <th>Lista de espera</th>
                </tr>
              </thead>
              <tbody>
                {demand.topProducts.map((row) => (
                  <tr key={row.product.id}>
                    <td data-label="Producto">
                      <div>
                        <strong>{row.product.name}</strong>
                        <span className="detail-label">{row.product.code}</span>
                      </div>
                    </td>
                    <td data-label="Demanda abierta">
                      <div className="crm-bar-cell">
                        <Bar
                          maximum={maxDemand}
                          value={row.interests + row.waitlist}
                        />
                        <span>{row.interests + row.waitlist}</span>
                      </div>
                    </td>
                    <td data-label="Intereses">{row.interests}</td>
                    <td data-label="Lista de espera">{row.waitlist}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>
    </>
  );
}

/**
 * ADR-027 CRM-4: commercial analytics by Managua business day. `crm.read`
 * opens it; sale figures need `sales.read` and amounts `finances.read`, and a
 * hidden figure says so instead of showing zero.
 */
export function CrmAnalyticsView() {
  const { refreshSession } = useAuth();
  const [draft, setDraft] = useState<Range>(defaultRange);
  const [applied, setApplied] = useState<Range>(draft);
  const [segments, setSegments] = useState<readonly CrmSegmentView[]>([]);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<CrmAnalytics | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    crmInsightsApi
      .segments({}, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setSegments(loaded);
      })
      // Analytics still works for the whole portfolio without segments.
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmInsightsApi
        .analytics(
          {
            from: applied.from,
            to: applied.to,
            ...(applied.segmentId ? { segmentId: applied.segmentId } : {}),
          },
          controller.signal,
        )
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
  }, [applied, refreshSession, reload]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setApplied(draft);
  }

  const errorPresentation = error ? presentReadError(error) : null;

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Analítica comercial</h1>
          <p>
            Cartera, embudo, actividad, compras vinculadas y demanda por día de
            Managua. Las cifras de ventas solo cubren las ventas con ficha.
          </p>
        </div>
      </header>

      <form
        aria-label="Periodo y segmento"
        className="filter-bar crm-filters"
        onSubmit={submit}
      >
        <label className="filter-field">
          <span>Desde</span>
          <input
            onChange={(event) =>
              setDraft((current) => ({ ...current, from: event.target.value }))
            }
            required
            type="date"
            value={draft.from}
          />
        </label>
        <label className="filter-field">
          <span>Hasta</span>
          <input
            onChange={(event) =>
              setDraft((current) => ({ ...current, to: event.target.value }))
            }
            required
            type="date"
            value={draft.to}
          />
        </label>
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
            <option value="">Toda la cartera</option>
            {segments.map((segment) => (
              <option key={segment.id} value={segment.id}>
                {segment.name}
              </option>
            ))}
          </select>
        </label>
        <button className="primary-button" type="submit">
          Aplicar
        </button>
      </form>

      {data?.segment ? (
        <p className="field-help">
          Cifras del segmento «{data.segment.name}». La cobertura de ventas es
          siempre la de todas las ventas.
        </p>
      ) : null}

      {loading && !data ? (
        <ReadState title="Cargando analítica">
          <p>Calculando las cifras del periodo…</p>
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
      ) : data ? (
        <Report data={data} />
      ) : null}
    </main>
  );
}
