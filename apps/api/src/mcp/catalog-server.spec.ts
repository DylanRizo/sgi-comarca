import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { appConfig } from '../config/app.config.js';
import { createCatalogServer } from './catalog-server.js';
import { localPilotEnabled } from './mcp-local.guard.js';

describe('MCP local pilot', () => {
  it('requires explicit opt-in, a loopback API and database, and no proxy', () => {
    const defaults = appConfig();
    const config = {
      ...defaults,
      nodeEnvironment: 'test',
      apiOrigin: 'http://127.0.0.1:3001',
      databaseUrl: 'postgresql://localhost:5433/test',
      trustProxyHops: 0,
      integrationKeys: { ...defaults.integrationKeys, enabled: true },
      mcpLocalKeyId: randomUUID(),
    };
    expect(localPilotEnabled(config)).toBe(true);
    for (const change of [
      { mcpLocalKeyId: null },
      { mcpLocalKeyId: 'invalid' },
      { nodeEnvironment: 'production' },
      { nodeEnvironment: 'staging' },
      { apiOrigin: 'https://example.org' },
      { databaseUrl: 'postgresql://example.org/test' },
      { databaseUrl: 'postgresql://localhost/test?host=example.org' },
      { trustProxyHops: 1 },
      { integrationKeys: { ...config.integrationKeys, enabled: false } },
    ]) {
      expect(localPilotEnabled({ ...config, ...change })).toBe(false);
    }
  });

  it.each(['read', 'audit'])(
    'withholds results and internal details after a failed %s',
    async (failure) => {
      const fail = () => {
        throw new Error('PRIVATE_FAILURE');
      };
      const list = vi.fn(async () => {
        if (failure === 'read') fail();
        return {
          items: [
            {
              name: 'PRIVATE_ITEM',
              code: 'X',
              description: null,
              totalQuantity: '1',
              unitPrice: null,
              priceIssue: 'MISSING' as const,
            },
          ],
          pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
        };
      });
      const audit = vi.fn(async () => {
        fail();
      });
      const server = createCatalogServer({ list }, audit);
      const client = new Client({ name: 'test', version: '1.0.0' });
      const [a, b] = InMemoryTransport.createLinkedPair();
      try {
        await server.connect(a);
        await client.connect(b);
        const result = await client.callTool({
          name: 'get_available_products',
          arguments: {},
        });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toBeUndefined();
        expect(JSON.stringify(result)).not.toContain('PRIVATE');
        expect(list).toHaveBeenCalledOnce();
        expect(audit).toHaveBeenCalledTimes(failure === 'audit' ? 1 : 0);
      } finally {
        await client.close();
        await server.close();
      }
    },
  );
});
