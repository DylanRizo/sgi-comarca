import type {
  CrmContactKind,
  CrmCustomerKind,
  CrmCustomerSummary,
  CrmDuplicateCandidate,
  CrmRelationship,
} from '@sgi/contracts';

import { ApiHttpError } from '@/lib/http/api-client';

const contactKindLabels: Record<CrmContactKind, string> = {
  EMAIL: 'Correo',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  OTHER: 'Otro',
  PHONE: 'Teléfono',
  TIKTOK: 'TikTok',
  WHATSAPP: 'WhatsApp',
};

export function contactKindLabel(kind: CrmContactKind): string {
  return contactKindLabels[kind];
}

export function customerKindLabel(kind: CrmCustomerKind): string {
  return kind === 'BUSINESS' ? 'Negocio' : 'Persona';
}

export function relationshipLabel(relationship: CrmRelationship): string {
  return relationship === 'CUSTOMER' ? 'Cliente' : 'Prospecto';
}

/** Tone and text always travel together: color is never the only signal. */
export function customerBadge(
  customer: Pick<CrmCustomerSummary, 'archived' | 'relationship'>,
): { label: string; tone: 'active' | 'cancelled' | 'completed' } {
  if (customer.archived) return { label: 'Archivada', tone: 'cancelled' };
  return customer.relationship === 'CUSTOMER'
    ? { label: 'Cliente', tone: 'completed' }
    : { label: 'Prospecto', tone: 'active' };
}

/** Stored in UTC, shown in the operating timezone. */
export function formatCrmDateTime(value: string): string {
  return new Intl.DateTimeFormat('es-NI', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Managua',
  }).format(new Date(value));
}

export function duplicateCandidates(
  error: unknown,
): readonly CrmDuplicateCandidate[] {
  if (!(error instanceof ApiHttpError)) return [];
  if (error.code !== 'CRM_POSSIBLE_DUPLICATE') return [];
  return error.details.filter(
    (value): value is CrmDuplicateCandidate =>
      typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'customerNumber' in value &&
      'displayName' in value,
  );
}

export function crmMutationError(error: unknown): string {
  if (error instanceof ApiHttpError) {
    switch (error.code) {
      case 'CRM_POSSIBLE_DUPLICATE':
        return 'Ya existe una ficha con alguno de estos contactos. Revísala antes de continuar.';
      case 'CRM_STALE_UPDATE':
        return 'La ficha cambió desde que la abriste. Recarga la página y vuelve a intentarlo.';
      case 'CRM_CUSTOMER_ARCHIVED':
        return 'La ficha está archivada. Restáurala antes de modificarla.';
      case 'CRM_CUSTOMER_NOT_ARCHIVED':
        return 'La ficha ya estaba activa.';
      case 'CRM_REFERENCE_INVALID':
        return 'El responsable o el canal elegido ya no está disponible.';
      case 'CRM_CONTACT_POINT_IMMUTABLE':
        return 'Un contacto guardado no cambia de valor: elimínalo y agrega uno nuevo.';
      case 'CRM_IDEMPOTENCY_KEY_REUSED':
        return 'La intención cambió durante el envío. Vuelve a intentarlo.';
      case 'CRM_REQUEST_INVALID':
        return 'Revisa el nombre, los contactos y la longitud de los textos.';
      case 'CRM_CONCURRENCY_CONFLICT':
        return 'Otra operación modificó la ficha al mismo tiempo. Vuelve a intentarlo.';
      default:
        break;
    }
    if (error.status === 401) return 'La sesión ya no es válida.';
    if (error.status === 403)
      return 'No tienes permiso para modificar fichas del CRM.';
    if (error.status === 400)
      return 'Revisa el nombre, los contactos y la longitud de los textos.';
  }
  return 'No fue posible guardar la ficha. No se reintentará automáticamente.';
}
