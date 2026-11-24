'use client';

import type { SalesAnalytics } from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import {
  ChartEmpty,
  CoverageMeter,
  PeriodChart,
  ProfitabilityStage,
  ShareDonut,
  Sparkline,
} from '@/components/analytics/charts';
import {
  buildPeriodSeries,
  detectMatchingPreset,
  filterAndSortProducts,
  filterAndSortSellers,
  isoDaysAgo,
  periodAverageTicket,
  resolveActiveMetricTab,
  resolvePresetDates,
  sumPeriodUnits,
  type AnalyticsBreakdownTab,
  type AnalyticsMetricTab,
  type AnalyticsRangePreset,
  type ProductMetricField,
  type SellerSortField,
} from '@/lib/analytics/presentation';
import { analyticsApi } from '@/lib/http/analytics-api';
import { useAuth } from '@/providers/auth-provider';

type LoadState =
  | { kind: 'error'; message: string }
  | { kind: 'loading' }
  | { kind: 'ready'; data: SalesAnalytics };

function formatMoney(value: string | null): string {
  if (value === null) return '—';
  return new Intl.NumberFormat('es-NI', {
    currency: 'NIO',
    style: 'currency',
  }).format(Number(value));
}

function formatNumberMoney(value: number): string {
  return new Intl.NumberFormat('es-NI', {
    currency: 'NIO',
    style: 'currency',
  }).format(value);
}

/** A `0`–`1` ratio the API already rounded, rendered for reading. */
function percent(ratio: string): string {
  return `${(Number(ratio) * 100).toFixed(1)} %`;
}

/** Axis labels need to be short: C$ 48k reads where C$ 48,320.00 does not. */
function compactMoney(value: number): string {
  return new Intl.NumberFormat('es-NI', {
    currency: 'NIO',
    style: 'currency',
    notation: value >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
  }).format(value);
}

function formatPercent(ratio: string | null): string {
  if (ratio === null) return '—';
  return `${(Number(ratio) * 100).toFixed(1)} %`;
}

export default function AnalyticsPage() {
  const { state } = useAuth();
  const [from, setFrom] = useState(() => isoDaysAgo(30));
  const [to, setTo] = useState(() => isoDaysAgo(0));
  const [granularity, setGranularity] = useState<'day' | 'month' | 'week'>(
    'day',
  );
  const [customDatesOpen, setCustomDatesOpen] = useState(false);
  const [metricTab, setMetricTab] = useState<AnalyticsMetricTab>('revenue');
  const [breakdownTab, setBreakdownTab] =
    useState<AnalyticsBreakdownTab>('sellers');
  const [sellerSort, setSellerSort] = useState<SellerSortField>('revenue');
  const [productMetric, setProductMetric] =
    useState<ProductMetricField>('units');
  const [searchQuery, setSearchQuery] = useState('');

  const [result, setResult] = useState<LoadState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const [applied, setApplied] = useState({ from, granularity, to });

  useEffect(() => {
    const controller = new AbortController();
    const scheduledLoad = window.setTimeout(() => {
      analyticsApi
        .sales(applied, controller.signal)
        .then((data) => setResult({ data, kind: 'ready' }))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const message =
            error instanceof Error && error.message.includes('TOO_WIDE')
              ? 'El rango no puede superar un año.'
              : 'No fue posible cargar la analítica de ventas.';
          setResult({ kind: 'error', message });
        });
    }, 0);
    return () => {
      window.clearTimeout(scheduledLoad);
      controller.abort();
    };
  }, [applied, reload]);

  if (state.kind !== 'authenticated') return null;

  const permissions = state.session.permissions;
  const canReadInventory = permissions.includes('inventory.read');
  const canManageValuations = permissions.includes(
    'inventory.valuation.manage',
  );

  const data = result.kind === 'ready' ? result.data : null;
  // Money is null for an actor without `finances.read`, so the tabs and charts
  // switch cleanly to operational series instead of showing empty cells.
  const showsMoney =
    data?.totalRevenue !== null && data?.totalRevenue !== undefined;

  const activePreset: AnalyticsRangePreset = customDatesOpen
    ? 'custom'
    : detectMatchingPreset(applied.from, applied.to);

  const activeMetricTab = resolveActiveMetricTab(metricTab, showsMoney);

  function selectPreset(preset: Exclude<AnalyticsRangePreset, 'custom'>) {
    const next = resolvePresetDates(preset);
    setCustomDatesOpen(false);
    setFrom(next.from);
    setTo(next.to);
    setResult({ kind: 'loading' });
    setApplied({ from: next.from, granularity, to: next.to });
    setReload((current) => current + 1);
  }

  function selectGranularity(nextGranularity: 'day' | 'month' | 'week') {
    setGranularity(nextGranularity);
    setResult({ kind: 'loading' });
    setApplied((current) => ({ ...current, granularity: nextGranularity }));
    setReload((current) => current + 1);
  }

  const totalUnits = data ? sumPeriodUnits(data.periods) : 0;
  const series = data
    ? buildPeriodSeries(data.periods, activeMetricTab, showsMoney)
    : null;

  const sellers = data
    ? filterAndSortSellers(data.bySeller, searchQuery, sellerSort, showsMoney)
    : [];
  const maxSellerValue = Math.max(
    ...sellers.map((seller) =>
      showsMoney && sellerSort !== 'saleCount'
        ? sellerSort === 'averageTicket'
          ? Number(seller.averageTicket ?? 0)
          : Number(seller.revenue ?? 0)
        : seller.saleCount,
    ),
    1,
  );

  const products = data
    ? filterAndSortProducts(
        data.topProducts,
        searchQuery,
        productMetric,
        showsMoney,
      )
    : [];
  const useProductRevenue = showsMoney && productMetric === 'revenue';
  const maxProductValue = Math.max(
    ...products.map((product) =>
      useProductRevenue
        ? Number(product.revenue ?? 0)
        : Number(product.unitsSold),
    ),
    1,
  );

  const metricTabs: readonly {
    id: AnalyticsMetricTab;
    label: string;
    note: string;
    sparkColor?: string;
    sparkValues?: readonly number[];
    tone?: 'complete' | 'warning';
    value: string;
  }[] = data
    ? showsMoney
      ? [
          {
            id: 'revenue',
            label: 'Ingresos',
            note: `${String(data.saleCount)} ventas · ${String(totalUnits)} u`,
            sparkColor: 'var(--chart-1)',
            sparkValues: data.periods.map((point) =>
              Number(point.revenue ?? 0),
            ),
            value: formatMoney(data.totalRevenue),
          },
          {
            id: 'grossProfit',
            label: 'Utilidad bruta',
            note:
              data.grossProfit === null
                ? 'Ningún costo confiable en el periodo'
                : `Costo ${formatMoney(data.cost)}`,
            value: formatMoney(data.grossProfit),
          },
          {
            id: 'saleCount',
            label: 'Ventas completadas',
            note: `${String(totalUnits)} unidades vendidas`,
            sparkColor: 'var(--chart-2)',
            sparkValues: data.periods.map((point) => point.saleCount),
            value: String(data.saleCount),
          },
          {
            id: 'averageTicket',
            label: 'Ticket promedio',
            note: `${String(data.saleCount)} venta(s) en el periodo`,
            sparkColor: 'var(--chart-4)',
            sparkValues: data.periods.map(periodAverageTicket),
            value: formatMoney(data.averageTicket),
          },
          {
            id: 'margin',
            label: 'Margen',
            note:
              data.marginCoverage.totalLines === 0
                ? 'Sin líneas en el periodo'
                : `Cubre ${String(data.marginCoverage.coveredLines)} de ${String(data.marginCoverage.totalLines)} líneas`,
            tone:
              data.marginCoverage.excludedLines === 0 ? 'complete' : 'warning',
            value: formatPercent(data.marginRatio),
          },
        ]
      : [
          {
            id: 'saleCount',
            label: 'Ventas completadas',
            note: 'Órdenes cerradas en el rango',
            sparkColor: 'var(--chart-1)',
            sparkValues: data.periods.map((point) => point.saleCount),
            value: String(data.saleCount),
          },
          {
            id: 'units',
            label: 'Unidades vendidas',
            note: `${String(data.periods.length)} periodo(s) evaluados`,
            sparkColor: 'var(--chart-2)',
            sparkValues: data.periods.map((point) => Number(point.unitsSold)),
            value: `${String(totalUnits)} u`,
          },
        ]
    : [];

  const isProfitStage =
    showsMoney &&
    (activeMetricTab === 'grossProfit' || activeMetricTab === 'margin');

  return (
    <main className="content-page analytics-workspace" id="main-content">
      <section className="analytics-header">
        <div className="analytics-title-block">
          <p className="eyebrow">Analytics</p>
          <h1>Ventas y margen</h1>
          <p className="analytics-subtitle">
            {applied.from} → {applied.to}
            {!showsMoney && data
              ? ' · Vista operativa de unidades y órdenes'
              : ''}
          </p>
        </div>

        <div className="analytics-toolbar">
          <div
            aria-label="Rango rápido"
            className="analytics-segmented"
            role="group"
          >
            {(
              [
                ['7d', '7 días'],
                ['30d', '30 días'],
                ['90d', '90 días'],
              ] as const
            ).map(([preset, label]) => (
              <button
                aria-pressed={activePreset === preset}
                className="analytics-segment-btn"
                data-active={activePreset === preset ? 'true' : undefined}
                key={preset}
                onClick={() => selectPreset(preset)}
                type="button"
              >
                {label}
              </button>
            ))}
            <button
              aria-expanded={customDatesOpen}
              aria-pressed={activePreset === 'custom'}
              className="analytics-segment-btn"
              data-active={activePreset === 'custom' ? 'true' : undefined}
              onClick={() => setCustomDatesOpen((open) => !open)}
              type="button"
            >
              Fechas
            </button>
          </div>

          <div
            aria-label="Agrupar por"
            className="analytics-segmented"
            role="group"
          >
            {(
              [
                ['day', 'Día'],
                ['week', 'Semana'],
                ['month', 'Mes'],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={granularity === value}
                className="analytics-segment-btn"
                data-accent="true"
                data-active={granularity === value ? 'true' : undefined}
                key={value}
                onClick={() => selectGranularity(value)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {customDatesOpen ? (
        <form
          className="filter-bar analytics-custom-range"
          onSubmit={(event) => {
            event.preventDefault();
            setResult({ kind: 'loading' });
            setApplied({ from, granularity, to });
            setReload((current) => current + 1);
          }}
        >
          <label className="filter-field">
            <span>Desde</span>
            <input
              onChange={(event) => setFrom(event.target.value)}
              type="date"
              value={from}
            />
          </label>
          <label className="filter-field">
            <span>Hasta</span>
            <input
              onChange={(event) => setTo(event.target.value)}
              type="date"
              value={to}
            />
          </label>
          <button className="primary-button" type="submit">
            Actualizar
          </button>
        </form>
      ) : null}

      {result.kind === 'loading' ? (
        <p className="read-state">Calculando…</p>
      ) : null}

      {result.kind === 'error' ? (
        <p className="read-state" data-tone="error">
          {result.message}
        </p>
      ) : null}

      {data && series ? (
        <>
          <section
            aria-label="Evolución de métricas principales"
            className="analytics-stage-card"
          >
            <div
              aria-label="Métricas del periodo"
              className="analytics-metric-tabs"
              data-compact={!showsMoney ? 'true' : undefined}
              role="tablist"
            >
              {metricTabs.map((tab) => {
                const selected = activeMetricTab === tab.id;
                return (
                  <button
                    aria-selected={selected}
                    className="analytics-metric-tab"
                    data-selected={selected ? 'true' : undefined}
                    id={`metric-tab-${tab.id}`}
                    key={tab.id}
                    onClick={() => setMetricTab(tab.id)}
                    role="tab"
                    type="button"
                  >
                    <span className="kpi-label">{tab.label}</span>
                    <span className="analytics-metric-value-row">
                      <span className="analytics-metric-value">
                        {tab.value}
                      </span>
                      {tab.sparkValues ? (
                        <Sparkline
                          color={tab.sparkColor}
                          values={tab.sparkValues}
                        />
                      ) : null}
                    </span>
                    {tab.tone ? (
                      <span
                        className="coverage-note"
                        data-complete={
                          tab.tone === 'complete' ? 'true' : undefined
                        }
                      >
                        {tab.note}
                      </span>
                    ) : (
                      <span className="kpi-note">{tab.note}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div
              aria-labelledby={`metric-tab-${activeMetricTab}`}
              className="analytics-stage-body"
              role="tabpanel"
            >
              {isProfitStage ? (
                <ProfitabilityStage
                  canManageValuations={canManageValuations}
                  cost={data.cost}
                  coveredLines={data.marginCoverage.coveredLines}
                  excludedLines={data.marginCoverage.excludedLines}
                  formatMoney={formatMoney}
                  formatPercent={formatPercent}
                  grossProfit={data.grossProfit}
                  marginRatio={data.marginRatio}
                  totalLines={data.marginCoverage.totalLines}
                  totalRevenue={data.totalRevenue}
                />
              ) : data.periods.length === 0 ? (
                <ChartEmpty message="Sin ventas completadas en el rango." />
              ) : (
                <>
                  <PeriodChart
                    bars={series.bars}
                    barLabel={series.barLabel}
                    formatBar={
                      series.barKind === 'money'
                        ? compactMoney
                        : series.barKind === 'units'
                          ? (value) => `${String(value)} u`
                          : (value) => String(value)
                    }
                    formatBarDetail={
                      series.barKind === 'money'
                        ? formatNumberMoney
                        : series.barKind === 'units'
                          ? (value) => `${String(value)} u`
                          : (value) => `${String(value)} ventas`
                    }
                    formatLine={
                      series.line ? (value) => `${String(value)} u` : undefined
                    }
                    labels={series.labels}
                    line={series.line}
                    lineLabel={series.lineLabel}
                    periods={series.periods}
                    summary={`${series.barLabel} por periodo. ${String(data.periods.length)} periodos.`}
                  />
                  {data.marginCoverage.totalLines > 0 && showsMoney ? (
                    <CoverageMeter
                      covered={data.marginCoverage.coveredLines}
                      excluded={data.marginCoverage.excludedLines}
                      label="Cobertura del margen"
                    />
                  ) : null}
                </>
              )}
            </div>
          </section>

          <section
            aria-label="Desglose comercial del periodo"
            className="analytics-breakdown-card"
          >
            <div className="analytics-breakdown-header">
              <div
                aria-label="Categorías de desglose"
                className="analytics-segmented"
                role="tablist"
              >
                <button
                  aria-selected={breakdownTab === 'sellers'}
                  className="analytics-segment-btn"
                  data-active={breakdownTab === 'sellers' ? 'true' : undefined}
                  id="breakdown-tab-sellers"
                  onClick={() => setBreakdownTab('sellers')}
                  role="tab"
                  type="button"
                >
                  Vendedores ({data.bySeller.length})
                </button>
                <button
                  aria-selected={breakdownTab === 'products'}
                  className="analytics-segment-btn"
                  data-active={breakdownTab === 'products' ? 'true' : undefined}
                  id="breakdown-tab-products"
                  onClick={() => setBreakdownTab('products')}
                  role="tab"
                  type="button"
                >
                  Productos más vendidos ({data.topProducts.length})
                </button>
                <button
                  aria-selected={breakdownTab === 'channels'}
                  className="analytics-segment-btn"
                  data-active={breakdownTab === 'channels' ? 'true' : undefined}
                  id="breakdown-tab-channels"
                  onClick={() => setBreakdownTab('channels')}
                  role="tab"
                  type="button"
                >
                  Canales de venta ({data.byChannel.length})
                </button>
              </div>

              {breakdownTab !== 'channels' ? (
                <div className="analytics-breakdown-controls">
                  <input
                    aria-label={
                      breakdownTab === 'sellers'
                        ? 'Filtrar vendedor'
                        : 'Filtrar producto o SKU'
                    }
                    className="analytics-search-input"
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder={
                      breakdownTab === 'sellers'
                        ? 'Filtrar vendedor…'
                        : 'Filtrar SKU o nombre…'
                    }
                    type="search"
                    value={searchQuery}
                  />

                  {breakdownTab === 'sellers' && showsMoney ? (
                    <div
                      aria-label="Ordenar vendedores"
                      className="analytics-segmented"
                      role="group"
                    >
                      {(
                        [
                          ['revenue', 'Facturado'],
                          ['saleCount', 'Ventas'],
                          ['averageTicket', 'Ticket'],
                        ] as const
                      ).map(([field, label]) => (
                        <button
                          aria-pressed={sellerSort === field}
                          className="analytics-segment-btn"
                          data-active={
                            sellerSort === field ? 'true' : undefined
                          }
                          key={field}
                          onClick={() => setSellerSort(field)}
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {breakdownTab === 'products' && showsMoney ? (
                    <div
                      aria-label="Métrica de productos"
                      className="analytics-segmented"
                      role="group"
                    >
                      {(
                        [
                          ['units', 'Unidades'],
                          ['revenue', 'Facturado'],
                        ] as const
                      ).map(([field, label]) => (
                        <button
                          aria-pressed={productMetric === field}
                          className="analytics-segment-btn"
                          data-active={
                            productMetric === field ? 'true' : undefined
                          }
                          key={field}
                          onClick={() => setProductMetric(field)}
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div
              aria-labelledby={`breakdown-tab-${breakdownTab}`}
              className="analytics-breakdown-body"
              role="tabpanel"
            >
              {breakdownTab === 'sellers' ? (
                data.bySeller.length === 0 ? (
                  <ChartEmpty message="Sin ventas completadas en el rango." />
                ) : sellers.length === 0 ? (
                  <ChartEmpty message="Ningún vendedor coincide con el filtro." />
                ) : (
                  <div className="analytics-entity-grid">
                    {sellers.map((seller, index) => {
                      const rawMetric =
                        showsMoney && sellerSort !== 'saleCount'
                          ? sellerSort === 'averageTicket'
                            ? Number(seller.averageTicket ?? 0)
                            : Number(seller.revenue ?? 0)
                          : seller.saleCount;
                      const barWidth = Math.max(
                        4,
                        (rawMetric / maxSellerValue) * 100,
                      );
                      return (
                        <article
                          className="analytics-entity-card"
                          key={seller.sellerUserId ?? `seller-${String(index)}`}
                        >
                          <div className="analytics-entity-row">
                            <strong className="analytics-entity-title">
                              {seller.sellerName}
                            </strong>
                            <strong className="analytics-entity-figure">
                              {showsMoney
                                ? formatMoney(seller.revenue)
                                : `${String(seller.saleCount)} ventas`}
                            </strong>
                          </div>
                          <div className="analytics-entity-meta">
                            <span>{seller.saleCount} ventas cerradas</span>
                            {showsMoney ? (
                              <span>
                                Ticket {formatMoney(seller.averageTicket)}
                              </span>
                            ) : null}
                          </div>
                          <div
                            aria-hidden="true"
                            className="analytics-inline-bar"
                          >
                            <span
                              style={{
                                background: `var(--chart-${String((index % 5) + 1)})`,
                                width: `${barWidth.toFixed(1)}%`,
                              }}
                            />
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              ) : null}

              {breakdownTab === 'products' ? (
                data.topProducts.length === 0 ? (
                  <ChartEmpty message="Sin productos vendidos en el rango." />
                ) : products.length === 0 ? (
                  <ChartEmpty message="Ningún producto coincide con el filtro." />
                ) : (
                  <div className="analytics-entity-grid">
                    {products.map((product) => {
                      const rawValue = useProductRevenue
                        ? Number(product.revenue ?? 0)
                        : Number(product.unitsSold);
                      const barWidth = Math.max(
                        4,
                        (rawValue / maxProductValue) * 100,
                      );
                      return (
                        <article
                          className="analytics-entity-card"
                          key={product.productId}
                        >
                          <div className="analytics-entity-row">
                            <div className="analytics-product-heading">
                              <span className="analytics-sku-pill">
                                {product.productCode}
                              </span>
                              {canReadInventory ? (
                                <Link
                                  className="analytics-product-link"
                                  href={
                                    `/products/${product.productId}` as Route
                                  }
                                >
                                  {product.productName}
                                </Link>
                              ) : (
                                <strong className="analytics-entity-title">
                                  {product.productName}
                                </strong>
                              )}
                            </div>
                            <strong className="analytics-entity-figure">
                              {useProductRevenue
                                ? formatMoney(product.revenue)
                                : `${product.unitsSold} u`}
                            </strong>
                          </div>
                          <div className="analytics-entity-meta">
                            <span>
                              {product.unitsSold} u (
                              {percent(product.unitsShare)})
                            </span>
                            {showsMoney && !useProductRevenue ? (
                              <span>{formatMoney(product.revenue)}</span>
                            ) : null}
                          </div>
                          <div
                            aria-hidden="true"
                            className="analytics-inline-bar"
                          >
                            <span
                              style={{
                                background: 'var(--accent)',
                                width: `${barWidth.toFixed(1)}%`,
                              }}
                            />
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              ) : null}

              {breakdownTab === 'channels' ? (
                data.byChannel.length === 0 ? (
                  <ChartEmpty message="Sin ventas completadas en el rango." />
                ) : (
                  <ShareDonut
                    formatSecondary={showsMoney ? formatMoney : undefined}
                    items={data.byChannel.map((point) => ({
                      label: point.channel,
                      revenue: point.revenue,
                      share: Number(point.share),
                      value: point.saleCount,
                    }))}
                    summary="Reparto de las ventas por canal de origen."
                  />
                )
              ) : null}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
