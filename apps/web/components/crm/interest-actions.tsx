'use client';

import type { CrmProductInterestView } from '@sgi/contracts';
import { useRef } from 'react';

import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmSalesApi } from '@/lib/http/crm-api';

type Transition = 'cancel' | 'fulfill' | 'notify';

const messages: Record<Transition, string> = {
  cancel: 'Producto anotado cancelado.',
  fulfill: 'Producto anotado marcado como atendido.',
  notify: 'Aviso al cliente registrado.',
};

/**
 * A person moves each open entry: told the customer, served them, or
 * dropped it. Retrying the same action replays it; another one is new.
 */
export function InterestActions({
  interest,
  onChanged,
}: Readonly<{
  interest: CrmProductInterestView;
  onChanged: (updated: CrmProductInterestView, message: string) => void;
}>) {
  const command = useCrmCommand();
  const last = useRef<Transition | null>(null);

  async function act(transition: Transition) {
    if (last.current !== transition) command.changed();
    last.current = transition;
    const updated = await command.run((csrf, key) =>
      crmSalesApi.transitionInterest(
        interest.id,
        transition,
        { expectedVersion: interest.version },
        csrf,
        key,
      ),
    );
    if (updated) onChanged(updated, messages[transition]);
  }

  if (interest.status !== 'ACTIVE' && interest.status !== 'NOTIFIED') {
    return null;
  }
  const subject = `${interest.product.name} de ${interest.customer.displayName}`;
  return (
    <div className="crm-inline-actions">
      <button
        aria-label={`Registrar aviso: ${subject}`}
        className="secondary-button"
        disabled={command.submitting}
        onClick={() => void act('notify')}
        type="button"
      >
        {interest.status === 'NOTIFIED' ? 'Avisar de nuevo' : 'Avisé'}
      </button>
      <button
        aria-label={`Marcar atendido: ${subject}`}
        className="secondary-button"
        disabled={command.submitting}
        onClick={() => void act('fulfill')}
        type="button"
      >
        Atendido
      </button>
      <button
        aria-label={`Cancelar: ${subject}`}
        className="secondary-button"
        disabled={command.submitting}
        onClick={() => void act('cancel')}
        type="button"
      >
        Cancelar
      </button>
      {command.error ? (
        <p className="inline-error" role="alert">
          {command.error}
        </p>
      ) : null}
    </div>
  );
}
