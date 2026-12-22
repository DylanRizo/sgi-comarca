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
  CRM_STALE_UPDATE: [
    HttpStatus.CONFLICT,
    'La ficha cambió desde que la abriste. Recargala y volvé a intentar.',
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
