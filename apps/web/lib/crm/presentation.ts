import type {
  CrmFollowUpStatus,
  CrmInteractionDirection,
  CrmInteractionKind,
  CrmPipelineOutcome,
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

const interactionKindLabels: Record<CrmInteractionKind, string> = {
  CALL: 'Llamada',
  EMAIL: 'Correo',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  IN_PERSON: 'En persona',
  MARKETPLACE: 'Marketplace',
  NOTE: 'Nota interna',
  TIKTOK: 'TikTok',
  WHATSAPP: 'WhatsApp',
};

export function interactionKindLabel(kind: CrmInteractionKind): string {
  return interactionKindLabels[kind];
}

export function directionLabel(direction: CrmInteractionDirection): string {
  if (direction === 'INBOUND') return 'Recibida';
  if (direction === 'OUTBOUND') return 'Enviada';
  return 'Interna';
}

export function followUpStatusLabel(status: CrmFollowUpStatus): string {
  if (status === 'DONE') return 'Completado';
  if (status === 'CANCELLED') return 'Cancelado';
  return 'Pendiente';
}

/** Text always accompanies the tone. */
export function outcomeBadge(outcome: CrmPipelineOutcome): {
  label: string;
  tone: 'active' | 'cancelled' | 'completed';
} {
  if (outcome === 'WON') return { label: 'Ganada', tone: 'completed' };
  if (outcome === 'LOST') return { label: 'Perdida', tone: 'cancelled' };
  return { label: 'Abierta', tone: 'active' };
}

export function formatCrmMoney(value: string): string {
  return new Intl.NumberFormat('es-NI', {
    currency: 'NIO',
    style: 'currency',
  }).format(Number(value));
}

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
        return 'El registro cambió desde que lo abriste. Recarga la página y vuelve a intentarlo.';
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
      case 'CRM_CUSTOMER_HAS_OPEN_WORK':
        return 'Cierra sus oportunidades abiertas y completa o cancela sus seguimientos antes de archivarla.';
      case 'CRM_OPPORTUNITY_CLOSED':
        return 'La oportunidad ya está cerrada. Recarga para ver su estado.';
      case 'CRM_OPPORTUNITY_NOT_FOUND':
        return 'La oportunidad ya no existe.';
      case 'CRM_STAGE_INVALID':
        return 'La etapa no está disponible. Pide preparar el catálogo de etapas.';
      case 'CRM_FOLLOW_UP_CLOSED':
        return 'El seguimiento ya estaba cerrado. Recarga para ver su estado.';
      case 'CRM_FOLLOW_UP_NOT_FOUND':
        return 'El seguimiento ya no existe.';
      case 'CRM_INTERACTION_NOT_FOUND':
        return 'La interacción a corregir no pertenece a esta ficha.';
      case 'CRM_MONEY_PERMISSION_DENIED':
        return 'Registrar montos estimados exige acceso financiero.';
      default:
        break;
    }
    if (error.status === 401) return 'La sesión ya no es válida.';
    if (error.status === 403)
      return 'No tienes permiso para esta acción del CRM.';
    if (error.status === 400)
      return 'Revisa el nombre, los contactos y la longitud de los textos.';
  }
  return 'No fue posible guardar el cambio. No se reintentará automáticamente.';
}
