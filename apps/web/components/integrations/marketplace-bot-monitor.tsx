'use client';

import type {
  MarketplaceBotCommandPayload,
  MarketplaceBotCommandStatus,
  MarketplaceBotCommandType,
  MarketplaceBotConnection,
  MarketplaceBotInstanceView,
  MarketplaceBotListingAction,
  MarketplaceBotSafetyLevel,
  MarketplaceBotStateData,
} from '@sgi/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { ApiHttpError } from '@/lib/http/api-client';
import { integrationsApi } from '@/lib/http/integrations-api';
import {
  collectAccountOptions,
  collectInFlightBotTargets,
  filterListings,
  filterQueueItems,
  type ListingViewFilter,
} from '@/lib/integrations/marketplace-bot-filters';
import {
  getAvailableListingActions,
  getListingActionsEmptyLabel,
} from '@/lib/integrations/marketplace-bot-listings';
import {
  computeQuotaPercent,
  resolveQueueStatusTone,
  resolveTrayTabForStage,
  summarizeBotOverview,
  type BotLeadsSubtab,
  type BotStageTab,
  type BotTrayTab,
} from '@/lib/integrations/marketplace-bot-presentation';
import {
  canMoveQueueItem,
  describeSchedule,
  formatBotLocalTime,
  queueStatusLabels,
} from '@/lib/integrations/marketplace-bot-schedule';
import { useAuth } from '@/providers/auth-provider';

import {
  BotSchedulePanel,
  QueueItemTimeControls,
} from './marketplace-bot-schedule';

const connectionLabels: Record<MarketplaceBotConnection, string> = {
  DELAYED: 'Con retraso',
  OFFLINE: 'Sin señal',
  ONLINE: 'En línea',
};

const connectionTones: Record<MarketplaceBotConnection, string> = {
  DELAYED: 'warning',
  OFFLINE: 'cancelled',
  ONLINE: 'completed',
};

const safetyLabels: Record<MarketplaceBotSafetyLevel, string> = {
  active: 'Activo',
  balanced: 'Equilibrado',
  conservative: 'Conservador',
};

const commandLabels: Record<MarketplaceBotCommandType, string> = {
  APPROVE_QUEUE_ITEMS: 'Aprobar cola propuesta',
  CANCEL_LISTING_ACTION: 'Cancelar acción de anuncio',
  GENERATE_WEEK: 'Generar calendario semanal',
  LISTING_ACTION: 'Acción sobre anuncio',
  PAUSE_ACCOUNT: 'Pausar cuenta',
  QUEUE_ITEM_ACTION: 'Acción en ítem de cola',
  REQUEST_SCAN: 'Escanear anuncios y leads',
  RESOLVE_ALERT: 'Resolver alerta',
  RESOLVE_ALL_ALERTS: 'Resolver todas las alertas',
  RESUME_ACCOUNT: 'Reanudar cuenta',
  SET_BOT_ENABLED: 'Cambiar encendido del bot',
  SET_SAFETY_LEVEL: 'Cambiar nivel de seguridad',
  SET_SCHEDULE: 'Cambiar horario de publicación',
  SYNC_SGI_CATALOG: 'Sincronizar catálogo SGI',
};

const commandStatusLabels: Record<MarketplaceBotCommandStatus, string> = {
  CANCELLED: 'Cancelado',
  COMPLETED: 'Completado',
  DISPATCHED: 'Enviado · sin confirmar',
  EXPIRED: 'Expirado',
  FAILED: 'Falló',
  PENDING: 'Pendiente',
};

const commandStatusTones: Record<MarketplaceBotCommandStatus, string> = {
  CANCELLED: 'warning',
  COMPLETED: 'completed',
  DISPATCHED: 'transit',
  EXPIRED: 'warning',
  FAILED: 'cancelled',
  PENDING: 'transit',
};

const listingActionLabels: Record<MarketplaceBotListingAction, string> = {
  delete: 'Eliminar',
  mark_available: 'Marcar disponible',
  mark_out_of_stock: 'Marcar agotado',
  relist: 'Republicar',
  renew: 'Renovar',
};

const listingViewOptions: readonly {
  readonly id: ListingViewFilter;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'actionable', label: 'Necesitan acción' },
  { id: 'in_stock', label: 'En stock' },
  { id: 'out_of_stock', label: 'Agotados' },
];

const queueStatusFilterOptions: readonly {
  readonly id: string;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'planned', label: 'Por aprobar' },
  { id: 'queued', label: 'Programadas' },
  { id: 'running', label: 'Publicando' },
  { id: 'blocked', label: 'Bloqueadas' },
  { id: 'failed', label: 'Fallidas' },
];

const dateFormatter = new Intl.DateTimeFormat('es-NI', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Managua',
});

function formatDate(value: string | null): string {
  if (!value) return 'Nunca';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed);
}

function formatSafetyLevel(level: string): string {
  if (level === 'conservative' || level === 'balanced' || level === 'active') {
    return safetyLabels[level];
  }
  return level || 'Equilibrado';
}

function formatListingStatus(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'in_stock' || normalized === 'active') return 'En stock';
  if (normalized === 'out_of_stock') return 'Agotado';
  if (normalized === 'unknown' || normalized === '') return 'desconocido';
  return status;
}

export function MarketplaceBotMonitor() {
  const { getCsrfToken, state } = useAuth();
  const allowed =
    state.kind === 'authenticated' &&
    (state.session.permissions.includes('integrations.manage') ||
      state.session.permissions.includes('sales.read'));

  const [data, setData] = useState<MarketplaceBotStateData | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const sending = useRef(false);
  const pendingSend = useRef<{
    instanceId: string;
    command: MarketplaceBotCommandPayload;
    requestId: string;
    message: string;
  } | null>(null);
  const isManager =
    state.kind === 'authenticated' &&
    state.session.permissions.includes('integrations.manage');

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    integrationsApi
      .getBotState(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setError('');
        setData(next);
        setSelectedInstanceId((current) => {
          if (current && next.instances.some((item) => item.id === current)) {
            return current;
          }
          return next.instances[0]?.id ?? '';
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('No pudimos consultar el estado del Bot de Marketplace.');
        }
      });

    return () => controller.abort();
  }, [allowed, reload]);

  useEffect(() => {
    if (!allowed) return;
    const interval = window.setInterval(() => {
      setReload((value) => value + 1);
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [allowed]);

  async function sendCommand(
    instance: MarketplaceBotInstanceView,
    command: MarketplaceBotCommandPayload,
    successMessage: string,
  ): Promise<boolean> {
    if (busy || sending.current || pendingSend.current) return false;
    if (
      ((command.type === 'LISTING_ACTION' &&
        (command.action === 'delete' || command.action === 'relist')) ||
        (command.type === 'GENERATE_WEEK' && command.replace) ||
        (command.type === 'QUEUE_ITEM_ACTION' && command.action === 'cancel') ||
        command.type === 'RESOLVE_ALL_ALERTS') &&
      !window.confirm('¿Confirmas esta acción en el Bot de Marketplace?')
    )
      return false;
    pendingSend.current = {
      command,
      instanceId: instance.id,
      message: successMessage,
      requestId: crypto.randomUUID(),
    };
    return sendPendingCommand();
  }

  async function sendPendingCommand(): Promise<boolean> {
    const pending = pendingSend.current;
    if (!pending || sending.current) return false;
    sending.current = true;
    setBusy(pending.command.type);
    setError('');
    setNotice('');
    try {
      await integrationsApi.enqueueBotCommand(
        pending.instanceId,
        pending.command,
        pending.requestId,
        await getCsrfToken(uncertain),
      );
      pendingSend.current = null;
      setUncertain(false);
      setNotice(pending.message);
      setReload((value) => value + 1);
      return true;
    } catch (failure) {
      const ambiguous =
        uncertain ||
        !(failure instanceof ApiHttpError) ||
        failure.status >= 500;
      setUncertain(ambiguous);
      if (!ambiguous) {
        pendingSend.current = null;
        setError(
          'No pudimos encolar el comando. Revisa los permisos y el estado del bot.',
        );
      }
      return false;
    } finally {
      sending.current = false;
      setBusy('');
    }
  }

  async function cancelCommand(commandId: string) {
    if (busy) return;
    setBusy(`cancel-${commandId}`);
    setError('');
    setNotice('');
    try {
      await integrationsApi.cancelBotCommand(commandId, await getCsrfToken());
      setNotice('El comando pendiente quedó cancelado.');
      setReload((value) => value + 1);
    } catch (failure) {
      if (failure instanceof ApiHttpError && failure.status === 409) {
        setError(
          'El comando ya salió de la cola y no se puede cancelar desde el SGI.',
        );
        setReload((value) => value + 1);
      } else {
        setError('No pudimos cancelar el comando.');
      }
    } finally {
      setBusy('');
    }
  }

  if (!allowed) {
    return (
      <p role="alert">
        Esta sección requiere permiso de consulta comercial o administración de
        integraciones.
      </p>
    );
  }

  const canControl = data?.canControl ?? false;
  const instances = data?.instances ?? [];
  const activeInstance =
    instances.find((item) => item.id === selectedInstanceId) ??
    instances[0] ??
    null;

  return (
    <div className="content-page bot-workspace">
      <header className="bot-header">
        <div className="bot-title-block">
          <div className="bot-meta-strip">
            <span className="eyebrow">Integraciones</span>
            {activeInstance ? (
              <>
                <span className="bot-instance-pill">
                  {activeInstance.instanceName}
                </span>
                <span
                  className="status-badge"
                  data-tone={connectionTones[activeInstance.connection]}
                >
                  {connectionLabels[activeInstance.connection]}
                </span>
                <span
                  className="status-badge"
                  data-tone={
                    activeInstance.snapshot.worker.enabled
                      ? 'completed'
                      : 'warning'
                  }
                >
                  {activeInstance.snapshot.worker.enabled
                    ? 'Encendido'
                    : 'En pausa'}
                </span>
                {activeInstance.botVersion ? (
                  <span className="bot-version-tag">
                    v{activeInstance.botVersion}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
          <h1>Bot Marketplace</h1>
          {activeInstance ? (
            <p className="bot-subtitle">
              Último pulso: {formatDate(activeInstance.lastHeartbeatAt)} · Modo:{' '}
              {activeInstance.snapshot.worker.mode} ·{' '}
              {activeInstance.snapshot.worker.processRunning
                ? 'Worker activo'
                : activeInstance.snapshot.worker.status}
            </p>
          ) : (
            <p className="bot-subtitle">
              Monitoreo en vivo de Facebook Marketplace, leads, calendario y
              control remoto.
            </p>
          )}
        </div>

        <div className="bot-header-actions">
          {instances.length > 1 && activeInstance ? (
            <label className="bot-instance-select">
              <span className="visually-hidden">Instancia del bot</span>
              <select
                aria-label="Instancia del bot"
                onChange={(event) => setSelectedInstanceId(event.target.value)}
                value={activeInstance.id}
              >
                {instances.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.instanceName} — {connectionLabels[item.connection]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {canControl && activeInstance ? (
            <button
              className={
                activeInstance.snapshot.worker.enabled
                  ? 'danger-button'
                  : 'primary-button'
              }
              disabled={busy !== '' || uncertain}
              onClick={() =>
                void sendCommand(
                  activeInstance,
                  {
                    enabled: !activeInstance.snapshot.worker.enabled,
                    type: 'SET_BOT_ENABLED',
                  },
                  activeInstance.snapshot.worker.enabled
                    ? 'Se envió la orden para pausar el bot.'
                    : 'Se envió la orden para encender el bot.',
                )
              }
              type="button"
            >
              {activeInstance.snapshot.worker.enabled
                ? 'Pausar bot'
                : 'Encender bot'}
            </button>
          ) : null}

          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Actualizar ahora
          </button>

          {isManager ? (
            <Link className="secondary-link" href="/settings/integrations">
              Llaves de acceso
            </Link>
          ) : null}
        </div>
      </header>

      {!canControl ? (
        <section className="bot-readonly-banner" role="status">
          <div>
            <h2>
              {isManager
                ? 'Control remoto deshabilitado'
                : 'Vista de consulta para vendedores'}
            </h2>
            <p>
              Puedes revisar los chats sin responder, el rendimiento por
              producto, el calendario y los anuncios publicados.
            </p>
          </div>
          <span className="status-badge" data-tone="transit">
            Solo lectura
          </span>
        </section>
      ) : null}

      {notice ? (
        <p className="form-feedback" data-tone="success" role="status">
          {notice}
        </p>
      ) : null}

      {error ? (
        <p className="form-feedback" data-tone="error" role="alert">
          <span>{error}</span>
          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Reintentar
          </button>
        </p>
      ) : null}

      {uncertain ? (
        <div className="form-feedback" data-tone="error" role="alert">
          <span>
            No pudimos confirmar si la orden quedó encolada. Puedes recuperar el
            resultado sin crear otra orden.
          </span>
          <button
            className="secondary-button"
            disabled={busy !== ''}
            onClick={() => void sendPendingCommand()}
            type="button"
          >
            Reintentar orden
          </button>
        </div>
      ) : null}

      {!data ? (
        <p className="read-state" role="status">
          Cargando telemetría del bot…
        </p>
      ) : !activeInstance ? (
        <section className="work-panel">
          <h2>Todavía no hay instancias conectadas</h2>
          <p>
            Cuando el worker del Bot de Marketplace envíe su primer pulso a{' '}
            <code>/api/v1/integrations/marketplace-bot/sync</code> con una llave
            activa, aquí aparecerán sus estadísticas, leads y controles remotos.
          </p>
        </section>
      ) : (
        <InstanceMonitorBody
          busy={uncertain ? 'uncertain' : busy}
          canControl={canControl}
          instance={activeInstance}
          key={activeInstance.id}
          onCancelCommand={cancelCommand}
          onSendCommand={sendCommand}
        />
      )}
    </div>
  );
}

function InstanceMonitorBody({
  busy,
  canControl,
  instance,
  onCancelCommand,
  onSendCommand,
}: {
  busy: string;
  canControl: boolean;
  instance: MarketplaceBotInstanceView;
  onCancelCommand: (commandId: string) => Promise<void>;
  onSendCommand: (
    instance: MarketplaceBotInstanceView,
    command: MarketplaceBotCommandPayload,
    successMessage: string,
  ) => Promise<boolean>;
}) {
  const [stageTab, setStageTab] = useState<BotStageTab>('worker');
  const [trayTab, setTrayTab] = useState<BotTrayTab>('queue');
  const [leadsSubtab, setLeadsSubtab] = useState<BotLeadsSubtab>('chats');

  const [queueAccount, setQueueAccount] = useState('');
  const [queueStatus, setQueueStatus] = useState('all');
  const [listingAccount, setListingAccount] = useState('');
  const [listingView, setListingView] = useState<ListingViewFilter>('all');
  const [listingQuery, setListingQuery] = useState('');

  const { snapshot } = instance;
  const { worker, accounts, leads, listings, queue, alerts } = snapshot;
  const schedule = snapshot.schedule ?? null;

  const send = (command: MarketplaceBotCommandPayload, message: string) =>
    onSendCommand(instance, command, message);

  const inFlight = collectInFlightBotTargets(instance.commands);
  const overview = summarizeBotOverview(instance);

  const queueAccounts = collectAccountOptions(queue.upcoming);
  const listingAccounts = collectAccountOptions(listings.items);

  const filteredQueue = filterQueueItems(queue.upcoming, {
    account: queueAccount,
    status: queueStatus,
  });
  const filteredListings = filterListings(listings.items, {
    account: listingAccount,
    query: listingQuery,
    view: listingView,
  });

  const queueFilterActive = queueAccount !== '' || queueStatus !== 'all';
  const listingFilterActive =
    listingAccount !== '' ||
    listingView !== 'all' ||
    listingQuery.trim() !== '';

  const maxConversionRate = Math.max(
    ...leads.products.map((product) => product.leadsPer100Clicks ?? 0),
    1,
  );

  function selectStageTab(next: BotStageTab) {
    setStageTab(next);
    setTrayTab((current) =>
      resolveTrayTabForStage(next, current, alerts.length),
    );
  }

  function jumpToListingFilter(view: ListingViewFilter) {
    setListingView(view);
    setTrayTab('listings');
  }

  const metricTabs: readonly {
    readonly id: BotStageTab;
    readonly label: string;
    readonly value: string;
    readonly note: string;
    readonly tone?: 'danger' | 'warning';
  }[] = [
    {
      id: 'worker',
      label: 'Worker y cuentas',
      note: `Seguridad: ${formatSafetyLevel(worker.safetyLevel)}${
        overview.dailyLimitTotal !== null
          ? ` · ${String(overview.publishedTodayTotal)}/${String(overview.dailyLimitTotal)} hoy`
          : ''
      }`,
      value:
        overview.totalAccounts > 0
          ? `${String(overview.activeAccounts)}/${String(overview.totalAccounts)} activas`
          : worker.enabled
            ? 'Encendido'
            : 'En pausa',
    },
    {
      id: 'leads',
      label: 'Chats sin responder',
      note: `${String(leads.unansweredRecent)} recientes (3d) · ${String(leads.total14d)} en 14d`,
      ...(leads.unansweredRecent > 0
        ? { tone: 'danger' as const }
        : leads.awaitingReply > 0
          ? { tone: 'warning' as const }
          : {}),
      value: String(leads.awaitingReply),
    },
    {
      id: 'queue',
      label: 'Cola de publicación',
      note: `${String(overview.approvedCount)} en cola · ${String(overview.publishedCount)} publicadas`,
      ...(overview.blockedOrFailedCount > 0
        ? { tone: 'warning' as const }
        : {}),
      value: `${String(overview.plannedCount)} por aprobar`,
    },
    {
      id: 'listings',
      label: 'Anuncios activos',
      note: `${String(overview.actionableListingsCount)} con acción recomendada`,
      ...(overview.actionableListingsCount > 0
        ? { tone: 'warning' as const }
        : {}),
      value: String(listings.totalActive),
    },
    {
      id: 'alerts',
      label: 'Alertas y órdenes',
      note: `${String(overview.inFlightCommandsCount)} comando(s) en vuelo`,
      ...(alerts.length > 0 ? { tone: 'warning' as const } : {}),
      value: `${String(alerts.length)} alertas`,
    },
  ];

  return (
    <>
      {worker.currentItem ? (
        <p className="bot-live-banner" role="status">
          <span className="bot-live-dot" aria-hidden="true" />
          <span>
            <strong>Publicando ahora:</strong> «{worker.currentItem}». Las
            órdenes que envíes se ejecutarán apenas termine.
          </span>
        </p>
      ) : null}

      {/* Upper Card: Interactive KPI Tabs + Contextual Stage (Analytics Proposal B pattern) */}
      <section
        aria-label="Resumen operativo y control del bot"
        className="bot-stage-card"
      >
        <div
          aria-label="Indicadores del bot"
          className="bot-metric-tabs"
          role="tablist"
        >
          {metricTabs.map((tab) => {
            const selected = stageTab === tab.id;
            return (
              <button
                aria-selected={selected}
                className="bot-metric-tab"
                data-selected={selected ? 'true' : undefined}
                key={tab.id}
                onClick={() => selectStageTab(tab.id)}
                role="tab"
                type="button"
              >
                <span className="kpi-label">{tab.label}</span>
                <strong className="bot-metric-value" data-tone={tab.tone}>
                  {tab.value}
                </strong>
                <span className="kpi-note">{tab.note}</span>
              </button>
            );
          })}
        </div>

        <div className="bot-stage-body">
          {stageTab === 'worker' ? (
            <div className="bot-worker-stage">
              {canControl ? (
                <div className="bot-control-bar">
                  <div className="bot-control-actions">
                    <button
                      className="secondary-button"
                      disabled={busy !== ''}
                      onClick={() =>
                        void send(
                          { type: 'SYNC_SGI_CATALOG' },
                          'Se solicitó sincronizar el catálogo del SGI en el bot.',
                        )
                      }
                      type="button"
                    >
                      Sincronizar inventario SGI
                    </button>
                    <button
                      className="secondary-button"
                      disabled={busy !== ''}
                      onClick={() =>
                        void send(
                          { account: null, type: 'REQUEST_SCAN' },
                          'Se solicitó un escaneo inmediato de anuncios y leads.',
                        )
                      }
                      type="button"
                    >
                      Escanear anuncios y leads ahora
                    </button>
                    <button
                      className="secondary-button"
                      disabled={busy !== ''}
                      onClick={() =>
                        void send(
                          { replace: false, type: 'GENERATE_WEEK' },
                          'Se solicitó generar el calendario semanal.',
                        )
                      }
                      type="button"
                    >
                      Generar semana
                    </button>
                  </div>

                  <div className="bot-safety-group">
                    <span className="bot-control-label">Seguridad</span>
                    <div
                      aria-label="Nivel de seguridad"
                      className="bot-segmented"
                      role="group"
                    >
                      {(['conservative', 'balanced', 'active'] as const).map(
                        (level) => {
                          const active = worker.safetyLevel === level;
                          return (
                            <button
                              aria-pressed={active}
                              className="bot-segment-btn"
                              data-accent="true"
                              data-active={active ? 'true' : undefined}
                              disabled={busy !== '' || active}
                              key={level}
                              onClick={() =>
                                void send(
                                  { level, type: 'SET_SAFETY_LEVEL' },
                                  `Se solicitó cambiar el nivel de seguridad a ${safetyLabels[level]}.`,
                                )
                              }
                              type="button"
                            >
                              {safetyLabels[level]}
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="bot-worker-layout">
                <div className="bot-accounts-column">
                  {accounts.length === 0 ? (
                    <section className="bot-subcard">
                      <h3>Cuentas de Facebook</h3>
                      <p className="bot-empty-copy">
                        Esta instancia todavía no reporta cuentas configuradas.
                      </p>
                    </section>
                  ) : (
                    <div className="bot-accounts-grid">
                      {accounts.map((account) => {
                        const isPaused = Boolean(account.pausedUntil);
                        const dayPct = computeQuotaPercent(
                          account.publishedToday,
                          account.dailyLimit,
                        );
                        const weekPct = computeQuotaPercent(
                          account.publishedWeek,
                          account.weeklyLimit,
                        );
                        return (
                          <article
                            className="bot-account-card"
                            key={account.key}
                          >
                            <div className="bot-card-top">
                              <div className="bot-card-heading">
                                <span className="bot-code-pill">
                                  {account.key}
                                </span>
                                <h3>{account.displayName}</h3>
                              </div>
                              <span
                                className="status-badge"
                                data-tone={isPaused ? 'warning' : 'completed'}
                              >
                                {isPaused ? 'En enfriamiento' : account.status}
                              </span>
                            </div>

                            <div className="bot-quota-grid">
                              <div className="bot-quota-item">
                                <div className="bot-quota-row">
                                  <span>Hoy</span>
                                  <strong>
                                    {account.publishedToday} /{' '}
                                    {account.dailyLimit ?? '—'}
                                  </strong>
                                </div>
                                {dayPct !== null ? (
                                  <div
                                    className="bot-inline-bar"
                                    aria-hidden="true"
                                  >
                                    <span
                                      data-tone={
                                        dayPct >= 100 ? 'warning' : 'accent'
                                      }
                                      style={{ width: `${String(dayPct)}%` }}
                                    />
                                  </div>
                                ) : null}
                              </div>

                              <div className="bot-quota-item">
                                <div className="bot-quota-row">
                                  <span>7 días</span>
                                  <strong>
                                    {account.publishedWeek} /{' '}
                                    {account.weeklyLimit ?? '—'}
                                  </strong>
                                </div>
                                {weekPct !== null ? (
                                  <div
                                    className="bot-inline-bar"
                                    aria-hidden="true"
                                  >
                                    <span
                                      data-tone="secondary"
                                      style={{ width: `${String(weekPct)}%` }}
                                    />
                                  </div>
                                ) : null}
                              </div>
                            </div>

                            <div className="bot-card-meta">
                              <span>
                                Último escaneo: {formatDate(account.lastScanAt)}
                              </span>
                              {isPaused ? (
                                <span className="bot-pause-note">
                                  Hasta {formatDate(account.pausedUntil)}
                                  {account.pauseReason
                                    ? ` · ${account.pauseReason}`
                                    : ''}
                                </span>
                              ) : null}
                            </div>

                            {canControl ? (
                              <div className="bot-card-actions">
                                {isPaused ? (
                                  <button
                                    className="table-action"
                                    disabled={busy !== ''}
                                    onClick={() =>
                                      void send(
                                        {
                                          account: account.key,
                                          type: 'RESUME_ACCOUNT',
                                        },
                                        `Se solicitó reanudar la cuenta ${account.displayName}.`,
                                      )
                                    }
                                    type="button"
                                  >
                                    Reanudar cuenta
                                  </button>
                                ) : (
                                  <button
                                    className="table-action"
                                    disabled={busy !== ''}
                                    onClick={() =>
                                      void send(
                                        {
                                          account: account.key,
                                          hours: 24,
                                          type: 'PAUSE_ACCOUNT',
                                        },
                                        `Se solicitó pausar 24h la cuenta ${account.displayName}.`,
                                      )
                                    }
                                    type="button"
                                  >
                                    Pausar 24h
                                  </button>
                                )}
                                <button
                                  className="table-action"
                                  disabled={busy !== ''}
                                  onClick={() =>
                                    void send(
                                      {
                                        account: account.key,
                                        type: 'REQUEST_SCAN',
                                      },
                                      `Se solicitó escanear la cuenta ${account.displayName}.`,
                                    )
                                  }
                                  type="button"
                                >
                                  Escanear cuenta
                                </button>
                              </div>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>

                <BotSchedulePanel
                  busy={busy !== ''}
                  canControl={canControl}
                  onSend={send}
                  pendingSchedule={inFlight.hasPendingSchedule}
                  schedule={schedule}
                />
              </div>
            </div>
          ) : null}

          {stageTab === 'leads' ? (
            <div className="bot-stage-summary-grid">
              <div className="bot-subcard">
                <span className="kpi-label">Embudo 14 días</span>
                <strong className="bot-stage-figure">
                  {overview.totalClicks14d} clics → {leads.total14d} leads
                </strong>
                {overview.conversionPer100Clicks !== null ? (
                  <>
                    <div className="bot-inline-bar" aria-hidden="true">
                      <span
                        data-tone="accent"
                        style={{
                          width: `${String(Math.min(100, Math.round(overview.conversionPer100Clicks * 10)))}%`,
                        }}
                      />
                    </div>
                    <span className="kpi-note">
                      Tasa global: {overview.conversionPer100Clicks} leads / 100
                      clics
                    </span>
                  </>
                ) : (
                  <span className="kpi-note">
                    Sin clics registrados todavía en los últimos 14 días
                  </span>
                )}
              </div>

              <div className="bot-subcard">
                <span className="kpi-label">Prioridad comercial</span>
                <strong
                  className="bot-stage-figure"
                  data-tone={leads.unansweredRecent > 0 ? 'danger' : undefined}
                >
                  {leads.unansweredRecent} recientes sin respuesta (3d)
                </strong>
                <span className="kpi-note">
                  {leads.awaitingReply} conversaciones esperando atención del
                  equipo
                </span>
              </div>

              <div className="bot-subcard">
                <span className="kpi-label">Familias con actividad</span>
                <strong className="bot-stage-figure">
                  {leads.products.length} productos ·{' '}
                  {overview.focusProductsCount} en enfoque
                </strong>
                <span className="kpi-note">
                  {overview.topProducts.length > 0
                    ? overview.topProducts
                        .map(
                          (product) =>
                            `${product.label} (${String(product.leads14d)})`,
                        )
                        .join(' · ')
                    : 'Sin métricas de conversión por producto'}
                </span>
              </div>
            </div>
          ) : null}

          {stageTab === 'queue' ? (
            <div className="bot-queue-stage">
              <div className="bot-stage-row">
                <div className="bot-pill-row">
                  <span className="status-badge" data-tone="warning">
                    {overview.plannedCount} por aprobar
                  </span>
                  <span className="status-badge" data-tone="completed">
                    {overview.approvedCount} en cola / aprobadas
                  </span>
                  <span className="status-badge" data-tone="transit">
                    {overview.publishedCount} publicadas
                  </span>
                  {overview.blockedOrFailedCount > 0 ? (
                    <span className="status-badge" data-tone="cancelled">
                      {overview.blockedOrFailedCount} bloqueadas / fallidas
                    </span>
                  ) : null}
                </div>

                {schedule ? (
                  <span className="bot-schedule-chip">
                    {describeSchedule(schedule)}
                  </span>
                ) : null}
              </div>

              {queue.upcoming.length > 0 ? (
                <div
                  className="bot-stacked-bar"
                  aria-label="Proporción de estados en la cola"
                >
                  {overview.queueProgress.approvedPct > 0 ? (
                    <span
                      data-tone="accent"
                      style={{
                        width: `${String(overview.queueProgress.approvedPct)}%`,
                      }}
                    />
                  ) : null}
                  {overview.queueProgress.plannedPct > 0 ? (
                    <span
                      data-tone="warning"
                      style={{
                        width: `${String(overview.queueProgress.plannedPct)}%`,
                      }}
                    />
                  ) : null}
                  {overview.queueProgress.blockedPct > 0 ? (
                    <span
                      data-tone="danger"
                      style={{
                        width: `${String(overview.queueProgress.blockedPct)}%`,
                      }}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {stageTab === 'listings' ? (
            <div className="bot-stage-row">
              <div className="bot-pill-row">
                <button
                  className="bot-filter-chip"
                  data-tone="warning"
                  onClick={() => jumpToListingFilter('actionable')}
                  type="button"
                >
                  {overview.actionableListingsCount} necesitan acción
                </button>
                <button
                  className="bot-filter-chip"
                  data-tone="completed"
                  onClick={() => jumpToListingFilter('in_stock')}
                  type="button"
                >
                  {overview.inStockListingsCount} en stock
                </button>
                <button
                  className="bot-filter-chip"
                  data-tone="cancelled"
                  onClick={() => jumpToListingFilter('out_of_stock')}
                  type="button"
                >
                  {overview.outOfStockListingsCount} agotados
                </button>
                <button
                  className="bot-filter-chip"
                  onClick={() => jumpToListingFilter('all')}
                  type="button"
                >
                  Ver todos ({listings.items.length})
                </button>
              </div>
              <span className="kpi-note">
                Pulsa una categoría para filtrar los anuncios abajo
              </span>
            </div>
          ) : null}

          {stageTab === 'alerts' ? (
            <div className="bot-stage-row">
              <p className="bot-stage-copy">
                <strong>{alerts.length} alerta(s) abierta(s)</strong> ·{' '}
                {overview.inFlightCommandsCount} orden(es) remota(s) esperando
                confirmación en el próximo pulso.
              </p>
              <div className="bot-card-actions">
                {canControl && alerts.length > 0 ? (
                  <button
                    className="secondary-button"
                    disabled={busy !== ''}
                    onClick={() =>
                      void send(
                        { type: 'RESOLVE_ALL_ALERTS' },
                        'Se solicitó resolver todas las alertas abiertas.',
                      )
                    }
                    type="button"
                  >
                    Resolver todas las alertas
                  </button>
                ) : null}
                <button
                  className="secondary-button"
                  onClick={() => setTrayTab('commands')}
                  type="button"
                >
                  Ver historial de comandos ({instance.commands.length})
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Lower Card: Unified Zero-Scroll Operational Tray */}
      <section
        aria-label="Bandeja operativa del Bot Marketplace"
        className="bot-tray-card"
      >
        <div className="bot-tray-header">
          <div
            aria-label="Secciones del bot"
            className="bot-segmented"
            role="tablist"
          >
            <button
              aria-selected={trayTab === 'queue'}
              className="bot-segment-btn"
              data-active={trayTab === 'queue' ? 'true' : undefined}
              onClick={() => setTrayTab('queue')}
              role="tab"
              type="button"
            >
              Cola y Calendario ({queue.upcoming.length})
            </button>
            <button
              aria-selected={trayTab === 'listings'}
              className="bot-segment-btn"
              data-active={trayTab === 'listings' ? 'true' : undefined}
              onClick={() => setTrayTab('listings')}
              role="tab"
              type="button"
            >
              Anuncios ({listings.items.length})
            </button>
            <button
              aria-selected={trayTab === 'leads'}
              className="bot-segment-btn"
              data-active={trayTab === 'leads' ? 'true' : undefined}
              onClick={() => setTrayTab('leads')}
              role="tab"
              type="button"
            >
              Leads y Chats ({leads.awaitingReply})
            </button>
            <button
              aria-selected={trayTab === 'alerts'}
              className="bot-segment-btn"
              data-active={trayTab === 'alerts' ? 'true' : undefined}
              onClick={() => setTrayTab('alerts')}
              role="tab"
              type="button"
            >
              Alertas ({alerts.length})
            </button>
            <button
              aria-selected={trayTab === 'commands'}
              className="bot-segment-btn"
              data-active={trayTab === 'commands' ? 'true' : undefined}
              onClick={() => setTrayTab('commands')}
              role="tab"
              type="button"
            >
              Comandos ({instance.commands.length})
            </button>
          </div>
        </div>

        {/* TRAY 1: QUEUE & CALENDAR */}
        {trayTab === 'queue' ? (
          <div className="bot-tray-panel" role="tabpanel">
            {queue.upcoming.length === 0 ? (
              <p className="bot-empty-copy">
                No hay publicaciones próximas en la cola del calendario.
              </p>
            ) : (
              <>
                <div className="bot-tray-toolbar">
                  <div className="bot-tray-filters">
                    {queueAccounts.length > 1 ? (
                      <div
                        aria-label="Filtrar cola por cuenta"
                        className="bot-segmented"
                        role="group"
                      >
                        <button
                          aria-pressed={queueAccount === ''}
                          className="bot-segment-btn"
                          data-accent="true"
                          data-active={queueAccount === '' ? 'true' : undefined}
                          onClick={() => setQueueAccount('')}
                          type="button"
                        >
                          Todas
                        </button>
                        {queueAccounts.map((account) => (
                          <button
                            aria-pressed={queueAccount === account}
                            className="bot-segment-btn"
                            data-accent="true"
                            data-active={
                              queueAccount === account ? 'true' : undefined
                            }
                            key={account}
                            onClick={() => setQueueAccount(account)}
                            type="button"
                          >
                            {account}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div
                      aria-label="Filtrar cola por estado"
                      className="bot-segmented"
                      role="group"
                    >
                      {queueStatusFilterOptions.map((option) => (
                        <button
                          aria-pressed={queueStatus === option.id}
                          className="bot-segment-btn"
                          data-active={
                            queueStatus === option.id ? 'true' : undefined
                          }
                          key={option.id}
                          onClick={() => setQueueStatus(option.id)}
                          type="button"
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bot-tray-meta">
                    <span>
                      Mostrando {filteredQueue.length} de{' '}
                      {queue.upcoming.length}
                    </span>
                    {queueFilterActive ? (
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setQueueAccount('');
                          setQueueStatus('all');
                        }}
                        type="button"
                      >
                        Limpiar filtros
                      </button>
                    ) : null}
                    {canControl && overview.unapprovedQueueIds.length > 0 ? (
                      <button
                        className="primary-button"
                        disabled={busy !== ''}
                        onClick={() =>
                          void send(
                            {
                              ids: overview.unapprovedQueueIds,
                              type: 'APPROVE_QUEUE_ITEMS',
                            },
                            'Se solicitó aprobar las publicaciones propuestas en la cola.',
                          )
                        }
                        type="button"
                      >
                        Aprobar propuestas ({overview.unapprovedQueueIds.length}
                        )
                      </button>
                    ) : null}
                  </div>
                </div>

                {filteredQueue.length === 0 ? (
                  <p className="bot-empty-copy">
                    Ninguna publicación coincide con los filtros de la cola.
                  </p>
                ) : (
                  <div className="bot-entity-grid">
                    {filteredQueue.map((item) => {
                      const rowPending = inFlight.queueItemIds.has(item.id);
                      return (
                        <article className="bot-entity-card" key={item.id}>
                          <div className="bot-card-top">
                            <div className="bot-card-heading">
                              <span className="bot-code-pill">
                                {formatBotLocalTime(item.scheduledAt)}
                              </span>
                              <strong>{item.name}</strong>
                            </div>
                            <span
                              className="status-badge"
                              data-tone={resolveQueueStatusTone(item)}
                            >
                              {queueStatusLabels[item.status] ?? item.status}
                            </span>
                          </div>

                          <div className="bot-card-meta">
                            <span>{item.account}</span>
                            {item.detail ? <span>· {item.detail}</span> : null}
                          </div>

                          {canControl ? (
                            <div className="bot-card-footer">
                              {rowPending ? (
                                <span className="bot-inflight-label">
                                  Orden en cola
                                </span>
                              ) : (
                                <div className="bot-card-actions">
                                  {!item.approved &&
                                  item.status === 'planned' ? (
                                    <button
                                      className="table-action"
                                      data-emphasis="primary"
                                      disabled={busy !== ''}
                                      onClick={() =>
                                        void send(
                                          {
                                            action: 'approve',
                                            id: item.id,
                                            type: 'QUEUE_ITEM_ACTION',
                                          },
                                          'Se solicitó aprobar el ítem de la cola.',
                                        )
                                      }
                                      type="button"
                                    >
                                      Aprobar
                                    </button>
                                  ) : null}
                                  {item.status === 'failed' ||
                                  item.status === 'blocked' ? (
                                    <button
                                      className="table-action"
                                      data-emphasis="primary"
                                      disabled={busy !== ''}
                                      onClick={() =>
                                        void send(
                                          {
                                            action: 'retry',
                                            id: item.id,
                                            type: 'QUEUE_ITEM_ACTION',
                                          },
                                          'Se solicitó reintentar el ítem de la cola.',
                                        )
                                      }
                                      type="button"
                                    >
                                      Reintentar
                                    </button>
                                  ) : null}
                                  {canMoveQueueItem(item) ? (
                                    <QueueItemTimeControls
                                      busy={busy !== ''}
                                      item={item}
                                      onSend={send}
                                    />
                                  ) : null}
                                  {item.status !== 'published' &&
                                  item.status !== 'cancelled' &&
                                  item.status !== 'running' ? (
                                    <button
                                      className="table-action"
                                      data-emphasis="danger"
                                      disabled={busy !== ''}
                                      onClick={() =>
                                        void send(
                                          {
                                            action: 'cancel',
                                            id: item.id,
                                            type: 'QUEUE_ITEM_ACTION',
                                          },
                                          'Se solicitó cancelar el ítem de la cola.',
                                        )
                                      }
                                      type="button"
                                    >
                                      Cancelar
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}

        {/* TRAY 2: LISTINGS & RECOMMENDATIONS */}
        {trayTab === 'listings' ? (
          <div className="bot-tray-panel" role="tabpanel">
            {listings.items.length === 0 ? (
              <p className="bot-empty-copy">
                Todavía no hay anuncios rastreados en esta instancia.
              </p>
            ) : (
              <>
                <div className="bot-tray-toolbar">
                  <div className="bot-tray-filters">
                    <input
                      aria-label="Buscar anuncio"
                      className="bot-search-input"
                      onChange={(event) => setListingQuery(event.target.value)}
                      placeholder="Buscar anuncio, cuenta o recomendación…"
                      type="search"
                      value={listingQuery}
                    />

                    <div
                      aria-label="Filtrar anuncios por estado"
                      className="bot-segmented"
                      role="group"
                    >
                      {listingViewOptions.map((option) => (
                        <button
                          aria-pressed={listingView === option.id}
                          className="bot-segment-btn"
                          data-accent="true"
                          data-active={
                            listingView === option.id ? 'true' : undefined
                          }
                          key={option.id}
                          onClick={() => setListingView(option.id)}
                          type="button"
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>

                    {listingAccounts.length > 1 ? (
                      <div
                        aria-label="Filtrar anuncios por cuenta"
                        className="bot-segmented"
                        role="group"
                      >
                        <button
                          aria-pressed={listingAccount === ''}
                          className="bot-segment-btn"
                          data-active={
                            listingAccount === '' ? 'true' : undefined
                          }
                          onClick={() => setListingAccount('')}
                          type="button"
                        >
                          Todas
                        </button>
                        {listingAccounts.map((account) => (
                          <button
                            aria-pressed={listingAccount === account}
                            className="bot-segment-btn"
                            data-active={
                              listingAccount === account ? 'true' : undefined
                            }
                            key={account}
                            onClick={() => setListingAccount(account)}
                            type="button"
                          >
                            {account}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="bot-tray-meta">
                    <span>
                      Mostrando {filteredListings.length} de{' '}
                      {listings.items.length}
                    </span>
                    {listingFilterActive ? (
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setListingAccount('');
                          setListingQuery('');
                          setListingView('all');
                        }}
                        type="button"
                      >
                        Limpiar filtros
                      </button>
                    ) : null}
                  </div>
                </div>

                {filteredListings.length === 0 ? (
                  <p className="bot-empty-copy">
                    Ningún anuncio coincide con los filtros seleccionados.
                  </p>
                ) : (
                  <div className="bot-entity-grid">
                    {filteredListings.map((listing) => {
                      const availableActions =
                        getAvailableListingActions(listing);
                      const rowPending = inFlight.listingKeys.has(listing.key);
                      const pendingActionId = listing.pendingActionId ?? null;
                      const cancelQueued =
                        pendingActionId !== null &&
                        inFlight.cancelListingActionIds.has(pendingActionId);
                      const emptyLabel = getListingActionsEmptyLabel(listing);

                      return (
                        <article className="bot-entity-card" key={listing.key}>
                          <div className="bot-card-top">
                            <div className="bot-card-heading">
                              <strong>{listing.title}</strong>
                              <span className="bot-card-submeta">
                                {listing.account} · Estado:{' '}
                                {formatListingStatus(listing.status)}
                                {listing.ageDays !== null
                                  ? ` · ${String(listing.ageDays)}d`
                                  : ''}
                                {listing.listedOn
                                  ? ` · ${listing.listedOn}`
                                  : ''}
                              </span>
                            </div>
                            <span
                              className="status-badge"
                              data-tone={
                                listing.recommendation === 'keep'
                                  ? 'completed'
                                  : 'warning'
                              }
                            >
                              {listing.recommendationLabel ||
                                listing.recommendation}
                            </span>
                          </div>

                          <div className="bot-listing-stats">
                            <span className="bot-card-meta">
                              {listing.recommendationReason ||
                                'Sin observaciones'}
                            </span>
                            <div className="bot-listing-numbers">
                              <span>{listing.clicks14d ?? 0} clics</span>
                              <strong>{listing.leads14d ?? 0} leads</strong>
                            </div>
                          </div>

                          {listing.pendingAction ? (
                            <p className="bot-inflight-label">
                              Acción en cola:{' '}
                              <strong>{listing.pendingAction}</strong>
                            </p>
                          ) : null}

                          {canControl ? (
                            <div className="bot-card-footer">
                              {rowPending ? (
                                <span className="bot-inflight-label">
                                  Orden en cola
                                </span>
                              ) : listing.pendingAction &&
                                pendingActionId !== null ? (
                                cancelQueued ? (
                                  <span className="bot-inflight-label">
                                    Cancelación en cola
                                  </span>
                                ) : (
                                  <button
                                    className="table-action"
                                    data-emphasis="danger"
                                    disabled={busy !== ''}
                                    onClick={() =>
                                      void send(
                                        {
                                          id: pendingActionId,
                                          type: 'CANCEL_LISTING_ACTION',
                                        },
                                        `Se solicitó cancelar la acción en cola para ${listing.title}.`,
                                      )
                                    }
                                    type="button"
                                  >
                                    Cancelar acción
                                  </button>
                                )
                              ) : availableActions.length === 0 ? (
                                <span className="bot-empty-action">
                                  {emptyLabel}
                                </span>
                              ) : (
                                <div className="bot-card-actions">
                                  {availableActions.map((action, index) => (
                                    <button
                                      className="table-action"
                                      data-emphasis={
                                        index === 0 &&
                                        listing.recommendation !== 'keep'
                                          ? 'primary'
                                          : action === 'delete'
                                            ? 'danger'
                                            : undefined
                                      }
                                      disabled={busy !== ''}
                                      key={action}
                                      onClick={() =>
                                        void send(
                                          {
                                            action,
                                            key: listing.key,
                                            type: 'LISTING_ACTION',
                                          },
                                          `Se encoló "${listingActionLabels[action]}" para ${listing.title}.`,
                                        )
                                      }
                                      type="button"
                                    >
                                      {listingActionLabels[action]}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}

        {/* TRAY 3: LEADS & PRODUCT CONVERSION */}
        {trayTab === 'leads' ? (
          <div className="bot-tray-panel" role="tabpanel">
            <div className="bot-tray-toolbar">
              <div
                aria-label="Subsecciones de leads"
                className="bot-segmented"
                role="tablist"
              >
                <button
                  aria-selected={leadsSubtab === 'chats'}
                  className="bot-segment-btn"
                  data-active={leadsSubtab === 'chats' ? 'true' : undefined}
                  onClick={() => setLeadsSubtab('chats')}
                  role="tab"
                  type="button"
                >
                  Chats sin responder ({leads.unanswered.length})
                </button>
                <button
                  aria-selected={leadsSubtab === 'conversion'}
                  className="bot-segment-btn"
                  data-active={
                    leadsSubtab === 'conversion' ? 'true' : undefined
                  }
                  onClick={() => setLeadsSubtab('conversion')}
                  role="tab"
                  type="button"
                >
                  Conversión por producto ({leads.products.length})
                </button>
              </div>

              <div className="bot-tray-meta">
                <span>
                  14 días: <strong>{leads.total14d}</strong> interesados ·{' '}
                  <strong>{leads.unansweredRecent}</strong> urgentes (3d)
                </span>
              </div>
            </div>

            {leadsSubtab === 'chats' ? (
              leads.unanswered.length === 0 ? (
                <p className="bot-empty-copy">
                  No hay conversaciones pendientes de respuesta en este momento.
                </p>
              ) : (
                <div className="bot-entity-grid">
                  {leads.unanswered.map((thread, index) => (
                    <article
                      className="bot-entity-card"
                      key={`${thread.account}-${thread.title}-${String(index)}`}
                    >
                      <div className="bot-card-top">
                        <strong>{thread.label || 'Comprador'}</strong>
                        <span
                          className="status-badge"
                          data-tone={
                            thread.neverAnswered ? 'cancelled' : 'warning'
                          }
                        >
                          {thread.neverAnswered
                            ? 'Nunca respondido'
                            : 'Por responder'}
                        </span>
                      </div>
                      <p className="bot-lead-title">{thread.title || '—'}</p>
                      <div className="bot-card-meta">
                        <span>{thread.account || '—'}</span>
                        <span>· Inicio: {thread.startedOn || '—'}</span>
                        <span>
                          · Última actividad:{' '}
                          {thread.lastActivity || 'Reciente'}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )
            ) : leads.products.length === 0 ? (
              <p className="bot-empty-copy">
                Todavía no hay métricas de conversión por producto.
              </p>
            ) : (
              <div className="bot-entity-grid">
                {leads.products.map((product) => {
                  const rate = product.leadsPer100Clicks;
                  const ratioPct =
                    rate !== null
                      ? Math.max(
                          6,
                          Math.round((rate / maxConversionRate) * 100),
                        )
                      : 0;
                  return (
                    <article
                      className="bot-entity-card"
                      key={product.familyKey}
                    >
                      <div className="bot-card-top">
                        <div className="bot-card-heading">
                          <strong>{product.label}</strong>
                          {product.focus ? (
                            <span
                              className="status-badge"
                              data-tone="completed"
                            >
                              Enfoque
                            </span>
                          ) : null}
                        </div>
                        <strong className="bot-conversion-figure">
                          {rate !== null ? `${String(rate)} %` : '—'}
                        </strong>
                      </div>

                      {rate !== null ? (
                        <div className="bot-inline-bar" aria-hidden="true">
                          <span
                            data-tone={product.focus ? 'accent' : 'secondary'}
                            style={{ width: `${String(ratioPct)}%` }}
                          />
                        </div>
                      ) : null}

                      <div className="bot-card-meta">
                        <span>{product.activeListings} activos</span>
                        <span>· {product.clicks14d} clics (14d)</span>
                        <span>· {product.leads14d} leads (14d)</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* TRAY 4: OPEN ALERTS */}
        {trayTab === 'alerts' ? (
          <div className="bot-tray-panel" role="tabpanel">
            {alerts.length === 0 ? (
              <p className="bot-empty-copy">
                Sin alertas abiertas en esta instancia.
              </p>
            ) : (
              <>
                {canControl ? (
                  <div className="bot-tray-toolbar">
                    <span className="bot-tray-meta">
                      {alerts.length} alerta(s) requieren revisión
                    </span>
                    <button
                      className="secondary-button"
                      disabled={busy !== ''}
                      onClick={() =>
                        void send(
                          { type: 'RESOLVE_ALL_ALERTS' },
                          'Se solicitó resolver todas las alertas abiertas.',
                        )
                      }
                      type="button"
                    >
                      Resolver todas las alertas
                    </button>
                  </div>
                ) : null}

                <div className="bot-list-stack">
                  {alerts.map((alert) => (
                    <article className="bot-list-card" key={alert.id}>
                      <div className="bot-list-body">
                        <div className="bot-card-heading">
                          <span
                            className="status-badge"
                            data-tone={
                              alert.severity === 'critical' ||
                              alert.severity === 'error'
                                ? 'cancelled'
                                : 'warning'
                            }
                          >
                            {alert.severity}
                          </span>
                          {alert.code ? (
                            <span className="bot-code-pill">{alert.code}</span>
                          ) : null}
                          <span className="bot-card-submeta">
                            {alert.account || 'General'} ·{' '}
                            {formatDate(alert.createdAt)}
                          </span>
                        </div>
                        <strong>{alert.message}</strong>
                      </div>
                      {canControl ? (
                        <button
                          className="table-action"
                          disabled={busy !== ''}
                          onClick={() =>
                            void send(
                              { id: alert.id, type: 'RESOLVE_ALERT' },
                              'Se solicitó resolver la alerta.',
                            )
                          }
                          type="button"
                        >
                          Resolver
                        </button>
                      ) : null}
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* TRAY 5: REMOTE COMMAND HISTORY */}
        {trayTab === 'commands' ? (
          <div className="bot-tray-panel" role="tabpanel">
            {instance.commands.length === 0 ? (
              <p className="bot-empty-copy">
                Todavía no se han enviado comandos remotos a esta instancia.
              </p>
            ) : (
              <div className="bot-list-stack">
                {instance.commands.map((cmd) => (
                  <article className="bot-list-card" key={cmd.id}>
                    <div className="bot-list-body">
                      <div className="bot-card-heading">
                        <strong>{commandLabels[cmd.type]}</strong>
                        <span
                          className="status-badge"
                          data-tone={commandStatusTones[cmd.status]}
                        >
                          {commandStatusLabels[cmd.status]}
                        </span>
                      </div>
                      <span className="bot-card-meta">
                        {cmd.resultDetail ??
                          (cmd.status === 'PENDING'
                            ? 'Se ejecutará en el próximo pulso del bot'
                            : cmd.status === 'DISPATCHED'
                              ? 'Entregado al bot · esperando confirmación'
                              : '—')}{' '}
                        · {cmd.createdByName || '—'} (
                        {formatDate(cmd.createdAt)})
                      </span>
                    </div>
                    {canControl && cmd.status === 'PENDING' ? (
                      <button
                        className="table-action"
                        data-emphasis="danger"
                        disabled={busy !== ''}
                        onClick={() => void onCancelCommand(cmd.id)}
                        type="button"
                      >
                        Cancelar
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </section>
    </>
  );
}
