import { createDatabaseClient } from '@sgi/database';

const labDatabase =
  /^postgresql:\/\/mcp_lab:[a-f0-9]{64}@127\.0\.0\.1:([1-9][0-9]{3,4})\/mcp_lab_catalog$/u;
const readerHash =
  /^\$argon2id\$v=19\$m=65536,p=4,t=3\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/u;

export function assertLabTarget(databaseUrl: string, passwordHash: string) {
  const match = labDatabase.exec(databaseUrl);
  if (!match || Number(match[1]) > 65535 || !readerHash.test(passwordHash)) {
    throw new Error(
      'Expected the disposable MCP database and a dedicated Argon2id credential.',
    );
  }
}

export async function prepareSyntheticCatalog(
  databaseUrl: string,
  passwordHash: string,
) {
  assertLabTarget(databaseUrl, passwordHash);
  const db = createDatabaseClient(databaseUrl);
  try {
    return await db.$transaction(
      async (tx) => {
        const [target] = await tx.$queryRaw<{ isolated: boolean }[]>`
        SELECT current_database()='mcp_lab_catalog' AND current_user='mcp_lab'
          AND inet_server_addr()='127.0.0.1'::inet
          AND inet_server_port()=${Number(new URL(databaseUrl).port)}::int
          AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999
          AND NOT EXISTS (SELECT 1 FROM users)
          AND NOT EXISTS (SELECT 1 FROM products)
          AND NOT EXISTS (SELECT 1 FROM warehouses)
          AND NOT EXISTS (SELECT 1 FROM permissions)
          AND NOT EXISTS (SELECT 1 FROM audit_logs) AS isolated
      `;
        if (!target?.isolated)
          throw new Error('Refusing a nonempty or unexpected database.');
        const reader = await tx.user.create({
          select: { id: true },
          data: {
            loginIdentifier: 'piloto',
            displayName: 'Catálogo de prueba',
            status: 'ACTIVE',
            activatedAt: new Date(),
            passwordCredential: { create: { passwordHash } },
            userPermissions: {
              create: {
                effect: 'GRANT',
                permission: {
                  create: {
                    code: 'inventory.read',
                    description: 'Consultar existencias ficticias',
                  },
                },
              },
            },
          },
        });
        const first = await tx.warehouse.create({
          data: { code: 'LAB-A', name: 'Prueba A' },
        });
        const second = await tx.warehouse.create({
          data: { code: 'LAB-B', name: 'Prueba B' },
        });
        const blue = await tx.product.create({
          data: { code: 'MCP-1', name: 'Camiseta de prueba azul' },
        });
        const green = await tx.product.create({
          data: { code: 'MCP-10', name: 'Camiseta de prueba verde' },
        });
        await tx.product.create({
          data: { code: 'MCP-0', name: 'Producto de prueba sin existencias' },
        });
        for (const [productId, warehouseId, quantity, currentUnitPrice] of [
          [blue.id, first.id, '2.25', '300.00'],
          [blue.id, second.id, '1.50', '301.00'],
          [green.id, first.id, '5', '300.00'],
        ] as const) {
          await tx.inventoryBalance.create({
            data: { productId, warehouseId, quantity, currentUnitPrice },
          });
          await tx.inventoryMovement.create({
            data: {
              productId,
              warehouseId,
              type: 'INITIAL_BALANCE',
              sourceType: 'MCP_LAB',
              balanceBefore: '0',
              balanceAfter: quantity,
              quantityDelta: quantity,
              occurredAt: new Date(),
            },
          });
        }
        await tx.auditLog.create({
          data: {
            action: 'MCP_LAB_INITIALIZED',
            entityType: 'MCP_LAB',
            metadata: {
              products: 3,
              movements: 3,
              readers: 1,
              permission: 'inventory.read',
            },
          },
        });
        return reader.id;
      },
      { isolationLevel: 'Serializable', timeout: 15000 },
    );
  } finally {
    await db.$disconnect();
  }
}
