import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { AuthenticationDatabase } from './support/authentication-database.js';

const apiUrl = process.env.SGI_E2E_API_URL ?? 'http://localhost:3101';
const webUrl = process.env.SGI_E2E_WEB_URL ?? 'http://localhost:3100';
const password = 'calm river orchard lantern';
const database = new AuthenticationDatabase();

async function activateAndLogin(
  request: APIRequestContext,
  page: Page,
): Promise<void> {
  const token = await database.createInvitation();
  const activation = await request.post(`${apiUrl}/api/v1/auth/activate`, {
    data: { password, token },
    headers: { Origin: webUrl },
  });
  expect(activation.status()).toBe(201);
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('dylan');
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL('/app');
}

/**
 * Resolve the code-prefixed option in a finance/sale select by its code and
 * select it by value, since options render as "CODE / Name" or just "Name".
 */
async function selectByVisibleText(
  select: ReturnType<Page['locator']>,
  text: string,
): Promise<void> {
  const option = select.locator('option', { hasText: text }).first();
  await expect(option).toHaveCount(1);
  const value = await option.getAttribute('value');
  if (!value) throw new Error(`Option "${text}" is not selectable.`);
  await select.selectOption(value);
}

/**
 * Pick the sale line's product by typing its code and choosing the match. The
 * line no longer offers a product select, so the warehouse is its only one.
 */
async function chooseSaleProduct(
  line: ReturnType<Page['locator']>,
  code: string,
): Promise<void> {
  await line.getByLabel('Producto').fill(code);
  await line.getByRole('button', { name: new RegExp(code, 'u') }).click();
  await expect(line.getByText(code).first()).toBeVisible();
}

test.describe('FASE 8C finances and closings UI flows', () => {
  test.afterAll(async () => {
    await database.disconnect();
  });

  test.beforeEach(async () => {
    await database.reset();
  });

  test('registers an expense using the prepared legacy catalog and named responsible', async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await activateAndLogin(request, page);
    await database.prepareFinanceCatalogFixtures();
    const before = await database.financeCounts();
    await page.goto('/finances');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar asiento' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar asiento' });
    await dialog
      .getByRole('combobox', { name: 'Categoría', exact: true })
      .selectOption({ label: 'Empaques' });
    await expect(
      dialog
        .getByRole('combobox', { name: 'Responsable', exact: true })
        .locator('option:checked'),
    ).toHaveText('Dylan');
    await expect(dialog.getByLabel('ID del responsable')).toHaveCount(0);
    await dialog.getByLabel('Monto (C$)').fill('18.50');
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath('finance-entry-mobile.png'),
      fullPage: true,
    });
    await dialog
      .getByRole('button', { name: 'Registrar asiento', exact: true })
      .click();
    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText('registrado');
    expect((await database.financeCounts()).entries).toBe(before.entries + 1);
  });

  test('explains an empty financial catalog instead of an unusable category select', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    // Finish the list's own catalog request before intercepting the dialog's.
    await Promise.all([
      page.waitForResponse('**/api/v1/finances/categories'),
      page.goto('/finances'),
    ]);
    await page.route('**/api/v1/finances/categories', (route) =>
      route.fulfill({
        json: { data: [], meta: { requestId: 'empty-financial-catalog-test' } },
      }),
    );
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar asiento' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar asiento' });
    await expect(
      dialog.getByText(/No hay categorías de gastos activas/u),
    ).toBeVisible();
    await expect(
      dialog.getByRole('combobox', { name: 'Categoría', exact: true }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole('button', { name: 'Registrar asiento', exact: true }),
    ).toBeDisabled();
    await dialog.getByLabel('Tipo').selectOption('INCOME');
    await expect(
      dialog.getByText(/No hay categorías de ingresos activas/u),
    ).toBeVisible();
  });

  test('retries catalog loading without discarding the entered expense', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    await database.prepareFinanceCatalogFixtures();
    await Promise.all([
      page.waitForResponse('**/api/v1/finances/categories'),
      page.goto('/finances'),
    ]);
    // Remain unavailable until the explicit retry. React Strict Mode can abort
    // and repeat the first effect request, so "fail the first request only"
    // does not reliably simulate a user-visible outage.
    let unavailable = true;
    await page.route('**/api/v1/finances/categories', (route) => {
      if (!unavailable) return route.continue();
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Unavailable',
            requestId: 'catalog-load-test',
          },
        },
      });
    });
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar asiento' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar asiento' });
    await expect(dialog.getByRole('alert')).toContainText(
      'No se pudieron cargar',
    );
    await dialog.getByLabel('Monto (C$)').fill('72.00');
    await dialog
      .getByLabel('Descripción (opcional)')
      .fill('Descripción conservada');
    unavailable = false;
    await dialog.getByRole('button', { name: 'Reintentar carga' }).click();
    await expect(
      dialog.getByRole('combobox', { name: 'Categoría', exact: true }),
    ).toBeEnabled();
    await expect(dialog.getByLabel('Monto (C$)')).toHaveValue('72.00');
    await expect(dialog.getByLabel('Descripción (opcional)')).toHaveValue(
      'Descripción conservada',
    );
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  });

  test('registers a manual expense and reflects it in totals', async ({
    page,
    request,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    await database.seedFinanceFixtures(suffix);
    const before = await database.financeCounts();
    await activateAndLogin(request, page);

    await page.goto('/finances');
    await expect(page.locator('.result-count')).toBeVisible();
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar asiento' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar asiento' });
    await expect(dialog).toBeVisible();

    // Type defaults to EXPENSE, matching the fixture category's type.
    await selectByVisibleText(dialog.locator('select').nth(1), suffix);
    await dialog.getByLabel('Monto (C$)').fill('45.00');
    await dialog
      .getByLabel('Descripción (opcional)')
      .fill('Combustible de reparto');
    await dialog
      .getByRole('button', { name: 'Registrar asiento' })
      .last()
      .click();

    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText('registrado');

    const after = await database.financeCounts();
    expect(after.entries).toBe(before.entries + 1);

    // Totals accumulate over the whole shared ephemeral database (entries
    // are immutable and never deleted), so scope the check to this test's
    // own category rather than asserting on the unscoped global totals.
    await page
      .getByLabel('Categoría')
      .selectOption({ label: `Gasto sintético ${suffix}` });
    await page.getByRole('button', { name: 'Aplicar filtros' }).click();
    await expect(page.locator('.totals-panel')).toContainText('Gastos');
    await expect(page.locator('.totals-panel')).toContainText('C$45.00');
  });

  test('registers a manual income and updates income, expense and net', async ({
    page,
    request,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    await database.seedFinanceFixtures(suffix);
    await activateAndLogin(request, page);

    await page.goto('/finances');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar asiento' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar asiento' });
    await dialog.getByLabel('Tipo').selectOption('INCOME');
    await selectByVisibleText(dialog.locator('select').nth(1), suffix);
    await dialog.getByLabel('Monto (C$)').fill('100.00');
    await dialog
      .getByRole('button', { name: 'Registrar asiento' })
      .last()
      .click();

    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText('registrado');

    await page
      .getByLabel('Categoría')
      .selectOption({ label: `Ingreso sintético ${suffix}` });
    await page.getByRole('button', { name: 'Aplicar filtros' }).click();
    await expect(page.locator('.totals-panel')).toContainText('C$100.00');
  });

  test('derives sale income without ever persisting a financial entry', async ({
    page,
    request,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const { multiWarehouseCode } = await database.seedSalesFixtures(suffix);
    const before = await database.financeCounts();
    await activateAndLogin(request, page);

    await page.goto('/sales');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar venta' })
      .click();
    const saleDialog = page.getByRole('dialog', { name: 'Registrar venta' });
    const line = saleDialog.locator('.sale-line').first();
    await chooseSaleProduct(line, multiWarehouseCode);
    await line.locator('select').nth(0).selectOption({ label: 'Casa Dylan' });
    await line.getByLabel('Cantidad', { exact: true }).fill('2');
    // Complete it directly: only a COMPLETED sale counts as finance income.
    await saleDialog.getByLabel('Entrega').selectOption('COMPLETED');
    await saleDialog
      .getByRole('button', { name: 'Registrar venta' })
      .last()
      .click();
    const notice = page.locator('.form-feedback[data-tone="success"]');
    await expect(notice).toContainText(/VTA-\d{9}/u);
    const saleNumberMatch = /VTA-\d{9}/u.exec(
      (await notice.textContent()) ?? '',
    );
    if (!saleNumberMatch)
      throw new Error('Registered sale number was not rendered.');
    const saleNumber = saleNumberMatch[0];

    await page.goto('/finances');
    // The shared database may already hold other completed sales from
    // earlier suites, so target this exact sale number rather than any row
    // that merely looks like a sale.
    const saleLine = page.locator('tbody tr', { hasText: saleNumber });
    await expect(saleLine).toBeVisible();
    // 2 units at the 10.00 reference price seeded for Casa Dylan.
    await expect(saleLine).toContainText('20.00');

    const after = await database.financeCounts();
    expect(after.entries).toBe(before.entries);
  });

  test('creates a daily closing that freezes completed sales as system sales', async ({
    page,
    request,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const { multiWarehouseCode } = await database.seedSalesFixtures(suffix);
    const businessDate = '2026-09-20';
    await activateAndLogin(request, page);

    await page.goto('/sales');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar venta' })
      .click();
    const saleDialog = page.getByRole('dialog', { name: 'Registrar venta' });
    await saleDialog.getByLabel('Fecha').fill(businessDate);
    const line = saleDialog.locator('.sale-line').first();
    await chooseSaleProduct(line, multiWarehouseCode);
    await line.locator('select').nth(0).selectOption({ label: 'Casa Dylan' });
    await line.getByLabel('Cantidad', { exact: true }).fill('3');
    await saleDialog.getByLabel('Entrega').selectOption('COMPLETED');
    await saleDialog
      .getByRole('button', { name: 'Registrar venta' })
      .last()
      .click();
    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText(/VTA-\d{9}/u);

    await page.goto('/closings');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Crear cierre' })
      .click();
    const closingDialog = page.getByRole('dialog', {
      name: 'Crear cierre diario',
    });
    await closingDialog.getByLabel('Fecha').fill(businessDate);
    // 3 units at 10.00 = 30.00 system sales; count exactly that in cash.
    await closingDialog.getByLabel('Efectivo contado (C$)').fill('30.00');
    await closingDialog.getByLabel('Digital contado (C$)').fill('0.00');
    await closingDialog
      .getByRole('button', { name: 'Crear cierre' })
      .last()
      .click();

    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText('registrado');
    const row = page.locator('tbody tr').first();
    await expect(row).toContainText('30.00');
    await expect(row).toContainText('Cuadrado');
  });

  test('reopens a closing with a mandatory reason and keeps the history', async ({
    page,
    request,
  }) => {
    const businessDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Managua',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    await activateAndLogin(request, page);

    await page.goto('/closings');
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Crear cierre' })
      .click();
    const closingDialog = page.getByRole('dialog', {
      name: 'Crear cierre diario',
    });
    await closingDialog.getByLabel('Fecha').fill(businessDate);
    await closingDialog.getByLabel('Efectivo contado (C$)').fill('0.00');
    await closingDialog.getByLabel('Digital contado (C$)').fill('0.00');
    await closingDialog
      .getByRole('button', { name: 'Crear cierre' })
      .last()
      .click();
    await expect(
      page.locator('.form-feedback[data-tone="success"]'),
    ).toContainText('registrado');

    // Target the row by its known date rather than "first": a click right
    // after creation can race the list's post-submit refetch.
    await page
      .getByRole('link', { name: `Ver cierre del ${businessDate}` })
      .click();
    // The status filter select only exists on the list page, so once we are
    // truly on the detail page this text is unambiguous.
    await expect(page).toHaveURL(/\/closings\/.+/u);
    await expect(page.getByText('Cerrado', { exact: true })).toBeVisible();

    const before = await database.financeCounts();
    await page.getByRole('button', { name: 'Reabrir cierre' }).click();
    await expect(
      page.getByRole('button', { name: 'Confirmar reapertura' }),
    ).toBeDisabled();
    await page.getByLabel('Motivo').fill('Conteo corregido tras arqueo');
    const [reopening] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          /\/api\/v1\/closings\/[^/]+\/reopen$/u.test(response.url()),
      ),
      page.getByRole('button', { name: 'Confirmar reapertura' }).click(),
    ]);
    expect(reopening.ok()).toBe(true);

    await expect(page.getByText('Reabierto', { exact: true })).toBeVisible();
    await expect(page.getByText('Conteo corregido tras arqueo')).toBeVisible();
    const after = await database.financeCounts();
    expect(after.reopenings).toBe(before.reopenings + 1);
    // Once reopened it stays reopened: no reopen control remains.
    await expect(
      page.getByRole('button', { name: 'Reabrir cierre' }),
    ).toHaveCount(0);
  });

  test('shows both treasury balances and the pending opening to Finance', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    await page.getByRole('link', { name: 'Tesorería', exact: true }).click();
    await expect(page).toHaveURL('/finances/treasury');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tesorería', exact: true }),
    ).toBeVisible();
    const balances = page.getByRole('region', { name: 'Saldos consolidados' });
    await expect(balances).toContainText('Dinero disponible');
    await expect(balances).toContainText('Dinero libre');
    await expect(page.getByText('La apertura está pendiente.')).toBeVisible();
  });

  test('offers only the adjustment actions each person has', async ({
    page,
    request,
  }) => {
    // Treasury rows are immutable and shared by the run, so this one is fed.
    const pending = (id: string, extra: object) => ({
      id,
      kind: 'ADJUSTMENT_REQUEST',
      occurredAt: '2026-08-05T18:00:00.000Z',
      actorName: 'Persona ficticia',
      note: `Diferencia ${id}`,
      resultNio: null,
      exchangeDifferenceNio: null,
      adjustment: {
        accountName: 'Banco Ficticio',
        currency: 'NIO',
        amount: '-300.00',
      },
      withdrawn: null,
      postings: [],
      requestedByViewer: false,
      heldByViewer: false,
      repeated: null,
      ...extra,
    });
    const sent: { path: string; body: unknown }[] = [];
    await page.route(/\/api\/v1\/treasury(\/|$)/u, async (route) => {
      const { pathname } = new URL(route.request().url());
      const data =
        route.request().method() === 'POST'
          ? { id: 'nuevo' }
          : pathname.endsWith('/choices')
            ? {
                closings: [],
                financeEntries: [],
                saleReceipts: [],
                cardCharges: [],
              }
            : {
                openedAt: '2026-08-03T21:00:00.000Z',
                accounts: [],
                unallocated: { financeEntries: 0, saleReceipts: 0 },
                byCurrency: [],
                availableNio: '0.00',
                freeNio: '0.00',
                rate: null,
                pendingAdjustments: [
                  pending('propia', { requestedByViewer: true }),
                  pending('custodia', { heldByViewer: true }),
                  pending('ajena', { repeated: 'APPROVED' }),
                ],
                recent: [
                  {
                    ...pending('cerrada', { withdrawn: true }),
                    kind: 'ADJUSTMENT_REJECTION',
                    note: 'Era una repetida',
                  },
                ],
              };
      if (route.request().method() === 'POST')
        sent.push({ path: pathname, body: route.request().postDataJSON() });
      await route.fulfill({
        json: { data, meta: { requestId: 'e2e' } },
      });
    });
    await database.grantFinancePermission('treasury.adjustments.approve');
    await activateAndLogin(request, page);
    await page.goto('/finances/treasury');

    const item = (id: string) =>
      page.getByRole('listitem').filter({ hasText: `Diferencia ${id}` });
    await expect(item('propia').getByText('Retirar solicitud')).toBeVisible();
    await expect(item('propia').getByText(/Aprobar|Rechazar/u)).toHaveCount(0);
    await expect(item('custodia')).toContainText('La resuelve otro socio');
    await expect(item('custodia').getByRole('button')).toHaveCount(0);
    await expect(item('ajena')).toContainText('Ya se aprobó un ajuste igual');
    await expect(
      item('ajena').getByRole('button', { name: 'Aprobar ajuste' }),
    ).toBeVisible();
    await expect(
      page.getByRole('row').filter({ hasText: 'Era una repetida' }),
    ).toContainText('Solicitud de ajuste retirada');

    await item('ajena').getByText('Rechazar solicitud').click();
    // Without a reason nothing is sent.
    await item('ajena').getByRole('button', { name: 'Confirmar' }).click();
    expect(sent).toEqual([]);
    await item('ajena').getByLabel('Motivo').fill('Ya estaba registrado');
    page.once('dialog', (dialog) => void dialog.accept());
    await item('ajena').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Operación registrada.')).toBeVisible();
    expect(sent).toEqual([
      {
        path: '/api/v1/treasury/adjustments/ajena/reject',
        body: { reason: 'Ya estaba registrado' },
      },
    ]);
  });

  test('hides finances entirely from a user denied finances.read', async ({
    page,
    request,
  }) => {
    await database.denyFinancePermission('finances.read');
    await activateAndLogin(request, page);

    // A direct DENY prevails over the FINANCE role grant.
    await expect(page.getByRole('link', { name: 'Finanzas' })).toHaveCount(0);
    await page.goto('/finances');
    await expect(page.getByText(/permiso|autorizad/u).first()).toBeVisible();
  });

  test('hides the manual entry control from a user denied finances.manual.create', async ({
    page,
    request,
  }) => {
    await database.denyFinancePermission('finances.manual.create');
    await activateAndLogin(request, page);

    await page.goto('/finances');
    await expect(
      page.getByRole('heading', { name: 'Movimientos financieros' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Registrar asiento' }),
    ).toHaveCount(0);
  });

  test('hides the closing creation control from a user denied closings.create', async ({
    page,
    request,
  }) => {
    await database.denyFinancePermission('closings.create');
    await activateAndLogin(request, page);

    await page.goto('/closings');
    await expect(
      page.getByRole('heading', { name: 'Cierres diarios' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Crear cierre' }),
    ).toHaveCount(0);
  });
});
