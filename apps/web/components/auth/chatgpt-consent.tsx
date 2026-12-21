'use client';

import {
  chatGptCallback,
  chatGptClientId,
  chatGptResourcePath,
  chatGptScope,
} from '@sgi/contracts';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { publicApiUrl } from '@/lib/environment';
import { chatGptApi } from '@/lib/http/chatgpt-api';
import { useAuth } from '@/providers/auth-provider';

const expected = [
  'client_id',
  'response_type',
  'redirect_uri',
  'state',
  'code_challenge',
  'code_challenge_method',
  'scope',
  'resource',
];

export function ChatGptConsent() {
  const search = useSearchParams();
  const { state, getCsrfToken } = useAuth();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [availableCatalog, setAvailableCatalog] = useState(false);
  // ChatGPT may send a language preference. Only the OAuth fields reach the API.
  const locales = search.getAll('ui_locales');
  const query = Object.fromEntries(
    expected.map((name) => [name, search.get(name) ?? '']),
  );
  const valid =
    search.size === expected.length + locales.length &&
    locales.length <= 1 &&
    locales.every(
      (value) =>
        value.length <= 128 &&
        /^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*(?: [a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*)*$/u.test(
          value,
        ),
    ) &&
    expected.every(
      (name) => search.getAll(name).length === 1 && search.get(name),
    ) &&
    query.client_id === chatGptClientId &&
    query.redirect_uri === chatGptCallback &&
    query.resource === publicApiUrl() + chatGptResourcePath &&
    query.response_type === 'code' &&
    query.scope === chatGptScope &&
    query.code_challenge_method === 'S256' &&
    /^[A-Za-z0-9_-]{43}$/u.test(query.code_challenge ?? '');

  useEffect(() => {
    let ignore = false;
    void chatGptApi
      .status()
      .then((result) => {
        if (!ignore) {
          setAvailableCatalog(result.availableCatalog === true);
          setEnabled(result.enabled);
        }
      })
      .catch(() => {
        if (!ignore) setEnabled(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function decide(approved: boolean) {
    if (!valid || !enabled || pending.current || state.kind !== 'authenticated')
      return;
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      const result = await chatGptApi.decide(
        query,
        approved,
        await getCsrfToken(),
        availableCatalog,
      );
      const target = new URL(result.redirectUrl);
      if (
        target.origin + target.pathname !== chatGptCallback ||
        target.username ||
        target.password ||
        target.hash ||
        target.searchParams.get('state') !== query.state ||
        target.searchParams.get('iss') !== publicApiUrl()
      )
        throw new Error('Invalid callback');
      window.location.replace(target.href);
    } catch {
      pending.current = false;
      setBusy(false);
      setError(true);
    }
  }

  if (state.kind !== 'authenticated' || enabled === null)
    return <p role="status">Verificando el acceso…</p>;
  if (
    !enabled ||
    !valid ||
    !state.session.permissions.includes('inventory.read')
  ) {
    return (
      <>
        <p role="alert">
          {!enabled
            ? 'La conexión con ChatGPT no está disponible.'
            : 'No se puede autorizar esta solicitud. Verificá tus permisos e iniciá una nueva conexión desde ChatGPT.'}
        </p>
        <Link href="/account">Volver a mi cuenta</Link>
      </>
    );
  }

  return (
    <div className="auth-form" aria-busy={busy}>
      <h2>Consultar productos disponibles</h2>
      {availableCatalog && (
        <p>
          <strong>Todo el catálogo disponible</strong>. ChatGPT podrá listar
          todos los productos activos con existencias, buscar por nombre o
          código y consultar cada variante. Cada página muestra hasta 25
          productos.
        </p>
      )}
      <p>
        Vas a compartir con ChatGPT los datos del catálogo que puede consultar{' '}
        <strong>{state.session.displayName}</strong>.
      </p>
      <ul>
        <li>Código y nombre del producto.</li>
        <li>Cantidad total disponible entre todas las bodegas.</li>
        <li>Precio de venta o un aviso si falta, varía o está en revisión.</li>
      </ul>
      <p>
        El acceso es de solo lectura. Los costos, ventas y clientes quedan
        fuera.
      </p>
      <p>
        La autorización dura hasta 10 minutos y reemplaza la conexión anterior.
        Podés revocarla en Mi cuenta o cerrar esta sesión del SGI.
      </p>
      <p>Continuá solo si iniciaste esta solicitud desde ChatGPT.</p>
      {error ? (
        <p role="alert">
          No se pudo completar la solicitud. Volvé a intentarlo desde ChatGPT.
        </p>
      ) : null}
      <button
        className="primary-button"
        disabled={busy}
        onClick={() => void decide(true)}
        type="button"
      >
        Permitir lectura por 10 minutos
      </button>
      <button
        className="secondary-button"
        disabled={busy}
        onClick={() => void decide(false)}
        type="button"
      >
        Rechazar
      </button>
    </div>
  );
}
