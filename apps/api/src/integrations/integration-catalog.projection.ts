import type {
  IntegrationCatalogItem,
  IntegrationPriceIssue,
  ProductInventoryView,
} from '@sgi/contracts';

// Prisma supplies canonical NUMERIC(18,2) strings. Converting to a JS number
// here could collapse distinct prices from two warehouses into one quote.
function normalizedPrice(value: string): string {
  const [whole, fraction = ''] = value.split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}

/**
 * Projects an inventory read into what an external publisher may see.
 *
 * A product only gets a publishable price when every warehouse that holds it
 * agrees on one and none is flagged for review. Anything else returns
 * `unitPrice: null` with the reason, so the publisher can hold the listing back
 * instead of guessing which price is right.
 */
export function projectCatalogItem(
  view: ProductInventoryView,
): IntegrationCatalogItem {
  const stocked = view.balances.filter(
    (balance) => Number(balance.quantity) > 0,
  );

  let priceIssue: IntegrationPriceIssue | null = null;
  if (
    stocked.length === 0 ||
    stocked.some((balance) => balance.currentUnitPrice === null)
  ) {
    priceIssue = 'MISSING';
  }
  if (stocked.some((balance) => balance.priceReviewRequired)) {
    priceIssue = 'REVIEW';
  }

  let unitPrice: string | null = null;
  if (!priceIssue) {
    const prices = new Set(
      stocked.map((balance) =>
        normalizedPrice(balance.currentUnitPrice as string),
      ),
    );
    if (prices.size === 1) {
      unitPrice = [...prices][0] ?? null;
    } else {
      priceIssue = 'MIXED';
    }
  }

  return {
    code: view.product.code,
    description: view.product.description,
    name: view.product.name,
    priceIssue,
    totalQuantity: view.totalQuantity,
    unitPrice,
  };
}
