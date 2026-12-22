import { HttpException, HttpStatus } from '@nestjs/common';
import type { CrmPublicErrorCode } from '@sgi/contracts';

import { CrmError } from '../domain/crm.errors.js';

export class CrmHttpException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly publicCode: CrmPublicErrorCode,
    readonly publicMessage: string,
    /** Duplicate candidates only: number, name and matched contact kinds. */
    readonly publicDetails: readonly unknown[] = [],
  ) {
    super(publicMessage, status);
  }
}

const statuses: Record<CrmPublicErrorCode, [HttpStatus, string]> = {
  CRM_CONCURRENCY_CONFLICT: [
    HttpStatus.CONFLICT,
    'Otra operación modificó este registro. Intentá de nuevo.',
  ],
  CRM_CONTACT_POINT_IMMUTABLE: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'Un contacto existente no cambia de valor; agregá uno nuevo.',
  ],
  CRM_CUSTOMER_ARCHIVED: [
    HttpStatus.CONFLICT,
    'La ficha está archivada. Restaurala antes de modificarla.',
  ],
  CRM_CUSTOMER_NOT_ARCHIVED: [
    HttpStatus.CONFLICT,
    'La ficha no está archivada.',
  ],
  CRM_CUSTOMER_NOT_FOUND: [HttpStatus.NOT_FOUND, 'La ficha no existe.'],
  CRM_CUSTOMER_HAS_OPEN_WORK: [
    HttpStatus.CONFLICT,
    'La ficha tiene oportunidades abiertas, seguimientos pendientes o productos anotados.',
  ],
  CRM_FOLLOW_UP_CLOSED: [
    HttpStatus.CONFLICT,
    'El seguimiento ya está cerrado.',
  ],
  CRM_FOLLOW_UP_NOT_FOUND: [HttpStatus.NOT_FOUND, 'El seguimiento no existe.'],
  CRM_INTERACTION_NOT_FOUND: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'La interacción a corregir no pertenece a esta ficha.',
  ],
  CRM_MONEY_PERMISSION_DENIED: [
    HttpStatus.FORBIDDEN,
    'Registrar o ver montos exige acceso financiero.',
  ],
  CRM_OPPORTUNITY_CLOSED: [
    HttpStatus.CONFLICT,
    'La oportunidad ya está cerrada.',
  ],
  CRM_OPPORTUNITY_NOT_FOUND: [
    HttpStatus.NOT_FOUND,
    'La oportunidad no existe.',
  ],
  CRM_STAGE_INVALID: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'La etapa elegida no está disponible.',
  ],
  CRM_IDEMPOTENCY_KEY_INVALID: [
    HttpStatus.BAD_REQUEST,
    'La clave de idempotencia no es válida.',
  ],
  CRM_IDEMPOTENCY_KEY_REQUIRED: [
    HttpStatus.BAD_REQUEST,
    'La solicitud requiere una clave de idempotencia.',
  ],
  CRM_IDEMPOTENCY_KEY_REUSED: [
    HttpStatus.CONFLICT,
    'La clave ya se usó con datos distintos.',
  ],
  CRM_PERMISSION_DENIED: [
    HttpStatus.FORBIDDEN,
    'No tenés permiso para esta operación del CRM.',
  ],
  CRM_POSSIBLE_DUPLICATE: [
    HttpStatus.CONFLICT,
    'Ya existe una ficha con alguno de estos contactos.',
  ],
  CRM_REFERENCE_INVALID: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'El responsable, el canal o el contacto seleccionado no es válido.',
  ],
  CRM_REQUEST_INVALID: [HttpStatus.BAD_REQUEST, 'La solicitud no es válida.'],
  CRM_SALE_LINKS_NOT_ACTIVE: [
    HttpStatus.CONFLICT,
    'El vínculo entre el CRM y las ventas todavía no está activado.',
  ],
  CRM_SALE_NOT_FOUND: [HttpStatus.NOT_FOUND, 'La venta no existe.'],
  CRM_SALE_NOT_LINKABLE: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'Solo se vinculan ventas nuevas, registradas en el sistema después de activar el CRM y no anuladas.',
  ],
  CRM_SALE_ALREADY_LINKED: [
    HttpStatus.CONFLICT,
    'La venta ya está vinculada a un cliente.',
  ],
  CRM_SALE_LINK_NOT_FOUND: [
    HttpStatus.NOT_FOUND,
    'La venta no tiene un vínculo activo.',
  ],
  CRM_PRODUCT_NOT_FOUND: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'El producto no existe o está inactivo.',
  ],
  CRM_INTEREST_NOT_FOUND: [HttpStatus.NOT_FOUND, 'El interés no existe.'],
  CRM_INTEREST_CLOSED: [HttpStatus.CONFLICT, 'El interés ya está cerrado.'],
  CRM_INTEREST_DUPLICATE: [
    HttpStatus.CONFLICT,
    'El cliente ya tiene ese producto anotado y abierto.',
  ],
  CRM_SEGMENT_NOT_FOUND: [HttpStatus.NOT_FOUND, 'El segmento no existe.'],
  CRM_SEGMENT_ARCHIVED: [
    HttpStatus.CONFLICT,
    'El segmento está archivado y ya no se modifica ni se consulta.',
  ],
  CRM_SEGMENT_NAME_TAKEN: [
    HttpStatus.CONFLICT,
    'Ya existe un segmento activo con ese nombre.',
  ],
  CRM_SEGMENT_FILTER_FORBIDDEN: [
    HttpStatus.FORBIDDEN,
    'Los filtros de compras exigen además acceso a ventas.',
  ],
  CRM_EXPORT_TOO_LARGE: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'El segmento supera el máximo exportable. Acótalo con más filtros.',
  ],
  CRM_RANGE_INVALID: [
    HttpStatus.BAD_REQUEST,
    'El rango de fechas no es válido.',
  ],
  CRM_RANGE_TOO_WIDE: [
    HttpStatus.BAD_REQUEST,
    'El rango de fechas supera el máximo permitido.',
  ],
  CRM_STALE_UPDATE: [
    HttpStatus.CONFLICT,
    'El registro cambió desde que lo abriste. Recargalo y volvé a intentar.',
  ],
};

/** Typed CRM failures become public errors; anything else is rethrown. */
export function mapCrmError(error: unknown): never {
  if (error instanceof CrmError) {
    const [status, message] = statuses[error.code];
    throw new CrmHttpException(status, error.code, message, error.duplicates);
  }
  throw error;
}
