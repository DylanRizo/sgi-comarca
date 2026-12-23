import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it, vi } from 'vitest';

import { appConfig } from '../config/app.config.js';
import { createCatalogServer } from './catalog-server.js';
import { mcpKeyAccess } from './mcp-key-access.guard.js';

describe('MCP catalog', () => {
  const defaults = appConfig();
  const integrationKeys = { ...defaults.integrationKeys, enabled: true };

  it('opens assistant keys locally only on opt-in, a loopback API and database, and no proxy', () => {
    const config = {
      ...defaults,
      nodeEnvironment: 'test',
      apiOrigin: 'http://127.0.0.1:3001',
      databaseUrl: 'postgresql://localhost:5433/test',
      trustProxyHops: 0,
      integrationKeys,
      mcpKeysEnabled: true,
    };
    expect(mcpKeyAccess(config)).toBe('local');
    for (const change of [
      { mcpKeysEnabled: false },
      { nodeEnvironment: 'production' },
      { nodeEnvironment: 'staging' },
      { apiOrigin: 'https://example.org' },
      { databaseUrl: 'postgresql://example.org/test' },
      { databaseUrl: 'postgresql://localhost/test?host=example.org' },
      { trustProxyHops: 1 },
      { integrationKeys: defaults.integrationKeys },
    ])
      expect(mcpKeyAccess({ ...config, ...change })).toBeNull();
  });

  it('opens assistant keys remotely only in the designated staging service and database', () => {
    const databaseUrl =
      'postgresql://sgi_staging_owner@ep-example.c-2.us-east-1.aws.neon.tech/sgi_comarca_staging?sslmode=verify-full&channel_binding=require';
    const config = {
      ...defaults,
      nodeEnvironment: 'production',
      apiOrigin: 'https://api-sgi.lacomarcanic.com',
      renderOrigin: 'https://sgi-comarca-api-staging.onrender.com',
      databaseUrl,
      trustProxyHops: 1,
      integrationKeys,
      mcpKeysEnabled: true,
    };
    expect(mcpKeyAccess(config)).toBe('staging');
    const primary = databaseUrl
      .replace('sgi_staging_owner', 'neondb_owner')
      .replace('sgi_comarca_staging', 'neondb');
    expect(mcpKeyAccess({ ...config, databaseUrl: primary })).toBe('staging');
    for (const change of [
      { mcpKeysEnabled: false },
      { integrationKeys: defaults.integrationKeys },
      { nodeEnvironment: 'test' },
      { renderOrigin: undefined },
      { renderOrigin: 'https://production.onrender.com' },
      { apiOrigin: 'https://api.example.test' },
      ...[
        databaseUrl.replace('sgi_comarca_staging', 'production'),
        databaseUrl.replace('sgi_staging_owner', 'other'),
        // Each role belongs to one database.
        databaseUrl.replace('sgi_staging_owner', 'neondb_owner'),
        primary.replace('verify-full', 'require'),
        databaseUrl.replace('verify-full', 'require'),
        databaseUrl.replace('.neon.tech', '.example.test'),
        databaseUrl + '&host=localhost',
        'not a url',
      ].map((databaseUrl) => ({ databaseUrl })),
    ])
      expect(mcpKeyAccess({ ...config, ...change })).toBeNull();
  });

  it('offers only paginated read tools for the available staging catalog', async () => {
    const list = vi.fn(async () => ({
      items: [
        {
          code: 'A',
          name: 'Example',
          description: 'not for export',
          totalQuantity: '1',
          unitPrice: null,
          priceIssue: 'REVIEW' as const,
        },
      ],
      pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    }));
    const audit = vi.fn(async () => {});
    const server = createCatalogServer({ list }, audit, {
      products: 'staging-available',
    });
    const client = new Client({ name: 'test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(a);
      await client.connect(b);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_available_products',
        'get_stock',
        'search_products',
      ]);
      expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
      const result = await client.callTool({
        name: 'get_available_products',
        arguments: { pageSize: 25 },
      });
      expect(result.structuredContent).toMatchObject({
        items: [{ code: 'A', priceIssue: 'REVIEW', unitPrice: null }],
      });
      expect(JSON.stringify(result)).not.toContain('not for export');
      expect(audit).toHaveBeenCalledWith('get_available_products', 1, 1);
      await client.callTool({
        name: 'get_available_products',
        arguments: { pageSize: 26 },
      });
      expect(list).toHaveBeenCalledOnce();
      await client.callTool({
        name: 'search_products',
        arguments: { query: 'test', page: 2, pageSize: 25 },
      });
      expect(list).toHaveBeenLastCalledWith(
        { page: 2, pageSize: 25 },
        { search: 'test' },
      );
      expect(audit).toHaveBeenCalledWith('search_products', 2, 1);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('never looks up an unapproved code or returns a mismatched catalog row', async () => {
    const list = vi.fn(async () => ({
      items: [
        {
          code: 'OTHER',
          name: 'Private row',
          description: null,
          totalQuantity: '5',
          unitPrice: '100.00',
          priceIssue: null,
        },
      ],
      pagination: { page: 1, pageSize: 1, totalItems: 1, totalPages: 1 },
    }));
    const audit = vi.fn(async () => {});
    const server = createCatalogServer({ list }, audit, {
      products: ['ALLOWED'],
    });
    const client = new Client({ name: 'test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(a);
      await client.connect(b);
      const lookup = (code: string) =>
        client.callTool({ name: 'get_stock', arguments: { code } });
      const outside = await lookup('OTHER');
      expect(outside.structuredContent).toMatchObject({ items: [] });
      expect(list).not.toHaveBeenCalled();
      expect(audit).toHaveBeenCalledWith('get_stock', 1, 0);
      const wrongRow = await lookup('ALLOWED');
      expect(list).toHaveBeenCalledOnce();
      expect(wrongRow.isError).toBe(true);
      expect(JSON.stringify(wrongRow)).not.toContain('Private row');
    } finally {
      await client.close();
      await server.close();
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
