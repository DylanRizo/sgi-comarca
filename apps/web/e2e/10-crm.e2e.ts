import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

import { AuthenticationDatabase } from './support/authentication-database.js';

// ADR-027 CRM-1. Customer rows cannot be deleted, so every test uses its own
// synthetic suffix and asserts no global count. All names and numbers are
// fictitious.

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

function uniqueNumber(): string {
  return '84' + String(Date.now()).slice(-6);
}

async function createCustomer(
  page: Page,
  name: string,
  phone: string,
): Promise<void> {
  await page.getByRole('button', { name: 'Nuevo contacto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo contacto comercial' });
  await dialog.getByLabel('Nombre').fill(name);
  await dialog.getByLabel('Canal de origen').selectOption({
    label: 'WhatsApp E2E',
  });
  await dialog.getByRole('button', { name: 'Agregar contacto' }).click();
  await dialog.getByLabel('Tipo de contacto 1').selectOption('WHATSAPP');
  await dialog.getByLabel('Valor del contacto 1').fill(phone);
  await dialog.getByRole('button', { name: 'Crear ficha' }).click();
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
}

test.describe('ADR-027 CRM directory', () => {
  test.beforeEach(async () => {
    await database.reset();
    await database.seedCrmChannels();
  });

  test.afterAll(async () => {
    await database.disconnect();
  });

  test('stays hidden and unreadable without CRM permissions', async ({
    page,
    request,
  }) => {
    await activateAndLogin(request, page);
    const navigation = page.getByRole('navigation', {
      name: 'Navegación principal',
    });
    await expect(
      navigation.getByRole('link', { name: 'Ventas' }),
    ).toBeVisible();
    await expect(
      navigation.getByRole('link', { name: 'Clientes' }),
    ).toHaveCount(0);
    await page.goto('/crm');
    await expect(page.getByText('Sin permiso de lectura')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Nuevo contacto' }),
    ).toHaveCount(0);
  });

  test('creates, edits, finds, warns about duplicates and archives records', async ({
    page,
    request,
  }) => {
    await database.grantCrm(['crm.read', 'crm.manage']);
    await activateAndLogin(request, page);
    const suffix = String(Date.now()).slice(-6);
    const phone = uniqueNumber();
    const firstName = `Cliente E2E ${suffix}`;

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Clientes' })
      .click();
    await expect(page).toHaveURL('/crm');
    await expect(
      page.getByRole('heading', { name: 'Clientes y prospectos' }),
    ).toBeVisible();

    await createCustomer(page, firstName, phone);
    await expect(page).toHaveURL(/\/crm\/customers\/[0-9a-f-]{36}$/u);
    const main = page.locator('#main-content');
    await expect(main.getByRole('heading', { name: firstName })).toBeVisible();
    await expect(main.getByText('Prospecto').first()).toBeVisible();
    await expect(main.getByRole('cell', { name: phone })).toBeVisible();

    await main.getByRole('button', { name: 'Editar ficha' }).click();
    const edit = page.getByRole('dialog', { name: 'Editar ficha' });
    await edit.getByLabel('Localidad (opcional)').fill('Zona E2E');
    await edit.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(main.getByText('Cambios guardados.')).toBeVisible();
    await expect(main.getByText('Zona E2E')).toBeVisible();

    await page.goto('/crm');
    await page.getByLabel('Buscar', { exact: true }).fill(phone);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(
      page.getByRole('link', { name: `Abrir la ficha de ${firstName}` }),
    ).toBeVisible();

    const secondName = `Otra persona E2E ${suffix}`;
    await createCustomer(page, secondName, phone);
    const dialog = page.getByRole('dialog', {
      name: 'Nuevo contacto comercial',
    });
    await expect(dialog.getByText('Posible ficha duplicada.')).toBeVisible();
    await expect(
      dialog.getByRole('link', { name: new RegExp(firstName, 'u') }),
    ).toBeVisible();
    await dialog
      .getByRole('button', { name: 'Guardar de todos modos' })
      .click();
    await expect(main.getByRole('heading', { name: secondName })).toBeVisible();

    await main.getByRole('button', { name: 'Archivar' }).click();
    const archive = page.getByRole('dialog', {
      name: `Archivar ${secondName}`,
    });
    await archive.getByLabel('Motivo').fill('Prueba E2E');
    await archive.getByRole('button', { name: 'Archivar ficha' }).click();
    await expect(main.getByText('Ficha archivada.')).toBeVisible();
    await expect(
      main.getByRole('button', { name: 'Restaurar ficha' }),
    ).toBeVisible();

    await page.goto('/crm');
    await page.getByLabel('Buscar', { exact: true }).fill(suffix);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(
      page.getByRole('link', { name: `Abrir la ficha de ${secondName}` }),
    ).toHaveCount(0);
    await page.getByLabel('Incluir archivadas').check();
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(
      page.getByRole('link', { name: `Abrir la ficha de ${secondName}` }),
    ).toBeVisible();
  });

  test('lets a reader consult without editing controls', async ({
    page,
    request,
  }) => {
    await database.grantCrm(['crm.read']);
    await activateAndLogin(request, page);
    await page.goto('/crm');
    await expect(
      page.getByRole('heading', { name: 'Clientes y prospectos' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Nuevo contacto' }),
    ).toHaveCount(0);
    const link = page
      .getByRole('link', { name: /^Abrir la ficha de / })
      .first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(
      page.getByRole('heading', { name: 'Contactos' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Editar ficha' }),
    ).toHaveCount(0);
  });

  test('opens the WhatsApp chat and offers to write it down', async ({
    context,
    page,
    request,
  }) => {
    // The chat page is served here, so the test does not depend on WhatsApp.
    await context.route('https://wa.me/**', (route) =>
      route.fulfill({ body: 'WhatsApp', contentType: 'text/html' }),
    );
    await database.grantCrm(['crm.read', 'crm.manage']);
    await activateAndLogin(request, page);
    const phone = uniqueNumber();
    await page.goto('/crm');
    await createCustomer(page, `WhatsApp E2E ${phone}`, phone);
    const main = page.locator('#main-content');
    const link = main.getByRole('link', { name: /^Abrir en WhatsApp/u });
    await expect(link).toHaveAttribute('href', `https://wa.me/505${phone}`);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(
      main.getByText('Sin interacciones registradas.'),
    ).toBeVisible();

    const opened = context.waitForEvent('page');
    await link.focus();
    await page.keyboard.press('Enter');
    const chat = await opened;
    await expect(chat).toHaveURL(`https://wa.me/505${phone}`);
    await chat.close();

    // Opening the chat records nothing until a person writes it down.
    await expect(
      main.getByText('Sin interacciones registradas.'),
    ).toBeVisible();
    await main.getByRole('button', { name: 'Anotar conversación' }).click();
    const dialog = page.getByRole('dialog', { name: 'Registrar interacción' });
    await expect(dialog.getByLabel('Medio')).toHaveValue('WHATSAPP');
    await dialog.getByLabel('Resumen').fill('Preguntó por disponibilidad');
    await dialog.getByRole('button', { name: 'Registrar' }).click();
    await expect(main.getByText('Interacción registrada.')).toBeVisible();
    await expect(main.getByText('Preguntó por disponibilidad')).toBeVisible();
    await expect(
      main.getByRole('button', { name: 'Anotar conversación' }),
    ).toHaveCount(0);
  });

  test('asks for the country code when a WhatsApp number is incomplete', async ({
    page,
    request,
  }) => {
    await database.grantCrm(['crm.read', 'crm.manage']);
    await activateAndLogin(request, page);
    const phone = uniqueNumber();
    await page.goto('/crm');
    await createCustomer(page, `Incompleto E2E ${phone}`, `${phone}123`);
    const main = page.locator('#main-content');
    await expect(
      main.getByText('Número incompleto para WhatsApp.'),
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: /^Abrir en WhatsApp/u }),
    ).toHaveCount(0);
  });

  test('lets a reader open the chat without offering to record it', async ({
    context,
    page,
    request,
  }) => {
    await context.route('https://wa.me/**', (route) =>
      route.fulfill({ body: 'WhatsApp', contentType: 'text/html' }),
    );
    await database.grantCrm(['crm.read', 'crm.manage']);
    await activateAndLogin(request, page);
    const phone = uniqueNumber();
    await page.goto('/crm');
    await createCustomer(page, `Lectura E2E ${phone}`, phone);
    await expect(page).toHaveURL(/\/crm\/customers\/[0-9a-f-]{36}$/u);
    await database.reset();
    await database.grantCrm(['crm.read']);
    const customerUrl = page.url();
    await activateAndLogin(request, page);
    await page.goto(customerUrl);
    const main = page.locator('#main-content');
    const opened = context.waitForEvent('page');
    await main.getByRole('link', { name: /^Abrir en WhatsApp/u }).click();
    await (await opened).close();
    await expect(
      main.getByRole('button', { name: 'Anotar conversación' }),
    ).toHaveCount(0);
  });

  test.describe('on a 390 px phone', () => {
    test.use({ viewport: { height: 844, width: 390 } });

    for (const scheme of ['light', 'dark'] as const) {
      test(`keeps the directory and form inside the viewport (${scheme})`, async ({
        page,
        request,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await database.grantCrm(['crm.read', 'crm.manage']);
        await activateAndLogin(request, page);
        await page.goto('/crm');
        await page.waitForLoadState('networkidle');
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
        await page.getByRole('button', { name: 'Nuevo contacto' }).click();
        const dialog = page.getByRole('dialog', {
          name: 'Nuevo contacto comercial',
        });
        await dialog.getByRole('button', { name: 'Agregar contacto' }).click();
        await expect(dialog.getByLabel('Valor del contacto 1')).toBeVisible();
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Nuevo contacto' }),
        ).toBeFocused();
      });

      test(`keeps the WhatsApp link and prompt inside the viewport (${scheme})`, async ({
        context,
        page,
        request,
      }) => {
        await context.route('https://wa.me/**', (route) =>
          route.fulfill({ body: 'WhatsApp', contentType: 'text/html' }),
        );
        await page.emulateMedia({ colorScheme: scheme });
        await database.grantCrm(['crm.read', 'crm.manage']);
        await activateAndLogin(request, page);
        const phone = uniqueNumber();
        await page.goto('/crm');
        await createCustomer(page, `Móvil E2E ${phone}`, phone);
        const main = page.locator('#main-content');
        const opened = context.waitForEvent('page');
        await main.getByRole('link', { name: /^Abrir en WhatsApp/u }).click();
        await (await opened).close();
        await expect(
          main.getByRole('button', { name: 'Anotar conversación' }),
        ).toBeVisible();
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
      });
    }
  });
});
