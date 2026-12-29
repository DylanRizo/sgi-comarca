import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import {
  chatGptCallback,
  chatGptClientId,
  chatGptLinkPath,
  chatGptResourcePath,
  chatGptScope,
} from '@sgi/contracts';
import { randomUUID } from 'node:crypto';
import { AuthenticationDatabase } from './support/authentication-database.js';

const apiUrl = process.env.SGI_E2E_API_URL ?? 'http://localhost:3101';
const webUrl = process.env.SGI_E2E_WEB_URL ?? 'http://localhost:3100';
const database = new AuthenticationDatabase();

async function login(
  request: APIRequestContext,
  page: Page,
  returnUrl?: string,
) {
  const token = await database.createInvitation();
  expect(
    (
      await request.post(`${apiUrl}/api/v1/auth/activate`, {
        data: { password: 'calm river orchard lantern', token },
        headers: { Origin: webUrl },
      })
    ).status(),
  ).toBe(201);
  await page.goto(returnUrl ?? '/login');
  await page.getByLabel('Usuario').fill('dylan');
  await page.getByLabel('Contraseña').fill('calm river orchard lantern');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(returnUrl ?? '/app');
}

const readCatalog = (request: APIRequestContext, secret: string) =>
  request.get(`${apiUrl}/api/v1/integrations/catalog`, {
    headers: { Authorization: `Bearer ${secret}` },
  });

test.describe('Integration keys', () => {
  test.beforeEach(async () => {
    await database.reset();
  });

  test.afterAll(async () => database.disconnect());

  test('ChatGPT shows the catalog limits, requires a decision and allows revocation', async ({
    page,
    request,
  }) => {
    const resource = apiUrl + chatGptResourcePath;
    const state = randomUUID();
    const query = new URLSearchParams({
      client_id: chatGptClientId,
      redirect_uri: chatGptCallback,
      resource,
      scope: chatGptScope,
      response_type: 'code',
      code_challenge: 'A'.repeat(43),
      code_challenge_method: 'S256',
      state,
    });
    const url = chatGptLinkPath + '?' + query.toString();
    await login(request, page, url);
    await expect(
      page.getByText('La conexión con ChatGPT no está disponible.'),
    ).toBeVisible();
    const id = randomUUID();
    let connected = false;
    const decisions: boolean[] = [];
    let availableCatalog = false;
    // Stub only the OAuth exchange and the external callback. Never send the browser to ChatGPT.
    await page.route('https://chatgpt.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<p>Retorno simulado</p>',
      }),
    );
    await page.route(resource + '/**', async (route) => {
      const req = route.request();
      const headers = {
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Origin': webUrl,
      };
      const meta = { requestId: randomUUID() };
      if (req.url() === resource + '/status') {
        const connection = connected
          ? {
              id,
              phase: 'connected',
              expiresAt: new Date(Date.now() + 600000).toISOString(),
            }
          : null;
        return route.fulfill({
          headers,
          json: {
            data: {
              enabled: true,
              connection,
              ...(availableCatalog ? { availableCatalog: true } : {}),
            },
            meta,
          },
        });
      }
      expect(Boolean(req.headers()['x-csrf-token'])).toBe(true);
      if (req.url() === resource + '/authorize') {
        const decision = req.postDataJSON() as { approved: boolean };
        expect(decision).toMatchObject(Object.fromEntries(query));
        expect(decision).not.toHaveProperty('ui_locales');
        if (availableCatalog)
          expect(decision).toHaveProperty('availableCatalog', true);
        else expect(decision).not.toHaveProperty('availableCatalog');
        decisions.push(decision.approved);
        connected = decision.approved;
        const params = new URLSearchParams({
          iss: apiUrl,
          state,
          ...(connected ? { code: 'synthetic' } : { error: 'access_denied' }),
        });
        return route.fulfill({
          headers,
          json: {
            data: { redirectUrl: chatGptCallback + '?' + params.toString() },
            meta,
          },
        });
      }
      expect(req.url()).toBe(resource + '/' + id + '/revoke');
      connected = false;
      return route.fulfill({ headers, status: 204 });
    });
    for (const extra of [
      '&scope=extra',
      '&ui_locales=es-419&scope=extra',
      '&ui_locales=es&ui_locales=en',
      '&ui_locales=es-419&unknown=value',
      '&ui_locales=invalid%0Avalue',
    ]) {
      await page.goto(url + extra);
      await expect(
        page.getByText(/No se puede autorizar esta solicitud/u),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: /Permitir lectura/u }),
      ).toHaveCount(0);
    }
    for (const name of ['Rechazar', 'Permitir lectura por 10 minutos']) {
      availableCatalog = name !== 'Rechazar';
      await page.goto(name === 'Rechazar' ? url : url + '&ui_locales=es-419');
      await expect(page.getByText(/Precio de venta o un aviso/u)).toBeVisible();
      await expect(page.getByText(/Cantidad total disponible/u)).toBeVisible();
      await expect(page.getByText('Todo el catálogo disponible')).toHaveCount(
        availableCatalog ? 1 : 0,
      );
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.getByText('Retorno simulado')).toBeVisible();
    }
    expect(decisions).toEqual([false, true]);
    await page.goto('/account');
    await page
      .getByRole('button', { name: 'Revocar acceso de ChatGPT' })
      .click();
    await expect(page.getByText('Acceso de ChatGPT revocado.')).toBeVisible();
    expect(connected).toBe(false);
  });

  test('shows a key once, lets a program read with it and stops it on revocation', async ({
    page,
    request,
  }) => {
    // Unique per run: keys belong to dylan, whom reset() never deletes.
    const name = `Bot E2E ${String(Date.now())}`;
    await login(request, page);
    await page.getByRole('link', { name: 'Integraciones' }).click();
    await expect(page).toHaveURL('/settings/integrations');

    await page.getByLabel('Nombre').fill(name);
    await page.getByRole('button', { name: 'Crear llave' }).click();
    const secretField = page.getByLabel('Llave de integración');
    await expect(secretField).toBeVisible();
    const secret = await secretField.inputValue();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/u);

    // The key works from outside the browser session, as the publisher uses it.
    expect((await readCatalog(request, secret)).status()).toBe(200);

    await page.getByRole('button', { name: 'Ya la guardé' }).click();
    await expect(secretField).toHaveCount(0);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('Activa');
    await expect(row).toContainText(`Empieza por ${secret.slice(0, 8)}`);
    // Once dismissed, the full secret is never rendered again.
    await expect(page.getByText(secret)).toHaveCount(0);

    page.once('dialog', (dialog) => void dialog.accept());
    await row.getByRole('button', { name: 'Revocar' }).click();
    await expect(row).toContainText('Revocada');
    expect((await readCatalog(request, secret)).status()).toBe(401);
  });

  test('issues an assistant key that is separate from the publisher catalog', async ({
    page,
    request,
  }) => {
    const name = `Asistente E2E ${String(Date.now())}`;
    await login(request, page);
    await page.goto('/settings/integrations');
    await page.getByLabel('Uso de la llave').selectOption('assistant');
    // The bot's suggested name must not label an assistant key.
    await expect(page.getByLabel('Nombre')).toHaveValue('');
    await expect(page.getByText(/no modifica nada/u)).toBeVisible();
    await page.getByLabel('Nombre').fill(name);
    await page.getByRole('button', { name: 'Crear llave' }).click();
    const secret = await page.getByLabel('Llave de integración').inputValue();
    expect((await readCatalog(request, secret)).status()).toBe(403);
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText(
      'Asistente de IA',
    );

    await page.getByLabel('Uso de la llave').selectOption('finance');
    await expect(page.getByText(/Son datos privados/u)).toBeVisible();
    await page.getByLabel('Nombre').fill(`${name} finanzas`);
    await page.getByRole('button', { name: 'Crear llave' }).click();
    await expect(
      page.getByRole('row').filter({ hasText: `${name} finanzas` }),
    ).toContainText('Asistente con finanzas');

    // What this key records cannot be deleted, so it expires sooner.
    await page.getByLabel('Uso de la llave').selectOption('finance-write');
    await expect(page.getByText(/no se puede borrar/u)).toBeVisible();
    await expect(page.getByLabel('Caduca en (días)')).toHaveAttribute(
      'max',
      '30',
    );
    await expect(page.getByLabel('Caduca en (días)')).toHaveValue('30');
    await page.getByLabel('Nombre').fill(`${name} registro`);
    await page.getByRole('button', { name: 'Crear llave' }).click();
    await expect(
      page.getByRole('row').filter({ hasText: `${name} registro` }),
    ).toContainText('Asistente que registra finanzas');
  });

  test('connects a bot installation and respects listing action eligibility', async ({
    page,
    request,
  }) => {
    await login(request, page);
    await page.goto('/settings/integrations');
    await page.getByLabel('Uso de la llave').selectOption('bot');
    await page
      .getByLabel('Identificador de la instalación')
      .fill('e2e-monitor');
    await page.getByRole('button', { name: 'Crear llave' }).click();
    const secretField = page.getByLabel('Llave de integración');
    await expect(secretField).toBeVisible();
    const secret = await secretField.inputValue();
    expect((await readCatalog(request, secret)).status()).toBe(403);
    const sync = await request.post(
      `${apiUrl}/api/v1/integrations/marketplace-bot/sync`,
      {
        data: {
          botVersion: 'e2e',
          commandProtocolVersion: 1,
          instanceKey: 'e2e-monitor',
          instanceName: 'Instalación de prueba',
          snapshot: {
            alerts: [
              {
                account: 'Dylan Steven',
                code: 'COOLDOWN_ACTIVE',
                createdAt: '2026-11-18T09:10:00Z',
                id: 'alert-e2e',
                message: 'Cuenta en enfriamiento temporal',
                severity: 'warning',
              },
            ],
            leads: { awaitingReply: 3 },
            listings: {
              items: [
                {
                  key: 'twin',
                  title: 'Producto gemelo',
                  status: 'in_stock',
                  isExactTwin: true,
                },
                {
                  key: 'missing',
                  title: 'Producto sin estado',
                  isExactTwin: false,
                },
                {
                  key: 'legacy',
                  title: 'Producto sin verificar',
                  status: 'active',
                },
                {
                  key: 'unique',
                  title: 'Producto disponible',
                  status: 'in_stock',
                  isExactTwin: false,
                },
                {
                  key: 'delete-rec',
                  title: 'Producto sugerido para eliminar',
                  status: 'in_stock',
                  isExactTwin: false,
                  executable: true,
                  recommendation: 'delete',
                  recommendationLabel: 'Eliminar',
                },
                {
                  key: 'queued-action',
                  title: 'Producto con acción en cola',
                  status: 'in_stock',
                  isExactTwin: false,
                  pendingAction: 'renew',
                  pendingActionId: 77,
                },
              ],
            },
            queue: {
              upcoming: [
                {
                  account: 'Dylan Steven',
                  approved: false,
                  id: 'queue-e2e',
                  name: 'Calcetas de compresión',
                  scheduledAt: '2099-11-20T15:30:00',
                  status: 'planned',
                },
                {
                  account: 'Dylan Steven',
                  approved: true,
                  id: 'queue-retry',
                  name: 'Guantes de gimnasio',
                  scheduledAt: '2099-11-20T17:30:00',
                  status: 'retry',
                },
                {
                  account: 'Dylan Steven',
                  approved: true,
                  id: 'queue-running',
                  name: 'Camisa en curso',
                  scheduledAt: '2099-11-20T11:30:00',
                  status: 'running',
                },
              ],
            },
            schedule: {
              activeDays: [0, 1, 2, 3, 4],
              botTime: '2026-11-18T09:15',
              endTime: '18:00',
              intervalMinutes: 180,
              maxPerDay: 3,
              startTime: '09:00',
            },
            worker: { enabled: true },
          },
        },
        headers: { Authorization: `Bearer ${secret}` },
      },
    );
    expect(sync.status()).toBe(200);
    expect((await sync.json()).data.pendingCommands).toEqual([]);

    await page.getByRole('link', { name: 'Monitor Bot Marketplace' }).click();
    await expect(page).toHaveURL('/settings/marketplace-bot');
    await expect(
      page.getByText('Instalación de prueba', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('En línea', { exact: true })).toBeVisible();

    const botState = `${apiUrl}/api/v1/integrations/marketplace-bot`;
    await page.route(botState, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: { instances: { connection: string }[] };
      };
      for (const instance of body.data.instances) {
        instance.connection = 'RESTING';
      }
      await route.fulfill({ json: body, response });
    });
    await page.getByRole('button', { name: 'Actualizar ahora' }).click();
    await expect(
      page.getByText('En pausa nocturna', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('Una orden sin entregar vence a las 2 horas'),
    ).toHaveCount(
      process.env.MARKETPLACE_BOT_CONTROL_ENABLED === 'true' ? 1 : 0,
    );
    await page.unroute(botState);
    await page.getByRole('button', { name: 'Actualizar ahora' }).click();
    await expect(page.getByText('En línea', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Horario de publicación' }),
    ).toBeVisible();
    await expect(
      page.getByText('Lun, Mar, Mié, Jue, Vie · 09:00 a 18:00'),
    ).toBeVisible();

    const queued = page
      .getByRole('article')
      .filter({ hasText: 'Calcetas de compresión' });
    const retrying = page
      .getByRole('article')
      .filter({ hasText: 'Guantes de gimnasio' });
    const running = page
      .getByRole('article')
      .filter({ hasText: 'Camisa en curso' });
    await expect(queued).toContainText('Por aprobar');
    await expect(
      retrying.locator('.status-badge', { hasText: 'Reintento' }),
    ).toHaveAttribute('data-tone', 'warning');
    await expect(running.locator('.bot-card-footer')).toHaveCount(0);

    await page
      .getByRole('group', { name: 'Filtrar cola por estado' })
      .getByRole('button', { name: 'Reintento' })
      .click();
    await expect(retrying).toBeVisible();
    await expect(queued).toHaveCount(0);
    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect(queued).toBeVisible();

    // Clicking "Alertas abiertas" focuses the persistent alerts rail without switching tabs.
    await page.getByRole('button', { name: /Alertas abiertas/u }).click();
    await expect(page.locator('#bot-alerts-rail')).toBeFocused();
    await expect(
      page.getByRole('tab', { name: /^Cola y Calendario\b/u }),
    ).toHaveAttribute('aria-selected', 'true');

    if (process.env.MARKETPLACE_BOT_CONTROL_ENABLED === 'true') {
      const sideRail = page.getByRole('complementary', {
        name: 'Cuentas, horario y alertas del bot',
      });
      await sideRail.getByRole('button', { name: 'Cambiar horario' }).click();
      await sideRail.getByLabel('Hasta').fill('08:00');
      await sideRail.getByRole('button', { name: 'Guardar horario' }).click();
      await expect(
        sideRail.getByText(
          'La hora final debe ser posterior a la hora inicial.',
        ),
      ).toBeVisible();
      await sideRail.getByRole('button', { name: 'Cancelar' }).click();
      await queued.getByRole('button', { name: 'Mover' }).click();
      await expect(
        queued.getByRole('button', { name: 'Guardar' }),
      ).toBeDisabled();
      await expect(
        queued.getByRole('button', { name: 'Cerrar' }),
      ).toBeVisible();
    } else {
      await expect(
        page.getByRole('button', { name: 'Cambiar horario' }),
      ).toHaveCount(0);
      await expect(queued.getByRole('button')).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'Control remoto deshabilitado' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: /pausar bot/i }),
      ).toHaveCount(0);
    }

    await page.getByRole('tab', { name: /^Anuncios\b/u }).click();
    const twin = page
      .getByRole('article')
      .filter({ hasText: 'Producto gemelo' });
    const unknown = page
      .getByRole('article')
      .filter({ hasText: 'Producto sin estado' });
    const legacy = page
      .getByRole('article')
      .filter({ hasText: 'Producto sin verificar' });
    const available = page
      .getByRole('article')
      .filter({ hasText: 'Producto disponible' });
    const deleteRecommended = page
      .getByRole('article')
      .filter({ hasText: 'Producto sugerido para eliminar' });
    const queuedAction = page
      .getByRole('article')
      .filter({ hasText: 'Producto con acción en cola' });
    for (const card of [twin, unknown, legacy]) {
      await expect(card).toBeVisible();
      await expect(card.getByRole('button')).toHaveCount(0);
    }
    await expect(unknown).toContainText('Estado: desconocido');
    await expect(queuedAction).toBeVisible();
    await page.getByLabel('Buscar anuncio').fill('disponible');
    await expect(available).toBeVisible();
    await expect(twin).toHaveCount(0);
    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect(twin).toBeVisible();
    if (process.env.MARKETPLACE_BOT_CONTROL_ENABLED === 'true') {
      await expect(twin).toContainText('Solo en Facebook');
      await expect(legacy).toContainText('Pendiente de verificar');
      const markOut = available.getByRole('button', { name: 'Marcar agotado' });
      await expect(markOut).toBeVisible();
      await expect(markOut).not.toHaveAttribute('data-emphasis', 'primary');
      const deleteBtn = deleteRecommended.getByRole('button', {
        name: 'Eliminar',
      });
      await expect(deleteBtn).toHaveAttribute('data-emphasis', 'danger');
      const cancelActionBtn = queuedAction.getByRole('button', {
        name: 'Cancelar acción',
      });
      await expect(cancelActionBtn).toBeVisible();
      await expect(cancelActionBtn).toHaveAttribute('data-emphasis', 'danger');
    } else {
      await expect(queuedAction.getByRole('button')).toHaveCount(0);
      await expect(available.getByRole('button')).toHaveCount(0);
    }

    // Mobile 390px check: no horizontal overflow on the split console.
    await page.setViewportSize({ height: 844, width: 390 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
  });

  test('hides integrations and admin bot commands from a seller without integrations.manage', async ({
    page,
    request,
  }) => {
    await database.denyIntegrationsManage();
    await login(request, page);
    await expect(page.getByRole('link', { name: 'Integraciones' })).toHaveCount(
      0,
    );
    await page.goto('/settings/integrations');
    await expect(
      page.getByText('requiere el permiso de administración de integraciones'),
    ).toBeVisible();

    await page.goto('/settings/marketplace-bot');
    await expect(
      page.getByRole('heading', { name: 'Vista de consulta para vendedores' }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Comandos\b/u })).toHaveCount(
      0,
    );
    await expect(
      page.getByText(/órdenes en vuelo|orden en vuelo/u),
    ).toHaveCount(0);
  });
});
