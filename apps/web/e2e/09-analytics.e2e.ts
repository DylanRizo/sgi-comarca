import { expect, test, type Page } from '@playwright/test';
import type { CurrentSessionData, SalesAnalytics } from '@sgi/contracts';

const apiUrl = process.env.SGI_E2E_API_URL ?? 'http://localhost:3101';

async function mockAnalytics(page: Page, canReadFinances: boolean) {
  const permissions = ['analytics.read', 'sales.read'];
  if (canReadFinances) permissions.push('finances.read');

  const session: CurrentSessionData = {
    absoluteExpiresAt: '2026-12-01T08:00:00Z',
    displayName: 'Usuario de prueba',
    identifier: 'analytics-test',
    idleExpiresAt: '2026-12-01T02:00:00Z',
    permissions,
    status: 'ACTIVE',
    userId: 'analytics-test',
  };
  const analytics: SalesAnalytics = {
    averageTicket: canReadFinances ? '200.00' : null,
    byChannel: [],
    bySeller: [],
    cost: canReadFinances ? '250.00' : null,
    granularity: 'day',
    grossProfit: canReadFinances ? '150.00' : null,
    marginCoverage: {
      coveredLines: 2,
      excludedLines: 0,
      ratio: '1.0000',
      totalLines: 2,
    },
    marginRatio: canReadFinances ? '0.3750' : null,
    periods: ['0.1', '0.2'].map((unitsSold, index) => ({
      period: `2026-11-${String(29 + index)}`,
      revenue: canReadFinances ? '200.00' : null,
      saleCount: 1,
      unitsSold,
    })),
    saleCount: 2,
    topProducts: [],
    totalRevenue: canReadFinances ? '400.00' : null,
  };
  const meta = { requestId: 'analytics-test' };
  await page.route(`${apiUrl}/api/v1/auth/session`, (route) =>
    route.fulfill({ json: { data: session, meta } }),
  );
  await page.route(`${apiUrl}/api/v1/analytics/sales?*`, (route) =>
    route.fulfill({ json: { data: analytics, meta } }),
  );
}

function waitForSalesQuery(page: Page) {
  return page.waitForRequest((request) =>
    request.url().startsWith(`${apiUrl}/api/v1/analytics/sales?`),
  );
}

test.use({ viewport: { height: 844, width: 390 } });

test('uses inclusive quick ranges and keeps the financial KPIs readable on mobile', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-01T01:00:00Z'));
  await mockAnalytics(page, true);

  const initial = waitForSalesQuery(page);
  await page.goto('/analytics');
  expect(
    Object.fromEntries(new URL((await initial).url()).searchParams),
  ).toEqual({
    from: '2026-11-01',
    granularity: 'day',
    to: '2026-11-30',
  });
  await expect(page.getByRole('button', { name: '30 días' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const quickRange = waitForSalesQuery(page);
  await page.getByRole('button', { name: '7 días' }).click();
  expect(
    Object.fromEntries(new URL((await quickRange).url()).searchParams),
  ).toEqual({
    from: '2026-11-24',
    granularity: 'day',
    to: '2026-11-30',
  });

  const revenue = page.getByRole('tab', { name: /^Ingresos/ });
  await expect(revenue).toContainText('0.3 u');
  const metrics = page.getByRole('tablist', { name: 'Métricas del periodo' });
  for (const amount of ['C$400.00', 'C$200.00']) {
    const value = metrics.getByText(amount, { exact: true });
    await expect(value).toBeVisible();
    expect(
      await value.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      }),
    ).toBe(1);
  }
  expect(
    await metrics.evaluate((element) => element.scrollWidth),
  ).toBeLessThanOrEqual(
    await metrics.evaluate((element) => element.clientWidth),
  );
});

test('shows exact unit totals without financial access', async ({ page }) => {
  await mockAnalytics(page, false);
  await page.goto('/analytics');
  await expect(
    page.getByRole('tab', { name: /^Unidades vendidas/ }),
  ).toContainText('0.3 u');
  await expect(page.getByRole('tab', { name: /^Ingresos/ })).toHaveCount(0);
});
