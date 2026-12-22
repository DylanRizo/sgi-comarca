import type {
  CrmSegmentView,
  CrmInterestKind,
  CrmInterestStatus,
  CrmSaleLinkSource,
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
        return 'Cierra sus oportunidades abiertas, completa o cancela sus seguimientos y cierra sus productos anotados antes de archivarla.';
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
      case 'CRM_SALE_LINKS_NOT_ACTIVE':
        return 'El vínculo entre el CRM y las ventas todavía no está activado.';
      case 'CRM_SALE_NOT_FOUND':
        return 'La venta ya no existe.';
      case 'CRM_SALE_NOT_LINKABLE':
        return 'Solo se vinculan ventas nuevas, registradas después de activar el CRM y no anuladas.';
      case 'CRM_SALE_ALREADY_LINKED':
        return 'La venta ya está vinculada a una ficha. Recarga para verla.';
      case 'CRM_SALE_LINK_NOT_FOUND':
        return 'La venta ya no tiene un vínculo activo. Recarga para verla.';
      case 'CRM_PRODUCT_NOT_FOUND':
        return 'El producto ya no existe o está inactivo.';
      case 'CRM_INTEREST_NOT_FOUND':
        return 'El producto anotado ya no existe.';
      case 'CRM_INTEREST_CLOSED':
        return 'Ese producto anotado ya está cerrado. Recarga para ver su estado.';
      case 'CRM_INTEREST_DUPLICATE':
        return 'La ficha ya tiene ese producto anotado y abierto.';
      case 'CRM_SEGMENT_NOT_FOUND':
        return 'El segmento ya no existe.';
      case 'CRM_SEGMENT_ARCHIVED':
        return 'El segmento está archivado. Crea uno nuevo si lo necesitas.';
      case 'CRM_SEGMENT_NAME_TAKEN':
        return 'Ya existe un segmento activo con ese nombre.';
      case 'CRM_SEGMENT_FILTER_FORBIDDEN':
        return 'Los filtros de compras exigen además acceso a ventas.';
      case 'CRM_EXPORT_TOO_LARGE':
        return 'El segmento supera las 5000 fichas exportables. Acótalo con más filtros.';
      case 'CRM_RANGE_INVALID':
        return 'Revisa las fechas: el inicio no puede ser posterior al final.';
      case 'CRM_RANGE_TOO_WIDE':
        return 'El rango supera los 366 días permitidos.';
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

const interestKindLabels: Record<CrmInterestKind, string> = {
  INTEREST: 'Interés',
  WAITLIST: 'Lista de espera',
};

export function interestKindLabel(kind: CrmInterestKind): string {
  return interestKindLabels[kind];
}

/** Tone and text always travel together. */
export function interestStatusBadge(status: CrmInterestStatus): {
  label: string;
  tone: 'active' | 'cancelled' | 'completed' | 'transit';
} {
  switch (status) {
    case 'NOTIFIED':
      return { label: 'Avisado', tone: 'transit' };
    case 'FULFILLED':
      return { label: 'Atendido', tone: 'completed' };
    case 'CANCELLED':
      return { label: 'Cancelado', tone: 'cancelled' };
    default:
      return { label: 'En espera', tone: 'active' };
  }
}

export function saleLinkSourceLabel(source: CrmSaleLinkSource): string {
  return source === 'SALE_CREATION'
    ? 'Al registrar la venta'
    : 'Vinculada después';
}

/** A `0`–`1` ratio as a percentage with one decimal; a dash when absent. */
export function formatCrmRatio(ratio: string | null): string {
  if (ratio === null) return '—';
  return `${new Intl.NumberFormat('es-NI', {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(Number(ratio) * 100)} %`;
}

/** Each saved filter as a short phrase, in the order the form shows them. */
export function segmentFilterLabels(segment: CrmSegmentView): string[] {
  const { filters, references } = segment;
  const labels: string[] = [];
  if (filters.relationship) {
    labels.push(
      filters.relationship === 'CUSTOMER' ? 'Solo clientes' : 'Solo prospectos',
    );
  }
  if (filters.channelIds) {
    const names = references.channels.map((channel) => channel.name);
    labels.push(
      `Canal: ${names.length > 0 ? names.join(', ') : 'canal retirado'}`,
    );
  }
  if (filters.ownerUserId) {
    labels.push(
      filters.ownerUserId === 'UNASSIGNED'
        ? 'Sin responsable'
        : `Responsable: ${references.owner?.displayName ?? 'usuario retirado'}`,
    );
  }
  if (filters.locality) labels.push(`Localidad: «${filters.locality}»`);
  if (filters.hasOpenOpportunity === true) {
    labels.push(
      references.stage
        ? `Oportunidad abierta en ${references.stage.name}`
        : 'Con oportunidad abierta',
    );
  } else if (filters.hasOpenOpportunity === false) {
    labels.push('Sin oportunidad abierta');
  }
  if (filters.minPurchases !== undefined) {
    labels.push(
      `Al menos ${String(filters.minPurchases)} compra${filters.minPurchases === 1 ? '' : 's'}`,
    );
  }
  if (filters.purchasedWithinDays !== undefined) {
    labels.push(
      `Compró en los últimos ${String(filters.purchasedWithinDays)} días`,
    );
  }
  if (filters.noPurchaseForDays !== undefined) {
    labels.push(
      `Sin comprar hace más de ${String(filters.noPurchaseForDays)} días`,
    );
  }
  if (filters.interestProductId) {
    const product = references.product?.name ?? 'producto retirado';
    labels.push(
      filters.waitlistOnly
        ? `En lista de espera de ${product}`
        : `Interesado en ${product}`,
    );
  }
  if (filters.noInteractionForDays !== undefined) {
    labels.push(
      `Sin interacciones en ${String(filters.noInteractionForDays)} días`,
    );
  }
  if (filters.createdWithinDays !== undefined) {
    labels.push(
      `Creada en los últimos ${String(filters.createdWithinDays)} días`,
    );
  }
  return labels;
}
