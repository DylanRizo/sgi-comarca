import type { CrmCustomerDetail } from '@sgi/contracts';
import { describe, expect, it } from 'vitest';

import {
  createRequest,
  draftFromCustomer,
  draftProblems,
  emptyCustomerDraft,
  markPrimary,
  newContactDraft,
  settlePrimaries,
  updateRequest,
} from './customer-draft';

const saved: CrmCustomerDetail = {
  archiveReason: null,
  archived: false,
  archivedAt: null,
  archivedBy: null,
  contactPoints: [
    {
      createdAt: '2026-12-01T00:00:00.000Z',
      id: '11111111-1111-4111-8111-111111111111',
      isPrimary: true,
      kind: 'PHONE',
      label: null,
      value: '8100-0001',
    },
  ],
  createdAt: '2026-12-01T00:00:00.000Z',
  createdBy: { displayName: 'Persona', id: 'u' },
  customerNumber: 'CLI-000000001',
  displayName: 'Cliente Demo',
  id: 'c',
  kind: 'PERSON',
  locality: null,
  notes: null,
  owner: null,
  primaryContact: { kind: 'PHONE', value: '8100-0001' },
  relationship: 'PROSPECT',
  sourceChannel: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  version: 4,
};

describe('CRM customer draft', () => {
  it('reports what blocks saving', () => {
    const draft = emptyCustomerDraft();
    expect(draftProblems(draft)).toEqual([
      'Escribe el nombre de la persona o negocio.',
    ]);
    draft.displayName = 'Demo';
    draft.contacts = [newContactDraft()];
    expect(draftProblems(draft)).toEqual([
      'Completa o elimina los contactos vacíos.',
    ]);
  });

  it('sends blanks as null and only acknowledges when asked', () => {
    const draft = { ...emptyCustomerDraft(), displayName: '  Demo  ' };
    expect(createRequest(draft, false)).toEqual({
      contactPoints: [],
      displayName: 'Demo',
      kind: 'PERSON',
      locality: null,
      notes: null,
      ownerUserId: null,
      sourceChannelId: null,
    });
    expect(createRequest(draft, true).acknowledgeDuplicates).toBe(true);
  });

  it('keeps a saved contact identity until its text changes', () => {
    const draft = draftFromCustomer(saved);
    expect(updateRequest(draft, 4, false).contactPoints).toEqual([
      {
        id: saved.contactPoints[0]?.id,
        isPrimary: true,
        kind: 'PHONE',
        label: null,
        value: '8100-0001',
      },
    ]);
    const edited = {
      ...draft,
      contacts: draft.contacts.map((contact) => ({
        ...contact,
        value: '8100-0009',
      })),
    };
    const [contact] = updateRequest(edited, 4, false).contactPoints ?? [];
    expect(contact).not.toHaveProperty('id');
    expect(updateRequest(edited, 4, false).expectedVersion).toBe(4);
  });

  it('keeps one primary per kind', () => {
    const first = { ...newContactDraft('EMAIL'), isPrimary: true };
    const second = newContactDraft('EMAIL');
    const phone = { ...newContactDraft('PHONE'), isPrimary: true };
    const result = markPrimary([first, second, phone], second.rowKey);
    expect(result.map((contact) => contact.isPrimary)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('shows the primary the server will keep for each kind', () => {
    const phone = newContactDraft('PHONE');
    const email = newContactDraft('EMAIL');
    const secondEmail = { ...newContactDraft('EMAIL'), isPrimary: true };
    expect(
      settlePrimaries([phone, email, secondEmail]).map(
        (contact) => contact.isPrimary,
      ),
    ).toEqual([true, false, true]);
    expect(
      settlePrimaries([phone, email]).map((contact) => contact.isPrimary),
    ).toEqual([true, true]);
  });
});
