'use client';

import type {
  CrmOpportunityCard,
  CrmPipelineBoard,
  CrmPipelineColumn,
} from '@sgi/contracts';
import { AlarmClock, GripVertical } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { type DragEvent, type FormEvent, useEffect, useState } from 'react';

import { CloseOpportunityDialog } from '@/components/crm/close-opportunity-dialog';
import { FollowUpFormDialog } from '@/components/crm/follow-up-form-dialog';
import { OpportunityFormDialog } from '@/components/crm/opportunity-form-dialog';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import { daysSince } from '@/lib/crm/managua-time';
import { formatCrmMoney } from '@/lib/crm/presentation';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

type Closing = { card: CrmOpportunityCard; mode: 'lose' | 'win' };

function formatCloseDate(value: string): string {
  return new Intl.DateTimeFormat('es-NI', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

/** ADR-027 CRM-2: the sales pipeline as a Kanban board. */
export function PipelineBoardView() {
  const { refreshSession, state } = useAuth();
  const permissions =
    state.kind === 'authenticated' ? state.session.permissions : [];
  const userId = state.kind === 'authenticated' ? state.session.userId : '';
  const canManage = permissions.includes('crm.manage');
  const move = useCrmCommand();
  const [board, setBoard] = useState<CrmPipelineBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [focusedStageId, setFocusedStageId] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CrmOpportunityCard | null>(null);
  const [scheduling, setScheduling] = useState<CrmOpportunityCard | null>(null);
  const [closing, setClosing] = useState<Closing | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmPipelineApi
        .board(
          {
            ...(mine && userId ? { ownerUserId: userId } : {}),
            ...(query ? { q: query } : {}),
          },
          controller.signal,
        )
        .then((loaded) => {
          setError(null);
          setBoard(loaded);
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
  }, [mine, query, refreshSession, reload, userId]);

  function refresh(message?: string) {
    setNotice(message ?? null);
    setReload((value) => value + 1);
  }

  const cards = new Map(
    (board?.columns ?? []).flatMap((column) =>
      column.cards.map((card) => [card.id, card] as const),
    ),
  );

  /** One path for drag, drop and the keyboard form. */
  async function moveTo(card: CrmOpportunityCard, column: CrmPipelineColumn) {
    if (card.stageId === column.stage.id || card.status !== 'OPEN') return;
    if (column.stage.outcome === 'WON' || column.stage.outcome === 'LOST') {
      setClosing({
        card,
        mode: column.stage.outcome === 'WON' ? 'win' : 'lose',
      });
      return;
    }
    move.changed();
    const moved = await move.run((csrf, key) =>
      crmPipelineApi.move(
        card.id,
        { expectedVersion: card.version, stageId: column.stage.id },
        csrf,
        key,
      ),
    );
    if (moved) refresh(`${moved.title} pasó a ${moved.stage.name}.`);
  }

  function dropOn(column: CrmPipelineColumn, event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const card = cards.get(event.dataTransfer.getData('text/plain'));
    setDragging(null);
    if (card) void moveTo(card, column);
  }

  const errorPresentation = error ? presentReadError(error) : null;
  const focused = focusedStageId || board?.columns[0]?.stage.id || '';

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Embudo de ventas</h1>
          <p>
            Arrastra una tarjeta a otra etapa o usa «Mover a». Ganada y perdida
            muestran los cierres de los últimos {board?.closedWindowDays ?? 30}{' '}
            días.
          </p>
        </div>
        <div className="page-heading-actions">
          {canManage ? (
            <button
              className="primary-button"
              onClick={() => setCreating(true)}
              type="button"
            >
              Nueva oportunidad
            </button>
          ) : null}
        </div>
      </header>

      <form
        aria-label="Filtrar el embudo"
        className="filter-bar crm-filters"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setLoading(true);
          setQuery(search.trim());
        }}
        role="search"
      >
        <label className="filter-field crm-search">
          <span>Buscar oportunidad</span>
          <input
            maxLength={120}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Título, cliente u OPO-…"
            type="search"
            value={search}
          />
        </label>
        <label className="checkbox-field">
          <input
            checked={mine}
            onChange={(event) => {
              setLoading(true);
              setMine(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Mis oportunidades</span>
        </label>
        <button className="primary-button" type="submit">
          Buscar
        </button>
      </form>

      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}
      {move.error ? (
        <div className="form-feedback" data-tone="error" role="alert">
          {move.error}
        </div>
      ) : null}

      {loading && !board ? (
        <ReadState title="Cargando embudo">
          <p>Consultando las oportunidades…</p>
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
      ) : board && board.columns.length === 0 ? (
        <ReadState title="Embudo sin etapas">
          <p>
            Todavía no se preparó el catálogo de etapas. Pide a administración
            que lo prepare.
          </p>
        </ReadState>
      ) : board ? (
        <>
          <label className="filter-field crm-stage-select">
            <span>Etapa visible</span>
            <select
              onChange={(event) => setFocusedStageId(event.target.value)}
              value={focused}
            >
              {board.columns.map((column) => (
                <option key={column.stage.id} value={column.stage.id}>
                  {column.stage.name} ({column.totalItems})
                </option>
              ))}
            </select>
          </label>
          <div aria-label="Etapas del embudo" className="crm-board" role="list">
            {board.columns.map((column) => (
              <section
                aria-labelledby={`crm-stage-${column.stage.id}`}
                className="crm-column"
                data-drop-target={dragging ? 'true' : undefined}
                data-outcome={column.stage.outcome}
                data-selected={column.stage.id === focused ? 'true' : undefined}
                key={column.stage.id}
                onDragOver={(event) => {
                  if (dragging) event.preventDefault();
                }}
                onDrop={(event) => dropOn(column, event)}
                role="listitem"
              >
                <header className="crm-column-header">
                  <h2 id={`crm-stage-${column.stage.id}`}>
                    {column.stage.name}
                  </h2>
                  <span className="result-count">{column.totalItems}</span>
                  {column.estimatedTotal !== null ? (
                    <span className="detail-label">
                      {formatCrmMoney(column.estimatedTotal)}
                    </span>
                  ) : null}
                </header>
                {column.cards.length === 0 ? (
                  <p className="field-help">Sin oportunidades.</p>
                ) : null}
                {column.cards.map((card) => (
                  <OpportunityCardView
                    canManage={canManage}
                    card={card}
                    columns={board.columns}
                    key={card.id}
                    moving={move.submitting}
                    onClose={(mode) => setClosing({ card, mode })}
                    onDragEnd={() => setDragging(null)}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', card.id);
                      event.dataTransfer.effectAllowed = 'move';
                      setDragging(card.id);
                    }}
                    onEdit={() => setEditing(card)}
                    onMove={(column) => void moveTo(card, column)}
                    onSchedule={() => setScheduling(card)}
                  />
                ))}
                {column.truncated ? (
                  <p className="field-help">
                    Se muestran {column.cards.length} de {column.totalItems}.
                    Filtra para ver el resto.
                  </p>
                ) : null}
              </section>
            ))}
          </div>
        </>
      ) : null}

      {creating ? (
        <OpportunityFormDialog
          onCancel={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            refresh(`Oportunidad ${saved.opportunityNumber} creada.`);
          }}
        />
      ) : null}
      {editing ? (
        <OpportunityFormDialog
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            refresh(`Oportunidad ${saved.opportunityNumber} actualizada.`);
          }}
          opportunity={editing}
        />
      ) : null}
      {scheduling ? (
        <FollowUpFormDialog
          onCancel={() => setScheduling(null)}
          onSaved={() => {
            setScheduling(null);
            refresh('Seguimiento programado.');
          }}
          opportunity={scheduling}
        />
      ) : null}
      {closing ? (
        <CloseOpportunityDialog
          mode={closing.mode}
          onCancel={() => setClosing(null)}
          onClosed={(closed) => {
            setClosing(null);
            refresh(
              `${closed.title} quedó como ${closed.status === 'WON' ? 'ganada' : 'perdida'}.`,
            );
          }}
          opportunity={closing.card}
        />
      ) : null}
    </main>
  );
}

function OpportunityCardView({
  canManage,
  card,
  columns,
  moving,
  onClose,
  onDragEnd,
  onDragStart,
  onEdit,
  onMove,
  onSchedule,
}: Readonly<{
  canManage: boolean;
  card: CrmOpportunityCard;
  columns: readonly CrmPipelineColumn[];
  moving: boolean;
  onClose: (mode: 'lose' | 'win') => void;
  onDragEnd: () => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onEdit: () => void;
  onMove: (column: CrmPipelineColumn) => void;
  onSchedule: () => void;
}>) {
  const open = card.status === 'OPEN';
  const targets = columns.filter(
    (column) =>
      column.stage.outcome === 'OPEN' && column.stage.id !== card.stageId,
  );
  const [target, setTarget] = useState('');
  const days = daysSince(card.stageEnteredAt, new Date());

  return (
    <article
      aria-label={`${card.title}, ${card.customer.displayName}`}
      className="crm-card"
      data-overdue={card.overdueFollowUps > 0 ? 'true' : undefined}
      draggable={canManage && open}
      onDragEnd={onDragEnd}
      onDragStart={onDragStart}
    >
      <div className="crm-card-heading">
        {canManage && open ? (
          <GripVertical
            aria-hidden="true"
            className="crm-card-grip"
            size={16}
          />
        ) : null}
        <div>
          <strong>{card.title}</strong>
          <span className="detail-label">{card.opportunityNumber}</span>
        </div>
      </div>
      <Link
        className="table-link"
        href={`/crm/customers/${card.customer.id}` as Route}
      >
        {card.customer.displayName}
      </Link>
      <dl className="crm-card-facts">
        <div>
          <dt>Responsable</dt>
          <dd>{card.owner?.displayName ?? 'Sin asignar'}</dd>
        </div>
        {open ? (
          <div>
            <dt>En la etapa</dt>
            <dd>
              {days === 0 ? 'Hoy' : `${days} día${days === 1 ? '' : 's'}`}
            </dd>
          </div>
        ) : null}
        {card.expectedCloseDate ? (
          <div>
            <dt>Cierre esperado</dt>
            <dd>{formatCloseDate(card.expectedCloseDate)}</dd>
          </div>
        ) : null}
        {card.estimatedAmount !== null ? (
          <div>
            <dt>Estimado</dt>
            <dd>{formatCrmMoney(card.estimatedAmount)}</dd>
          </div>
        ) : null}
      </dl>
      {card.overdueFollowUps > 0 ? (
        <span className="status-badge" data-tone="cancelled">
          <AlarmClock aria-hidden="true" size={14} /> {card.overdueFollowUps}{' '}
          seguimiento
          {card.overdueFollowUps === 1 ? '' : 's'} vencido
          {card.overdueFollowUps === 1 ? '' : 's'}
        </span>
      ) : null}
      {canManage && open ? (
        <div className="crm-card-actions">
          {targets.length > 0 ? (
            <form
              className="crm-card-move"
              onSubmit={(event) => {
                event.preventDefault();
                const column = targets.find(
                  (entry) => entry.stage.id === target,
                );
                if (column) onMove(column);
              }}
            >
              <label className="filter-field">
                <span>Mover a</span>
                <select
                  onChange={(event) => setTarget(event.target.value)}
                  value={target}
                >
                  <option value="">Elegir etapa…</option>
                  {targets.map((column) => (
                    <option key={column.stage.id} value={column.stage.id}>
                      {column.stage.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                aria-label={`Mover ${card.title}`}
                className="secondary-button"
                disabled={!target || moving}
                type="submit"
              >
                Mover
              </button>
            </form>
          ) : null}
          <div className="crm-inline-actions">
            <button
              className="secondary-button"
              onClick={() => onClose('win')}
              type="button"
            >
              Ganada
            </button>
            <button
              className="secondary-button"
              onClick={() => onClose('lose')}
              type="button"
            >
              Perdida
            </button>
            <button className="link-button" onClick={onEdit} type="button">
              Editar
            </button>
            <button className="link-button" onClick={onSchedule} type="button">
              Seguimiento
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
