import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { AuthenticationDatabase } from './support/authentication-database.js';

// ADR-027 CRM-3. Sale links, settings and interests are never deleted, so
// every test uses its own synthetic suffix and asserts no global count. All
// names are fictitious. Activation is permanent in this temporary database.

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

async function pickCustomer(scope: Locator, name: string): Promise<void> {
  await scope.getByLabel('Buscar ficha').fill(name);
  await scope.getByRole('button', { name: 'Buscar ficha' }).click();
  await scope.getByRole('button', { name: new RegExp(name, 'u') }).click();
}

test.describe('ADR-027 CRM sale links and waitlist', () => {
  test.beforeEach(async () => {
    await database.reset();
    await database.grantCrm(['crm.read', 'crm.manage', 'crm.sales.link']);
  });

  test.afterAll(async () => {
    await database.disconnect();
  });

  test('records a sale for a CRM customer, who becomes a client', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = randomUUID().slice(0, 8);
    const { multiWarehouseCode } = await database.seedSalesFixtures(tag);
    const customer = `Cliente Venta E2E ${tag}`;
    const customerId = await database.createCrmCustomer(customer);
    await database.activateCrmSaleLinks();

    await page.goto('/sales');
    await expect(page.locator('.result-count')).toBeVisible();
    await page
      .locator('.page-heading-actions')
      .getByRole('button', { name: 'Registrar venta' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Registrar venta' });
    await expect(dialog.locator('.sale-line')).toBeVisible();
    await expect(
      dialog.getByRole('group', { name: 'Cliente (opcional)' }),
    ).toBeVisible();
    await pickCustomer(
      dialog.getByRole('group', { name: 'Cliente (opcional)' }),
      customer,
    );
    await expect(dialog.getByText(`${customer} ·`)).toBeVisible();

    const line = dialog.locator('.sale-line').first();
    await line.getByLabel('Producto').fill(multiWarehouseCode);
    await line
      .getByRole('button', { name: new RegExp(multiWarehouseCode, 'u') })
      .click();
    await line.locator('select').nth(0).selectOption({ label: 'Casa Dylan' });
    await line.getByLabel('Cantidad', { exact: true }).fill('1');
    await dialog.getByRole('button', { name: 'Registrar venta' }).click();
    const notice = page.locator('.form-feedback[data-tone="success"]');
    await expect(notice).toContainText(/Venta VTA-\d{9} registrada/u);
    const saleNumber = /VTA-\d{9}/u.exec(
      (await notice.textContent()) ?? '',
    )?.[0];
    expect(saleNumber).toBeTruthy();

    await page.goto(`/crm/customers/${customerId}`);
    const main = page.locator('main');
    await expect(
      main.getByRole('heading', { level: 1, name: customer }),
    ).toBeVisible();
    await expect(main.getByLabel('Resumen de la ficha')).toContainText(
      'Cliente',
    );
    const purchases = main.getByRole('region', { name: 'Compras' });
    await expect(
      purchases.getByRole('link', { name: saleNumber ?? '' }),
    ).toBeVisible();
    await expect(purchases).toContainText('Al registrar la venta');

    await purchases.getByRole('link', { name: saleNumber ?? '' }).click();
    const panel = page.getByRole('region', { name: 'Cliente del CRM' });
    await expect(
      panel.getByRole('link', { name: new RegExp(customer, 'u') }),
    ).toBeVisible();
    await expect(panel).toContainText('Al registrar la venta');
  });

  test('links a sale afterwards with a reason, then revokes it', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = randomUUID().slice(0, 8);
    const { multiWarehouseCode } = await database.seedSalesFixtures(tag);
    const customer = `Cliente Manual E2E ${tag}`;
    await database.createCrmCustomer(customer);
    await database.activateCrmSaleLinks();
    const sale = await database.createSaleWithoutCustomer(multiWarehouseCode);

    await page.goto(`/sales/${sale.id}`);
    const panel = page.getByRole('region', { name: 'Cliente del CRM' });
    await expect(panel).toContainText('Sin ficha vinculada.');
    await panel.getByRole('button', { name: 'Vincular a una ficha' }).click();
    await pickCustomer(panel, customer);
    await panel.getByLabel('Motivo del vínculo').fill('Pagó en caja sin ficha');
    await panel.getByRole('button', { name: 'Vincular', exact: true }).click();
    await expect(
      panel.getByRole('link', { name: new RegExp(customer, 'u') }),
    ).toBeVisible();
    await expect(panel).toContainText('Vinculada después');
    await expect(panel).toContainText('Pagó en caja sin ficha');

    await panel.getByRole('button', { name: 'Revocar vínculo' }).click();
    await panel.getByLabel('Motivo de la revocación').fill('Era otro cliente');
    await panel.getByRole('button', { name: 'Revocar', exact: true }).click();
    await expect(panel).toContainText('Sin ficha vinculada.');
    await panel.getByText('Vínculos revocados (1)').click();
    await expect(panel).toContainText('Era otro cliente');
    const links = await database.crmSaleLinks(sale.id);
    expect(links).toHaveLength(1);
    expect(links[0]?.linkedVia).toBe('MANUAL');
    expect(links[0]?.revokedAt).not.toBeNull();
  });

  test('keeps a first-come waitlist and lets a person close each place', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = randomUUID().slice(0, 8);
    const { multiWarehouseCode } = await database.seedSalesFixtures(tag);
    const customer = `Cliente Espera E2E ${tag}`;
    const customerId = await database.createCrmCustomer(customer);
    const stock = await database.balanceQuantity(
      multiWarehouseCode,
      'CASA_DYLAN',
    );

    await page.goto(`/crm/customers/${customerId}`);
    const section = page.getByRole('region', { name: 'Productos anotados' });
    await expect(section).toContainText('Sin productos anotados.');
    await section.getByRole('button', { name: 'Anotar producto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Anotar producto' });
    await dialog.getByLabel('Buscar producto').fill(multiWarehouseCode);
    await dialog.getByRole('button', { name: 'Buscar producto' }).click();
    await dialog
      .getByRole('button', { name: new RegExp(multiWarehouseCode, 'u') })
      .click();
    await dialog.getByLabel('Variante (opcional)').fill('Color nogal');
    await dialog.getByRole('button', { name: 'Anotar producto' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(section).toContainText(
      'Anotado en lista de espera, puesto 1.',
    );
    await expect(section).toContainText('Lista de espera · puesto 1');
    // Noting a product never reserves stock.
    expect(
      await database.balanceQuantity(multiWarehouseCode, 'CASA_DYLAN'),
    ).toBe(stock);

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Lista de espera' })
      .click();
    await expect(page).toHaveURL('/crm/waitlist');
    await page
      .getByRole('searchbox', { name: 'Producto' })
      .fill(multiWarehouseCode);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    const group = page.getByRole('region', {
      name: new RegExp(multiWarehouseCode, 'u'),
    });
    await expect(group).toContainText('1 en espera');
    await expect(group.getByRole('link', { name: customer })).toBeVisible();
    await group
      .getByRole('button', {
        name: new RegExp(`^Registrar aviso: .*${customer}`, 'u'),
      })
      .click();
    await expect(page.getByText('Aviso al cliente registrado.')).toBeVisible();
    await expect(group.locator('.status-badge')).toHaveText('Avisado');
    await group
      .getByRole('button', {
        name: new RegExp(`^Marcar atendido: .*${customer}`, 'u'),
      })
      .click();
    await expect(
      page.getByText('Producto anotado marcado como atendido.'),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Nadie en espera' }),
    ).toBeVisible();

    // A phone-sized screen keeps the list readable without sideways scroll.
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto(`/crm/customers/${customerId}`);
    await expect(section).toContainText('Atendido');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
