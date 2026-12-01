'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';

/**
 * Inline SVG charts. Drawn directly against theme tokens so they scale cleanly,
 * stay readable in light and dark themes, and expose interactive pointer/focus
 * readouts alongside written accessible summaries.
 */

type Formatter = (value: number) => string;

/** Nice round steps so an axis reads 0, 25, 50 rather than 0, 23.7, 47.4. */
function axisTicks(maximum: number, count = 4): readonly number[] {
  if (!Number.isFinite(maximum) || maximum <= 0) return [0];
  const raw = maximum / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((factor) => factor * magnitude)
      .find((candidate) => candidate >= raw) ?? magnitude * 10;
  const ticks: number[] = [];
  for (let value = 0; value <= maximum + step / 2; value += step)
    ticks.push(value);
  return ticks;
}

export function ChartEmpty({ message }: Readonly<{ message: string }>) {
  return <p className="chart-empty">{message}</p>;
}

/** Compact trend line inside KPI metric tabs. Decorative; tab text holds the value. */
export function Sparkline({
  color = 'var(--chart-1)',
  values,
}: Readonly<{
  color?: string | undefined;
  values: readonly number[];
}>) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 64;
  const height = 22;
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * width;
      const y = height - 3 - ((value - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      aria-hidden="true"
      className="analytics-sparkline"
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      width={width}
    >
      <polyline
        fill="none"
        points={points}
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

/**
 * Vertical bars for a period series, with an optional second series drawn as a
 * line on its own right-hand axis and an interactive hover/focus readout strip.
 */
export function PeriodChart({
  bars,
  barLabel,
  formatBar,
  formatBarDetail,
  formatLine,
  labels,
  line,
  lineLabel,
  periods,
  summary,
}: Readonly<{
  bars: readonly number[];
  barLabel: string;
  formatBar: Formatter;
  formatBarDetail?: Formatter | undefined;
  formatLine?: Formatter | undefined;
  labels: readonly string[];
  line?: readonly number[] | undefined;
  lineLabel?: string | undefined;
  periods?: readonly string[] | undefined;
  summary: string;
}>) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const width = 720,
    height = 236,
    left = 62,
    right = line ? 54 : 16,
    top = 14,
    bottom = 30;
  const plotWidth = width - left - right,
    plotHeight = height - top - bottom;
  const barMax = Math.max(...bars, 0);
  const ticks = axisTicks(barMax);
  const scaleMax = ticks[ticks.length - 1] || 1;
  const slot = plotWidth / Math.max(bars.length, 1);
  const barWidth = Math.max(4, Math.min(40, slot * 0.58));
  const lineMax = line ? Math.max(...line, 0) || 1 : 1;
  const x = (index: number) => left + slot * index + slot / 2;
  const y = (value: number) =>
    top + plotHeight - (value / scaleMax) * plotHeight;
  const labelStep = Math.ceil(bars.length / 12);

  const resolvedIndex =
    activeIndex !== null && activeIndex < bars.length
      ? activeIndex
      : bars.length - 1;
  const activeValue = bars[resolvedIndex] ?? 0;
  const activeLineValue = line?.[resolvedIndex];
  const activePeriodLabel =
    periods?.[resolvedIndex] ?? labels[resolvedIndex] ?? '';
  const detailFormatter = formatBarDetail ?? formatBar;

  return (
    <div className="analytics-chart-stage">
      {bars.length > 0 ? (
        <div className="analytics-chart-readout" aria-live="polite">
          <div className="analytics-chart-readout-period">
            <span className="analytics-period-pill">{activePeriodLabel}</span>
            <span className="analytics-chart-hint">
              Pasa el cursor por cada barra para inspeccionar el periodo
            </span>
          </div>
          <div className="analytics-chart-readout-metrics">
            <span>
              {barLabel}: <strong>{detailFormatter(activeValue)}</strong>
            </span>
            {activeLineValue !== undefined && lineLabel ? (
              <span>
                {lineLabel}:{' '}
                <strong>{(formatLine ?? String)(activeLineValue)}</strong>
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      <svg
        className="chart-figure"
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        onMouseLeave={() => setActiveIndex(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              className="chart-gridline"
              x1={left}
              x2={left + plotWidth}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text
              className="chart-axis-text"
              x={left - 8}
              y={y(tick) + 4}
              textAnchor="end"
            >
              {formatBar(tick)}
            </text>
          </g>
        ))}
        {bars.map((value, index) => {
          const isSelected = resolvedIndex === index;
          return (
            <g
              className="chart-bar-group"
              key={index}
              onFocus={() => setActiveIndex(index)}
              onMouseEnter={() => setActiveIndex(index)}
              tabIndex={0}
              aria-label={`${periods?.[index] ?? labels[index] ?? ''}: ${barLabel} ${detailFormatter(value)}`}
            >
              <rect
                fill="transparent"
                height={plotHeight}
                width={slot}
                x={left + slot * index}
                y={top}
              />
              <rect
                className="chart-bar"
                data-active={isSelected ? 'true' : undefined}
                x={x(index) - barWidth / 2}
                y={y(value)}
                width={barWidth}
                height={Math.max(2, top + plotHeight - y(value))}
                rx="4"
              >
                <title>{`${periods?.[index] ?? labels[index] ?? ''} · ${barLabel}: ${detailFormatter(value)}`}</title>
              </rect>
            </g>
          );
        })}
        {line && line.length > 1 ? (
          <polyline
            className="chart-line"
            points={line
              .map(
                (value, index) =>
                  `${String(x(index))},${String(top + plotHeight - (value / lineMax) * plotHeight)}`,
              )
              .join(' ')}
          />
        ) : null}
        {line?.map((value, index) => (
          <circle
            className="chart-dot"
            key={index}
            cx={x(index)}
            cy={top + plotHeight - (value / lineMax) * plotHeight}
            r={resolvedIndex === index ? '4.2' : '3'}
          >
            <title>{`${periods?.[index] ?? labels[index] ?? ''} · ${lineLabel ?? ''}: ${(formatLine ?? String)(value)}`}</title>
          </circle>
        ))}
        {line ? (
          <text
            className="chart-axis-text"
            x={left + plotWidth + 8}
            y={top + 4}
            textAnchor="start"
          >
            {(formatLine ?? String)(lineMax)}
          </text>
        ) : null}
        <line
          className="chart-axis-line"
          x1={left}
          x2={left + plotWidth}
          y1={top + plotHeight}
          y2={top + plotHeight}
        />
        {labels.map((label, index) =>
          index % labelStep === 0 ? (
            <text
              className="chart-axis-text"
              data-active={resolvedIndex === index ? 'true' : undefined}
              key={label + String(index)}
              x={x(index)}
              y={height - 10}
              textAnchor="middle"
            >
              {label}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

/** A ranked comparison: retained for compact horizontal bar summaries. */
export function RankedBars({
  format,
  items,
  summary,
}: Readonly<{
  format: Formatter;
  items: readonly { label: string; note?: string | undefined; value: number }[];
  summary: string;
}>) {
  const rowHeight = 34,
    width = 720,
    labelWidth = 200,
    right = 96;
  const height = Math.max(items.length * rowHeight + 8, rowHeight);
  const maximum = Math.max(...items.map((item) => item.value), 0) || 1;
  const track = width - labelWidth - right;
  return (
    <svg
      className="chart-figure"
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
    >
      {items.map((item, index) => {
        const y = index * rowHeight + 8;
        const length = Math.max(2, (item.value / maximum) * track);
        return (
          <g key={item.label + String(index)}>
            <text className="chart-row-label" x="0" y={y + 15}>
              {item.label.length > 26
                ? `${item.label.slice(0, 25)}…`
                : item.label}
            </text>
            <rect
              className="chart-bar"
              x={labelWidth}
              y={y + 4}
              width={length}
              height={16}
              rx="3"
              style={{ fill: `var(--chart-${String((index % 5) + 1)})` }}
            >
              <title>{`${item.label}: ${format(item.value)}${item.note ? ` · ${item.note}` : ''}`}</title>
            </rect>
            <text
              className="chart-row-value"
              x={labelWidth + length + 8}
              y={y + 17}
            >
              {format(item.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Composition of a whole: which channels the orders arrived through. */
export function ShareDonut({
  formatSecondary,
  items,
  summary,
}: Readonly<{
  formatSecondary?: ((value: string | null) => string) | undefined;
  items: readonly {
    label: string;
    revenue?: string | null | undefined;
    share: number;
    value: number;
  }[];
  summary: string;
}>) {
  const size = 168,
    radius = 62,
    thickness = 22,
    centre = size / 2;
  const circumference = 2 * Math.PI * radius;
  const totalCount = items.reduce((sum, item) => sum + item.value, 0);
  const segments = items.reduce<
    readonly { item: (typeof items)[number]; length: number; offset: number }[]
  >((placed, item) => {
    const previous = placed.at(-1);
    return [
      ...placed,
      {
        item,
        length: item.share * circumference,
        offset: previous ? previous.offset + previous.length : 0,
      },
    ];
  }, []);

  return (
    <div className="analytics-channels-layout">
      <svg
        className="analytics-donut-svg"
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${String(size)} ${String(size)}`}
      >
        <g transform={`rotate(-90 ${String(centre)} ${String(centre)})`}>
          {segments.map(({ item, length, offset }, index) => (
            <circle
              key={item.label}
              cx={centre}
              cy={centre}
              r={radius}
              fill="none"
              strokeWidth={thickness}
              stroke={`var(--chart-${String((index % 5) + 1)})`}
              strokeDasharray={`${String(length)} ${String(circumference - length)}`}
              strokeDashoffset={-offset}
            >
              <title>{`${item.label}: ${(item.share * 100).toFixed(1)} % · ${String(item.value)} ventas`}</title>
            </circle>
          ))}
        </g>
        <text
          className="analytics-donut-total"
          textAnchor="middle"
          x={centre}
          y={centre - 2}
        >
          {totalCount}
        </text>
        <text
          className="analytics-donut-caption"
          textAnchor="middle"
          x={centre}
          y={centre + 14}
        >
          VENTAS
        </text>
      </svg>

      <div className="analytics-entity-grid">
        {items.map((item, index) => (
          <article className="analytics-entity-card" key={item.label}>
            <div className="analytics-entity-row">
              <span className="analytics-channel-name">
                <span
                  aria-hidden="true"
                  className="chart-swatch"
                  style={{
                    background: `var(--chart-${String((index % 5) + 1)})`,
                  }}
                />
                <strong>{item.label}</strong>
              </span>
              <strong className="analytics-entity-figure">
                {(item.share * 100).toFixed(1)} %
              </strong>
            </div>
            <div className="analytics-entity-meta">
              <span>{item.value} órdenes completadas</span>
              {formatSecondary &&
              item.revenue !== null &&
              item.revenue !== undefined ? (
                <span>{formatSecondary(item.revenue)}</span>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/**
 * How much of a period a figure actually explains. Margin and inventory value
 * are only honest alongside their coverage, so it gets its own mark.
 */
export function CoverageMeter({
  covered,
  excluded,
  label,
}: Readonly<{ covered: number; excluded: number; label: string }>) {
  const total = covered + excluded;
  const ratio = total === 0 ? 0 : covered / total;
  return (
    <div className="chart-coverage">
      <div
        className="chart-coverage-track"
        role="img"
        aria-label={`${label}: ${(ratio * 100).toFixed(1)} % de ${String(total)} líneas`}
      >
        <span style={{ width: `${String(ratio * 100)}%` }} />
      </div>
      <p>
        <strong>{(ratio * 100).toFixed(1)} %</strong> de {total} líneas.{' '}
        {excluded > 0
          ? `${String(excluded)} sin costo confiable quedan fuera del cálculo.`
          : 'Todas las líneas tienen costo confiable.'}
      </p>
    </div>
  );
}

/**
 * Displayed in the main chart stage when the user selects Utilidad bruta or
 * Margen, keeping DEC-015 honest: profit and margin are range aggregates over
 * covered lines rather than fabricated daily estimates.
 */
export function ProfitabilityStage({
  canManageValuations,
  cost,
  coveredLines,
  excludedLines,
  formatMoney,
  formatPercent,
  grossProfit,
  marginRatio,
  totalLines,
  totalRevenue,
}: Readonly<{
  canManageValuations: boolean;
  cost: string | null;
  coveredLines: number;
  excludedLines: number;
  formatMoney: (value: string | null) => string;
  formatPercent: (value: string | null) => string;
  grossProfit: string | null;
  marginRatio: string | null;
  totalLines: number;
  totalRevenue: string | null;
}>) {
  const revNum = Number(totalRevenue ?? 0);
  const costNum = Number(cost ?? 0);
  const profitNum = Math.max(0, Number(grossProfit ?? 0));
  const denom = Math.max(revNum, costNum + profitNum, 1);
  const costShare = Math.min(100, Math.max(0, (costNum / denom) * 100));
  const profitShare = Math.min(
    100 - costShare,
    Math.max(0, (profitNum / denom) * 100),
  );

  return (
    <div className="analytics-profit-stage">
      <div className="analytics-profit-summary">
        <div>
          <span className="detail-label">Ingresos del rango</span>
          <strong>{formatMoney(totalRevenue)}</strong>
        </div>
        <div>
          <span className="detail-label">Costo verificado</span>
          <strong>{formatMoney(cost)}</strong>
        </div>
        <div>
          <span className="detail-label">Utilidad bruta</span>
          <strong>{formatMoney(grossProfit)}</strong>
        </div>
        <div>
          <span className="detail-label">Margen sobre líneas cubiertas</span>
          <strong>{formatPercent(marginRatio)}</strong>
        </div>
      </div>

      {revNum > 0 && grossProfit !== null ? (
        <div className="analytics-profit-bar-wrap">
          <div
            aria-label="Composición de ingresos entre costo verificado y utilidad bruta"
            className="analytics-profit-bar"
            role="img"
          >
            <span
              className="analytics-profit-segment-cost"
              style={{ width: `${costShare.toFixed(1)}%` }}
              title={`Costo verificado: ${formatMoney(cost)}`}
            />
            <span
              className="analytics-profit-segment-gain"
              style={{ width: `${profitShare.toFixed(1)}%` }}
              title={`Utilidad bruta: ${formatMoney(grossProfit)}`}
            />
          </div>
          <div className="analytics-profit-legend">
            <span>
              <i
                className="chart-swatch analytics-swatch-cost"
                aria-hidden="true"
              />
              Costo verificado ({formatMoney(cost)})
            </span>
            <span>
              <i
                className="chart-swatch analytics-swatch-gain"
                aria-hidden="true"
              />
              Utilidad bruta ({formatMoney(grossProfit)})
            </span>
          </div>
        </div>
      ) : null}

      {totalLines > 0 ? (
        <div className="analytics-profit-coverage">
          <CoverageMeter
            covered={coveredLines}
            excluded={excludedLines}
            label="Cobertura del margen"
          />
          {excludedLines > 0 && canManageValuations ? (
            <Link
              className="secondary-link"
              href={'/inventory/valuations' as Route}
            >
              Completar valoraciones pendientes
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
