import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { AuthenticationDatabase } from './support/authentication-database.js';

// ADR-027 CRM-4. Segments are never deleted, so every test uses its own
// synthetic suffix and asserts no global count. All names are fictitious.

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

test.describe('ADR-027 CRM segments and commercial analytics', () => {
  test.beforeEach(async () => {
    await database.reset();
    await database.grantCrm(['crm.read', 'crm.manage', 'crm.export']);
  });

  test.afterAll(async () => {
    await database.disconnect();
  });

  test('saves a segment, opens its records and exports an audited CSV', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = randomUUID().slice(0, 8);
    const zone = `Zona E2E ${tag}`;
    await database.createCrmCustomer(`Segmento Uno ${tag}`, 'dylan', {
      locality: zone,
      notes: 'Nota privada E2E',
    });
    await database.createCrmCustomer(`Segmento Dos ${tag}`, 'dylan', {
      locality: zone,
    });
    const name = `Zona ${tag}`;

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Segmentos' })
      .click();
    await expect(page).toHaveURL('/crm/segments');
    await page.getByRole('button', { name: 'Nuevo segmento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo segmento' });
    await expect(dialog.getByText('Elige al menos un filtro.')).toBeVisible();
    await dialog.getByLabel('Nombre').fill(name);
    await dialog.getByLabel('Localidad contiene').fill(zone);
    await dialog.getByRole('button', { name: 'Guardar segmento' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText(`Segmento «${name}» guardado con 2 fichas.`),
    ).toBeVisible();
    const card = page.getByRole('listitem').filter({ hasText: name });
    await expect(card).toContainText(`Localidad: «${zone}»`);
    await expect(card).toContainText('2 fichas ahora');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card.getByRole('link', { name: `Exportar CSV de ${name}` }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      /^sgi-crm-segmento-\d{8}T\d{6}\.csv$/u,
    );
    const file = await download.path();
    const csv = await readFile(file, 'utf8');
    expect(csv.split('\r\n')[0]).toBe(
      'Número,Nombre,Tipo,Relación,Canal de origen,Responsable,Localidad,Teléfono,WhatsApp,Correo',
    );
    expect(csv).toContain(`Segmento Uno ${tag}`);
    expect(csv).toContain(`Segmento Dos ${tag}`);
    expect(csv).not.toContain('Nota privada');
    expect(await database.crmExportAudits(name)).toBe(1);

    await card.getByRole('link', { name: 'Ver fichas' }).click();
    await expect(page).toHaveURL(/\/crm\?segment=/u);
    await expect(page.locator('.result-count')).toHaveText('2 fichas');
    await expect(page.getByText(`Segmento Uno ${tag}`)).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: /^Segmento/u }),
    ).toHaveValue(/.+/u);

    await page.goto('/crm/segments');
    const again = page.getByRole('listitem').filter({ hasText: name });
    await again.getByRole('button', { name: `Archivar ${name}` }).click();
    await again.getByRole('button', { name: 'Sí, archivar' }).click();
    await expect(page.getByText(`Segmento «${name}» archivado.`)).toBeVisible();
    await expect(
      page.getByRole('listitem').filter({ hasText: name }),
    ).toHaveCount(0);
  });

  test('shows commercial analytics for a segment, also at 390 px', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = randomUUID().slice(0, 8);
    const zone = `Analitica E2E ${tag}`;
    await database.createCrmCustomer(`Analitica Uno ${tag}`, 'dylan', {
      locality: zone,
    });
    const name = `Analitica ${tag}`;
    await page.goto('/crm/segments');
    await page.getByRole('button', { name: 'Nuevo segmento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo segmento' });
    await dialog.getByLabel('Nombre').fill(name);
    await dialog.getByLabel('Localidad contiene').fill(zone);
    await dialog.getByRole('button', { name: 'Guardar segmento' }).click();
    await expect(dialog).toHaveCount(0);

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Analítica comercial' })
      .click();
    await expect(page).toHaveURL('/crm/analytics');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Analítica comercial' }),
    ).toBeVisible();
    for (const section of [
      'Cartera',
      'Embudo',
      'Actividad',
      'Ventas vinculadas',
      'Demanda',
    ]) {
      await expect(page.getByRole('heading', { name: section })).toBeVisible();
    }
    await page
      .getByRole('combobox', { name: /^Segmento/u })
      .selectOption({ label: name });
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(
      page.getByText(`Cifras del segmento «${name}».`),
    ).toBeVisible();
    const portfolio = page.getByRole('region', { name: 'Cartera' });
    await expect(
      portfolio.locator('.kpi-card').filter({ hasText: 'Fichas activas' }),
    ).toContainText('1');
    await expect(
      portfolio.locator('.kpi-card').filter({ hasText: 'Prospectos' }),
    ).toContainText('1');

    await page.setViewportSize({ height: 844, width: 390 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Demanda' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
