'use client';

import type { CrmSegmentView } from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { SegmentFormDialog } from '@/components/crm/segment-form-dialog';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import { segmentFilterLabels } from '@/lib/crm/presentation';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmInsightsApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

function SegmentCard({
  canExport,
  canManage,
  onArchived,
  onEdit,
  segment,
}: Readonly<{
  canExport: boolean;
  canManage: boolean;
  onArchived: (segment: CrmSegmentView) => void;
  onEdit: (segment: CrmSegmentView) => void;
  segment: CrmSegmentView;
}>) {
  const command = useCrmCommand();
  const [confirming, setConfirming] = useState(false);

  async function archive() {
    const archived = await command.run((csrf, key) =>
      crmInsightsApi.archiveSegment(
        segment.id,
        { expectedVersion: segment.version },
        csrf,
        key,
      ),
    );
    if (archived) onArchived(archived);
  }

  return (
    <li className="crm-follow-up crm-segment">
      <div>
        <strong>{segment.name}</strong>
        {segment.description ? (
          <span className="detail-label">{segment.description}</span>
        ) : null}
        <ul aria-label="Filtros" className="crm-segment-filters">
          {segmentFilterLabels(segment).map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
        <span className="detail-label">
          {segment.memberCount} {segment.memberCount === 1 ? 'ficha' : 'fichas'}{' '}
          ahora
        </span>
      </div>
      <div className="crm-inline-actions">
        <Link
          className="secondary-link"
          href={`/crm?segment=${segment.id}` as Route}
        >
          Ver fichas
        </Link>
        {canExport ? (
          <a
            aria-label={`Exportar CSV de ${segment.name}`}
            className="secondary-link"
            href={crmInsightsApi.exportHref(segment.id)}
          >
            Exportar CSV
          </a>
        ) : null}
        {canManage && !confirming ? (
          <>
            <button
              aria-label={`Editar ${segment.name}`}
              className="secondary-button"
              onClick={() => onEdit(segment)}
              type="button"
            >
              Editar
            </button>
            <button
              aria-label={`Archivar ${segment.name}`}
              className="link-button"
              onClick={() => setConfirming(true)}
              type="button"
            >
              Archivar
            </button>
          </>
        ) : null}
        {confirming ? (
          <>
            <span className="detail-label">
              Archivar es definitivo. ¿Continuar?
            </span>
            <button
              className="secondary-button"
              disabled={command.submitting}
              onClick={() => void archive()}
              type="button"
            >
              Sí, archivar
            </button>
            <button
              className="link-button"
              disabled={command.submitting}
              onClick={() => setConfirming(false)}
              type="button"
            >
              No
            </button>
          </>
        ) : null}
      </div>
      {command.error ? (
        <p className="inline-error" role="alert">
          {command.error}
        </p>
      ) : null}
    </li>
  );
}

/**
 * ADR-027 CRM-4: the team's saved segments. Members are recalculated on every
 * visit; exporting needs its own permission and is audited.
 */
export function SegmentsView() {
  const { refreshSession, state } = useAuth();
  const permissions =
    state.kind === 'authenticated' ? state.session.permissions : [];
  const canManage = permissions.includes('crm.manage');
  const canExport = permissions.includes('crm.export');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [segments, setSegments] = useState<readonly CrmSegmentView[] | null>(
    null,
  );
  const [editing, setEditing] = useState<CrmSegmentView | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmInsightsApi
        .segments({}, controller.signal)
        .then((loaded) => {
          setError(null);
          setSegments(loaded);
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
  }, [refreshSession, reload]);

  function refresh(message: string) {
    setEditing(null);
    setNotice(message);
    setReload((value) => value + 1);
  }

  const errorPresentation = error ? presentReadError(error) : null;

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Segmentos</h1>
          <p>
            Grupos de fichas guardados para todo el equipo. Se recalculan cada
            vez que se consultan.
          </p>
        </div>
        <div className="page-heading-actions">
          {segments ? (
            <span className="result-count">{segments.length} segmentos</span>
          ) : null}
          {canManage ? (
            <button
              className="primary-button"
              onClick={() => setEditing('new')}
              type="button"
            >
              Nuevo segmento
            </button>
          ) : null}
        </div>
      </header>

      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}

      {loading && !segments ? (
        <ReadState title="Cargando segmentos">
          <p>Consultando los segmentos del equipo…</p>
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
      ) : !segments || segments.length === 0 ? (
        <ReadState title="Sin segmentos">
          <p>
            {canManage
              ? 'Crea el primero con «Nuevo segmento».'
              : 'Todavía nadie guardó un segmento.'}
          </p>
        </ReadState>
      ) : (
        <ul className="crm-follow-up-list">
          {segments.map((segment) => (
            <SegmentCard
              canExport={canExport}
              canManage={canManage}
              key={segment.id}
              onArchived={(archived) =>
                refresh(`Segmento «${archived.name}» archivado.`)
              }
              onEdit={setEditing}
              segment={segment}
            />
          ))}
        </ul>
      )}

      {editing ? (
        <SegmentFormDialog
          onCancel={() => setEditing(null)}
          onSaved={(saved) =>
            refresh(
              `Segmento «${saved.name}» guardado con ${String(saved.memberCount)} ${saved.memberCount === 1 ? 'ficha' : 'fichas'}.`,
            )
          }
          {...(editing === 'new' ? {} : { segment: editing })}
        />
      ) : null}
    </main>
  );
}
