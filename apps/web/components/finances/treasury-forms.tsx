'use client';

import { useState, type FormEvent } from 'react';
import {
  treasuryAccountKinds,
  treasuryCurrencies,
  type FinancialCategoryView,
  type FinancialResponsibleView,
  type TreasuryChoices,
  type TreasuryMovementKind,
  type TreasuryOverview,
} from '@sgi/contracts';

export const accountNames = {
  CASH: 'Caja',
  BANK: 'Banco',
  CARD: 'Tarjeta',
  PARTNER_RECEIVABLE: 'Por cobrar a un socio',
} as const;

export const movementNames = {
  TRANSFER: 'Transferencia',
  CARD_PAYMENT: 'Pago de tarjeta',
  CARD_EXPENSE: 'Gasto con tarjeta',
  CARD_PURCHASE: 'Compra de mercadería con tarjeta',
  CARD_FEE: 'Cargo del banco',
  CARD_CREDIT: 'Reversión de un cargo',
  PERSONAL_CHARGE: 'Cargo personal por reembolsar',
  PARTNER_REIMBURSEMENT: 'Reembolso de un socio',
  FINANCE_ENTRY: 'Vincular asiento de Finanzas',
  SALE_RECEIPT: 'Vincular recibo de venta',
  ADJUSTMENT: 'Ajuste de conciliación',
  REFERENCE_RATE: 'Tipo de cambio manual',
  OPENING: 'Saldo de apertura',
  ACCOUNT_CREATED: 'Cuenta creada',
  ADJUSTMENT_REQUEST: 'Solicitud de ajuste',
  ADJUSTMENT_REJECTION: 'Ajuste rechazado',
} as const;

export const managuaClock = new Intl.DateTimeFormat('es-NI', {
  timeZone: 'America/Managua', dateStyle: 'medium', timeStyle: 'short',
});

export type SubmitTreasury = (path: string, body?: unknown) => void;

function field(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim();
}

function treasuryForm(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

function nowInManagua() {
  const pieces = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Managua',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts();
  const fields = new Map(pieces.map(({ type, value }) => [type, value]));
  return fields.get('year') + '-' + fields.get('month') + '-' + fields.get('day') +
    'T' + fields.get('hour') + ':' + fields.get('minute') + ':' + fields.get('second');
}

export function AccountForm({ users, disabled, submit }: Readonly<{
  users: readonly FinancialResponsibleView[];
  disabled: boolean;
  submit: SubmitTreasury;
}>) {
  return (
    <form onSubmit={(event) => {
      const data = treasuryForm(event);
      submit('/accounts', {
        name: field(data, 'name'),
        kind: field(data, 'kind'),
        currencies: data.getAll('currency'),
        ...(field(data, 'holder') ? { holderUserId: field(data, 'holder') } : {}),
      });
    }}>
      <fieldset className="form-grid" disabled={disabled}>
        <legend>Nueva cuenta</legend>
        <label>Nombre <input name="name" required maxLength={100} /></label>
        <label>Tipo <select name="kind">
          {treasuryAccountKinds.map((kind) => <option key={kind} value={kind}>{accountNames[kind]}</option>)}
        </select></label>
        <label>Titular o custodio <select name="holder">
          <option value="">Seleccioná una persona</option>
          {users.map((user) => <option key={user.id} value={user.id}>{user.displayName}</option>)}
        </select></label>
        <fieldset>
          <legend>Monedas</legend>
          {treasuryCurrencies.map((code) => <label key={code}>
            <input name="currency" type="checkbox" value={code} defaultChecked={code === 'NIO'} /> {code}
          </label>)}
        </fieldset>
        <button className="primary-button" type="submit">Crear cuenta</button>
      </fieldset>
    </form>
  );
}

export function OpeningForm({ overview, choices, disabled, submit }: Readonly<{
  overview: TreasuryOverview;
  choices: TreasuryChoices;
  disabled: boolean;
  submit: SubmitTreasury;
}>) {
  if (!choices.closings.length) return <p>Registrá el cierre operativo que fijará la apertura.</p>;
  if (!overview.accounts.length) return <p>Creá las cuentas antes de registrar la apertura.</p>;
  return (
    <form onSubmit={(event) => {
      const data = treasuryForm(event);
      submit('/opening', {
        closingId: field(data, 'closings'),
        balances: overview.accounts.flatMap((account) => account.pockets.map((pocket) => ({
          pocketId: pocket.id,
          amount: field(data, pocket.id),
          ...(field(data, pocket.id + '-book') ? { bookNio: field(data, pocket.id + '-book') } : {}),
        }))),
      });
    }}>
      <fieldset className="form-grid" disabled={disabled}>
        <legend>Saldos de apertura</legend>
        <label>Cierre del corte <select name="closings" required defaultValue="">
          <option value="" disabled>Seleccioná el primer cierre operativo de T1</option>
          {choices.closings.map((closing) => <option key={closing.id} value={closing.id}>
            {managuaClock.format(new Date(closing.closedAt))}
          </option>)}
        </select></label>
        {overview.accounts.flatMap((account) => account.pockets.map((pocket) => (
          <div key={pocket.id}>
            <label>{account.name} · {pocket.currency} <input inputMode="decimal" name={pocket.id} required /></label>
            {account.kind === 'CARD' && pocket.currency === 'USD' ? (
              <label>Valor documentado en NIO <input inputMode="decimal" name={pocket.id + '-book'} /></label>
            ) : null}
          </div>
        )))}
        <button className="primary-button" type="submit">Registrar la apertura</button>
      </fieldset>
    </form>
  );
}

const movements: readonly TreasuryMovementKind[] = [
  'TRANSFER', 'SALE_RECEIPT', 'FINANCE_ENTRY', 'CARD_PAYMENT', 'CARD_EXPENSE', 'CARD_PURCHASE',
  'CARD_FEE', 'CARD_CREDIT', 'PERSONAL_CHARGE', 'PARTNER_REIMBURSEMENT', 'ADJUSTMENT', 'REFERENCE_RATE',
];
const twoAccounts = ['TRANSFER', 'CARD_PAYMENT', 'PERSONAL_CHARGE', 'PARTNER_REIMBURSEMENT'];
const noPocket = ['REFERENCE_RATE', 'CARD_CREDIT', 'SALE_RECEIPT'];
const noAmount = ['REFERENCE_RATE', 'SALE_RECEIPT', 'FINANCE_ENTRY'];
const cardCharge = ['CARD_EXPENSE', 'CARD_PURCHASE', 'CARD_FEE', 'PERSONAL_CHARGE'];

export function MovementForm({ overview, choices, categories, disabled, submit }: Readonly<{
  overview: TreasuryOverview;
  choices: TreasuryChoices;
  categories: readonly FinancialCategoryView[];
  disabled: boolean;
  submit: SubmitTreasury;
}>) {
  const [kind, setKind] = useState<TreasuryMovementKind>('TRANSFER');
  const [sourceId, setSourceId] = useState('');
  const [pocketId, setPocketId] = useState('');
  const pockets = overview.accounts.flatMap((account) => account.pockets.map((pocket) => ({ ...pocket, account })));
  const selectedPocket = pockets.find((pocket) => pocket.id === pocketId);
  const linked = kind === 'SALE_RECEIPT' ? choices.saleReceipts : kind === 'FINANCE_ENTRY' ? choices.financeEntries : [];
  const linkedSource = linked.find((item) => item.id === sourceId);
  const receipt = kind === 'SALE_RECEIPT' ? linkedSource : undefined;
  const rateRequired = kind === 'REFERENCE_RATE' || (cardCharge.includes(kind) && selectedPocket?.currency === 'USD');
  const options = pockets.map((pocket) => <option key={pocket.id} value={pocket.id}>{pocket.account.name} · {pocket.currency}</option>);
  return (
    <form onSubmit={(event) => {
      const data = treasuryForm(event);
      const effective = receipt?.occurredAt ?? field(data, 'occurredAt') + '-06:00';
      const optional = ['pocketId', 'targetPocketId', 'amount', 'targetAmount', 'sourceId', 'rate', 'fee', 'categoryId'];
      submit('/movements', {
        kind,
        occurredAt: effective,
        note: field(data, 'note'),
        ...Object.fromEntries(optional.map((name) => [name, field(data, name)]).filter(([, value]) => value)),
        ...(receipt ? { allocations: receipt.parts.map(({ position }) => ({
          position, pocketId: field(data, 'part-' + position),
        })) } : {}),
      });
    }}>
      <fieldset className="form-grid" disabled={disabled}>
        <legend>Registrar movimiento</legend>
        <label>Operación <select value={kind} onChange={(event) => {
          setKind(event.target.value as TreasuryMovementKind);
          setPocketId('');
          setSourceId('');
        }}>
          {movements.map((value) => <option key={value} value={value}>{movementNames[value]}</option>)}
        </select></label>
        <div className="form-grid" key={kind}>
          {kind !== 'SALE_RECEIPT' ? <label>Fecha y hora en Managua
            <input name="occurredAt" type="datetime-local" step={1} defaultValue={nowInManagua()} required />
          </label> : null}
          {kind === 'FINANCE_ENTRY' || kind === 'SALE_RECEIPT' ? (
            <label>{kind === 'SALE_RECEIPT' ? 'Recibo de venta' : 'Asiento de Finanzas'}
              <select name="sourceId" value={sourceId} onChange={(event) => setSourceId(event.target.value)} required>
                <option value="">{linked.length ? 'Seleccioná un registro' : 'Sin registros pendientes'}</option>
                {linked.map((item) => <option key={item.id} value={item.id}>
                  {item.label} · {item.currency} {item.parts.map(({ amount }) => amount).join(' + ')}
                </option>)}
              </select>
            </label>
          ) : null}
          {kind === 'FINANCE_ENTRY' && linkedSource ? <p>Fecha del asiento {linkedSource.occurredAt}</p> : null}
          {receipt?.parts.map((part) => (
            <label key={receipt.id + part.position}>{part.method} · {receipt.currency} {part.amount}
              <select required name={'part-' + part.position} defaultValue="">
                <option value="">Cuenta que recibió el cobro</option>{options}
              </select>
            </label>
          ))}
          {kind === 'CARD_CREDIT' ? <label>Cargo original
            <select name="sourceId" required defaultValue="">
              <option value="">Seleccioná el cargo</option>
              {choices.cardCharges.map((charge) => <option key={charge.id} value={charge.id}>
                {charge.note} · {charge.currency} {charge.amount} · {managuaClock.format(new Date(charge.occurredAt))}
              </option>)}
            </select>
          </label> : null}
          {!noPocket.includes(kind) ? <label>{twoAccounts.includes(kind) ? 'Cuenta de origen' : 'Cuenta'}
            <select name="pocketId" value={pocketId} onChange={(event) => setPocketId(event.target.value)} required>
              <option value="">Seleccioná cuenta y moneda</option>{options}
            </select>
          </label> : null}
          {twoAccounts.includes(kind) ? <label>Cuenta de destino
            <select name="targetPocketId" required defaultValue=""><option value="">Seleccioná cuenta y moneda</option>{options}</select>
          </label> : null}
          {!noAmount.includes(kind) ? <label>{kind === 'CARD_PAYMENT' ? 'Principal debitado por el banco' : kind === 'ADJUSTMENT' ? 'Diferencia con signo' : 'Monto'}
            <input inputMode="decimal" name="amount" required />
          </label> : null}
          {kind === 'CARD_PAYMENT' ? <>
            <label>Principal liquidado en la tarjeta <input inputMode="decimal" name="targetAmount" required /></label>
            <label>Comisión del débito <input inputMode="decimal" name="fee" /></label>
          </> : null}
          {rateRequired ? <label>Tipo de cambio NIO por USD <input inputMode="decimal" name="rate" required /></label> : null}
          {kind === 'CARD_EXPENSE' ? <label>Categoría financiera
            <select name="categoryId" required defaultValue="">
              <option value="">Seleccioná una categoría</option>
              {categories.filter((category) => category.active && category.entryType === 'EXPENSE')
                .map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label> : null}
          <label>Motivo o referencia <input name="note" required maxLength={400} /></label>
        </div>
        <button className="primary-button" type="submit" disabled={(kind === 'SALE_RECEIPT' || kind === 'FINANCE_ENTRY') && !linkedSource}>
          Registrar movimiento
        </button>
      </fieldset>
    </form>
  );
}
