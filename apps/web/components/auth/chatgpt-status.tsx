'use client';

import type { ChatGptConnection } from '@sgi/contracts';
import { useEffect, useState } from 'react';

import { chatGptApi } from '@/lib/http/chatgpt-api';
import { useAuth } from '@/providers/auth-provider';

export function ChatGptStatus() {
  const { getCsrfToken } = useAuth();
  const [connection, setConnection] = useState<ChatGptConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [revokedId, setRevokedId] = useState<string | null>(null);
  useEffect(() => {
    let revision = 0;
    let timeout: number | undefined;
    function refresh() {
      const current = ++revision;
      window.clearTimeout(timeout);
      void chatGptApi
        .status()
        .then(({ connection: next }) => {
          if (current !== revision) return;
          setConnection(next);
          setMessage(revokedId && !next ? 'Acceso de ChatGPT revocado.' : '');
          if (next)
            timeout = window.setTimeout(
              refresh,
              Math.max(1000, Date.parse(next.expiresAt) - Date.now() + 500),
            );
        })
        .catch(() => {
          if (current === revision)
            setMessage(
              'No se pudo verificar el acceso de ChatGPT. Recargá la página para volver a intentar.',
            );
        });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      revision++;
      window.clearTimeout(timeout);
      window.removeEventListener('focus', refresh);
    };
  }, [revokedId]);

  async function revoke(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await chatGptApi.revoke(id, await getCsrfToken());
      setConnection(null);
      setRevokedId(id);
    } catch {
      setMessage('No se pudo confirmar la revocación. Volvé a intentarlo.');
    } finally {
      setBusy(false);
    }
  }

  if (!connection && !message) return null;
  return (
    <section className="detail-section">
      <h2>ChatGPT</h2>
      {connection ? (
        <>
          <p>
            {connection.phase === 'pending'
              ? 'Autorización pendiente de conexión'
              : 'Lectura de productos disponibles'}{' '}
            hasta las{' '}
            {new Intl.DateTimeFormat('es-NI', {
              timeZone: 'America/Managua',
              timeStyle: 'medium',
            }).format(new Date(connection.expiresAt))}
            .
          </p>
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() => void revoke(connection.id)}
            type="button"
          >
            {busy ? 'Revocando…' : 'Revocar acceso de ChatGPT'}
          </button>
        </>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
