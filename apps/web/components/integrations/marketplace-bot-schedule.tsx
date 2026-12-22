'use client';

import type {
  MarketplaceBotCommandPayload,
  MarketplaceBotQueueItem,
  MarketplaceBotSchedule,
} from '@sgi/contracts';
import { useState } from 'react';

import {
  botDayLabels,
  buildScheduleCommand,
  describeSchedule,
  formatBotLocalTime,
  isValidMoveValue,
  slotsPerDay,
  toLocalInputValue,
  type ScheduleDraft,
} from '@/lib/integrations/marketplace-bot-schedule';

const dayChipLetters = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;

type Send = (
  command: MarketplaceBotCommandPayload,
  successMessage: string,
) => Promise<boolean>;

function draftFrom(schedule: MarketplaceBotSchedule): ScheduleDraft {
  return {
    activeDays: schedule.activeDays,
    endTime: schedule.endTime,
    intervalMinutes: String(schedule.intervalMinutes),
    maxPerDay: String(schedule.maxPerDay),
    regenerate: false,
    startTime: schedule.startTime,
  };
}

/**
 * Publishing window of the bot. Sellers see it; administrators can change it.
 * Times are the bot computer's clock (Nicaragua).
 */
export function BotSchedulePanel({
  busy,
  canControl,
  pendingSchedule = false,
  schedule,
  onSend,
}: {
  busy: boolean;
  canControl: boolean;
  pendingSchedule?: boolean;
  schedule: MarketplaceBotSchedule | null;
  onSend: Send;
}) {
  // The draft exists only while editing; otherwise the panel shows what the
  // bot reported in its last pulse.
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const [formError, setFormError] = useState('');
  const editing = draft !== null;

  if (!schedule) {
    return (
      <section className="bot-schedule-card">
        <div className="bot-schedule-header">
          <h2>Horario de publicación</h2>
        </div>
        <p className="bot-empty-copy">
          Esta versión del bot todavía no informa su horario. Se mostrará aquí
          cuando el bot se actualice.
        </p>
      </section>
    );
  }

  const preview = draft ? buildScheduleCommand(draft) : null;
  const fits =
    preview?.ok && preview.command.type === 'SET_SCHEDULE'
      ? slotsPerDay(preview.command)
      : null;

  async function submit() {
    if (!draft) return;
    const result = buildScheduleCommand(draft);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    if (
      draft.regenerate &&
      !window.confirm(
        'Se borrarán las publicaciones futuras del calendario (también las aprobadas) y el bot armará otras con el nuevo horario. Quedarán por aprobar. ¿Continuar?',
      )
    ) {
      return;
    }
    setFormError('');
    const queued = await onSend(
      result.command,
      draft.regenerate
        ? 'Se envió el nuevo horario; el bot rehará el calendario.'
        : 'Se envió el nuevo horario al bot.',
    );
    if (queued) {
      setDraft(null);
    }
  }

  function toggleDay(day: number) {
    setDraft((current) =>
      current
        ? {
            ...current,
            activeDays: current.activeDays.includes(day)
              ? current.activeDays.filter((value) => value !== day)
              : [...current.activeDays, day],
          }
        : current,
    );
  }

  return (
    <section className="bot-schedule-card">
      <div className="bot-schedule-header">
        <h2>Horario de publicación</h2>
        {canControl && !editing ? (
          <button
            className="bot-inline-action"
            disabled={busy || pendingSchedule}
            onClick={() => setDraft(draftFrom(schedule))}
            type="button"
          >
            Cambiar horario
          </button>
        ) : null}
      </div>

      {pendingSchedule && !editing ? (
        <p className="form-feedback" data-tone="info" role="status">
          Hay un cambio de horario en cola; se reflejará aquí en el próximo
          pulso del bot (hasta 10 minutos en horario, una hora fuera de él).
        </p>
      ) : null}

      {!draft ? (
        <div className="bot-schedule-read">
          <div className="bot-day-strip" aria-hidden="true">
            {dayChipLetters.map((letter, day) => (
              <span
                className="bot-day-chip"
                data-active={
                  schedule.activeDays.includes(day) ? 'true' : undefined
                }
                key={botDayLabels[day]}
              >
                {letter}
              </span>
            ))}
          </div>

          <p className="bot-schedule-window">{describeSchedule(schedule)}</p>

          <dl className="bot-schedule-meta">
            <div>
              <dt>Máximo por día</dt>
              <dd>{schedule.maxPerDay} publicaciones</dd>
            </div>
            <div>
              <dt>Separación mínima</dt>
              <dd>{schedule.intervalMinutes} minutos</dd>
            </div>
            <div>
              <dt>Reloj del bot</dt>
              <dd>
                {schedule.botTime ? formatBotLocalTime(schedule.botTime) : '—'}
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <form
          className="bot-schedule-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset className="schedule-days bot-schedule-days">
            <legend>Días en que publica</legend>
            {botDayLabels.map((label, day) => {
              const checked = draft.activeDays.includes(day);
              return (
                <label
                  className="bot-day-toggle"
                  data-active={checked ? 'true' : undefined}
                  key={label}
                >
                  <input
                    checked={checked}
                    onChange={() => toggleDay(day)}
                    type="checkbox"
                  />
                  <span>{label.slice(0, 3)}</span>
                </label>
              );
            })}
          </fieldset>

          <div className="bot-schedule-inputs">
            <label className="form-field">
              <span>Desde (hora de Nicaragua)</span>
              <input
                onChange={(event) =>
                  setDraft({ ...draft, startTime: event.target.value })
                }
                required
                type="time"
                value={draft.startTime}
              />
            </label>
            <label className="form-field">
              <span>Hasta</span>
              <input
                onChange={(event) =>
                  setDraft({ ...draft, endTime: event.target.value })
                }
                required
                type="time"
                value={draft.endTime}
              />
            </label>
            <label className="form-field">
              <span>Máximo por día</span>
              <input
                inputMode="numeric"
                max={20}
                min={1}
                onChange={(event) =>
                  setDraft({ ...draft, maxPerDay: event.target.value })
                }
                required
                type="number"
                value={draft.maxPerDay}
              />
            </label>
            <label className="form-field">
              <span>Separación mínima (minutos)</span>
              <input
                inputMode="numeric"
                max={1440}
                min={30}
                onChange={(event) =>
                  setDraft({ ...draft, intervalMinutes: event.target.value })
                }
                required
                step={15}
                type="number"
                value={draft.intervalMinutes}
              />
            </label>
          </div>

          {fits !== null ? (
            <p className="bot-schedule-hint">
              Con este horario caben hasta {fits}{' '}
              {fits === 1 ? 'publicación' : 'publicaciones'} por día.
            </p>
          ) : null}

          <label className="checkbox-field bot-schedule-regen">
            <input
              checked={draft.regenerate}
              onChange={(event) =>
                setDraft({ ...draft, regenerate: event.target.checked })
              }
              type="checkbox"
            />
            Rehacer el calendario con el nuevo horario (las publicaciones
            futuras se reemplazan y quedan por aprobar)
          </label>

          {formError ? <p role="alert">{formError}</p> : null}

          <div className="bot-card-actions">
            <button className="primary-button" disabled={busy} type="submit">
              Guardar horario
            </button>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setFormError('');
              }}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Move one pending post to another date and time, or publish it now. */
export function QueueItemTimeControls({
  busy,
  item,
  onSend,
}: {
  busy: boolean;
  item: MarketplaceBotQueueItem;
  onSend: Send;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(toLocalInputValue(item.scheduledAt));

  if (!open) {
    return (
      <>
        <button
          className="table-action"
          disabled={busy}
          onClick={() => {
            setValue(toLocalInputValue(item.scheduledAt));
            setOpen(true);
          }}
          type="button"
        >
          Mover
        </button>
        <button
          className="table-action"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                `¿Publicar «${item.name}» ahora? El bot respeta el horario y los límites de seguridad de la cuenta.`,
              )
            ) {
              void onSend(
                {
                  action: 'publish_now',
                  id: item.id,
                  type: 'QUEUE_ITEM_ACTION',
                },
                'Se pidió publicar ahora; el bot lo hará en cuanto el horario y los límites lo permitan.',
              );
            }
          }}
          type="button"
        >
          Publicar ya
        </button>
      </>
    );
  }

  const changed = value !== toLocalInputValue(item.scheduledAt);
  return (
    <span className="queue-move">
      <input
        aria-label={`Nueva fecha y hora para ${item.name} (hora de Nicaragua)`}
        onChange={(event) => setValue(event.target.value)}
        type="datetime-local"
        value={value}
      />
      <button
        className="table-action"
        disabled={busy || !changed || !isValidMoveValue(value)}
        onClick={() => {
          void onSend(
            {
              action: 'move',
              id: item.id,
              scheduledAt: value,
              type: 'QUEUE_ITEM_ACTION',
            },
            `Se pidió mover «${item.name}» al ${formatBotLocalTime(value)}.`,
          ).then((queued) => {
            if (queued) setOpen(false);
          });
        }}
        type="button"
      >
        Guardar
      </button>
      <button
        className="table-action"
        disabled={busy}
        onClick={() => setOpen(false)}
        type="button"
      >
        Cerrar
      </button>
    </span>
  );
}
