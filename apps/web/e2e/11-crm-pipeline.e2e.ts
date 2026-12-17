import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';

import { AuthenticationDatabase } from './support/authentication-database.js';

// ADR-027 CRM-2. Opportunities, history, interactions and follow-ups are never
// deleted, so every test uses its own synthetic suffix and asserts no global
// count. All names are fictitious.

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

function suffix(): string {
  return String(Date.now()).slice(-6);
}

function column(page: Page, name: string): Locator {
  return page.getByRole('listitem').filter({
    has: page.getByRole('heading', { exact: true, name }),
  });
}

function card(page: Page, title: string): Locator {
  return page.getByRole('article', { name: new RegExp(`^${title},`, 'u') });
}

async function createOpportunity(
  page: Page,
  customer: string,
  title: string,
  amount?: string,
): Promise<void> {
  await page.getByRole('button', { name: 'Nueva oportunidad' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nueva oportunidad' });
  await dialog.getByLabel('Buscar ficha').fill(customer);
  await dialog.getByRole('button', { name: 'Buscar ficha' }).click();
  await dialog.getByRole('button', { name: new RegExp(customer, 'u') }).click();
  await dialog.getByLabel('Título').fill(title);
  if (amount)
    await dialog.getByLabel('Monto estimado C$ (opcional)').fill(amount);
  await dialog.getByRole('button', { name: 'Crear oportunidad' }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe('ADR-027 CRM pipeline and follow-ups', () => {
  test.beforeEach(async () => {
    await database.reset();
    await database.seedCrmChannels();
    await database.seedCrmStages();
    await database.grantCrm(['crm.read', 'crm.manage']);
  });

  test.afterAll(async () => {
    await database.disconnect();
  });

  test('moves an opportunity by keyboard and by drag, then closes it', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = suffix();
    const customer = `Cliente Embudo E2E ${tag}`;
    await database.createCrmCustomer(customer);
    const title = `Juego de sala ${tag}`;

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Embudo' })
      .click();
    await expect(page).toHaveURL('/crm/pipeline');
    await expect(column(page, 'Nuevo')).toBeVisible();
    await expect(column(page, 'Ganado')).toBeVisible();

    await createOpportunity(page, customer, title, '2500');
    const created = card(page, title);
    await expect(
      column(page, 'Nuevo').getByRole('article', {
        name: new RegExp(title, 'u'),
      }),
    ).toBeVisible();
    await expect(created).toContainText('C$');

    await created.getByLabel('Mover a').selectOption({ label: 'Contactado' });
    await created.getByRole('button', { name: `Mover ${title}` }).click();
    await expect(page.getByText(`${title} pasó a Contactado.`)).toBeVisible();
    await expect(
      column(page, 'Contactado').getByRole('article', {
        name: new RegExp(title, 'u'),
      }),
    ).toBeVisible();

    await card(page, title).dragTo(column(page, 'Interesado'));
    await expect(page.getByText(`${title} pasó a Interesado.`)).toBeVisible();
    await expect(
      column(page, 'Interesado').getByRole('article', {
        name: new RegExp(title, 'u'),
      }),
    ).toBeVisible();

    await card(page, title).getByRole('button', { name: 'Ganada' }).click();
    const win = page.getByRole('dialog', { name: 'Marcar como ganada' });
    await win.getByRole('button', { name: 'Marcar como ganada' }).click();
    await expect(page.getByText(`${title} quedó como ganada.`)).toBeVisible();
    const won = column(page, 'Ganado').getByRole('article', {
      name: new RegExp(title, 'u'),
    });
    await expect(won).toBeVisible();
    await expect(won.getByRole('button', { name: 'Ganada' })).toHaveCount(0);

    const lostTitle = `Lámpara ${tag}`;
    await createOpportunity(page, customer, lostTitle);
    await card(page, lostTitle)
      .getByRole('button', { name: 'Perdida' })
      .click();
    const lose = page.getByRole('dialog', { name: 'Marcar como perdida' });
    await lose.getByLabel('Motivo de la pérdida').fill('Compró en otra tienda');
    await lose.getByRole('button', { name: 'Marcar como perdida' }).click();
    await expect(
      column(page, 'Perdido').getByRole('article', {
        name: new RegExp(lostTitle, 'u'),
      }),
    ).toBeVisible();
  });

  test('records activity and completes an overdue follow-up', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const tag = suffix();
    const customer = `Cliente Actividad E2E ${tag}`;
    const customerId = await database.createCrmCustomer(customer);
    await page.goto(`/crm/customers/${customerId}`);
    const main = page.locator('#main-content');
    await expect(main.getByRole('heading', { name: customer })).toBeVisible();

    await main.getByRole('button', { name: 'Registrar interacción' }).click();
    const interaction = page.getByRole('dialog', {
      name: 'Registrar interacción',
    });
    await interaction.getByLabel('Resumen').fill(`Pregunta por colores ${tag}`);
    await interaction.getByRole('button', { name: 'Registrar' }).click();
    await expect(main.getByText('Interacción registrada.')).toBeVisible();
    await expect(main.getByText(`Pregunta por colores ${tag}`)).toBeVisible();

    await main.getByRole('button', { name: 'Nueva oportunidad' }).click();
    const opportunity = page.getByRole('dialog', { name: 'Nueva oportunidad' });
    await opportunity.getByLabel('Título').fill(`Cortinas ${tag}`);
    await opportunity
      .getByRole('button', { name: 'Crear oportunidad' })
      .click();
    await expect(
      main.getByRole('cell', { name: new RegExp(`Cortinas ${tag}`, 'u') }),
    ).toBeVisible();

    const yesterday = new Intl.DateTimeFormat('en-CA', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'America/Managua',
      year: 'numeric',
    }).format(new Date(Date.now() - 24 * 60 * 60 * 1000));
    await main.getByRole('button', { name: 'Nuevo seguimiento' }).click();
    const followUp = page.getByRole('dialog', { name: 'Nuevo seguimiento' });
    await followUp.getByLabel('Qué hacer').fill(`Llamar ${tag}`);
    await followUp.getByLabel('Fecha').fill(yesterday);
    await followUp
      .getByRole('button', { name: 'Programar seguimiento' })
      .click();
    await expect(main.getByText('Seguimiento programado.')).toBeVisible();

    await main.getByRole('button', { name: 'Archivar' }).click();
    const archive = page.getByRole('dialog', { name: `Archivar ${customer}` });
    await archive.getByLabel('Motivo').fill('Prueba');
    await archive.getByRole('button', { name: 'Archivar ficha' }).click();
    await expect(
      archive.getByText(/Cierra sus oportunidades abiertas/u),
    ).toBeVisible();
    await archive.getByRole('button', { name: 'Cancelar' }).click();

    await page.goto('/app');
    const panel = page.locator('.work-panel').filter({
      has: page.getByRole('heading', { name: 'Seguimientos de hoy' }),
    });
    await expect(panel).toContainText('1 vencido');

    await page.goto('/crm/follow-ups');
    const overdue = page.locator('section').filter({
      has: page.getByRole('heading', { exact: true, name: 'Vencidos' }),
    });
    await expect(overdue.getByText(`Llamar ${tag}`)).toBeVisible();
    await overdue
      .getByRole('button', { name: `Completar Llamar ${tag}` })
      .click();
    const complete = page.getByRole('dialog', {
      name: 'Completar seguimiento',
    });
    await complete.getByLabel('Resultado (opcional)').fill('Confirmó visita');
    await complete
      .getByRole('button', { name: 'Completar seguimiento' })
      .click();
    await expect(page.getByText(`Llamar ${tag}: completado.`)).toBeVisible();
    await expect(page.getByText(`Llamar ${tag}`, { exact: true })).toHaveCount(
      0,
    );
  });

  test('shows the board without editing controls to a reader', async ({
    page,
    request,
  }) => {
    await database.reset();
    await database.grantCrm(['crm.read']);
    await activateAndLogin(request, page);
    await page.goto('/crm/pipeline');
    await expect(
      page.getByRole('heading', { name: 'Embudo de ventas' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Nueva oportunidad' }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Mover a')).toHaveCount(0);
  });

  test.describe('on a 390 px phone', () => {
    test.use({ viewport: { height: 844, width: 390 } });

    for (const scheme of ['light', 'dark'] as const) {
      test(`shows one stage at a time without overflow (${scheme})`, async ({
        page,
        request,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await activateAndLogin(request, page);
        await page.goto('/crm/pipeline');
        const selector = page.getByLabel('Etapa visible');
        await expect(selector).toBeVisible();
        await expect(column(page, 'Nuevo')).toBeVisible();
        await expect(column(page, 'Contactado')).toBeHidden();
        await selector.selectOption({ index: 1 });
        await expect(column(page, 'Contactado')).toBeVisible();
        await expect(column(page, 'Nuevo')).toBeHidden();
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(1);
        await page.goto('/crm/follow-ups');
        await expect(
          page.getByRole('heading', { name: 'Seguimientos', exact: true }),
        ).toBeVisible();
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(1);
      });
    }
  });
});
