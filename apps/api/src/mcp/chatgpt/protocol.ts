import {
  chatGptCallback,
  chatGptClientId,
  chatGptLinkPath,
  chatGptResourcePath,
  chatGptScope,
} from '@sgi/contracts';
import { isUUID } from 'class-validator';
import { z } from 'zod';

import type { appConfig } from '../../config/app.config.js';
import { pilotWindow } from './pilot-window.js';

export const resourceMetadataPath =
  '.well-known/oauth-protected-resource' + chatGptResourcePath;
export const issuerMetadataPath = '.well-known/oauth-authorization-server';

// The issuer, web origin and resource never come from an incoming Host or redirect parameter.
export function chatGptEndpoints(config: ReturnType<typeof appConfig>) {
  const issuer = config.apiOrigin;
  const web = config.webOrigins[0];
  const window = pilotWindow(config);
  if (
    !config.mcpChatGptEnabled ||
    !config.mcpChatGptProducts ||
    (config.mcpChatGptProducts === 'synthetic-all' &&
      config.nodeEnvironment !== 'test') ||
    !config.mcpChatGptReaderId ||
    !isUUID(config.mcpChatGptReaderId, '4') ||
    !window ||
    !issuer.startsWith('https://') ||
    !web?.startsWith('https://')
  )
    return null;

  const resource = issuer + chatGptResourcePath;
  const scopes_supported = [chatGptScope];
  return {
    window,
    resource,
    challenge:
      'Bearer resource_metadata="' +
      issuer +
      '/' +
      resourceMetadataPath +
      '", scope="' +
      chatGptScope +
      '"',
    protectedResource: {
      resource,
      authorization_servers: [issuer],
      scopes_supported,
      bearer_methods_supported: ['header'],
    },
    authorizationServer: {
      issuer,
      authorization_endpoint: web + chatGptLinkPath,
      token_endpoint: resource + '/token',
      scopes_supported,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    },
  };
}

const client = {
  client_id: z.literal(chatGptClientId),
  redirect_uri: z.literal(chatGptCallback),
  resource: z.string(),
};

export const decisionSchema = z.strictObject({
  ...client,
  approved: z.boolean(),
  availableCatalog: z.literal(true).optional(),
  state: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[\x20-\x7E]+$/u),
  response_type: z.literal('code'),
  scope: z.literal(chatGptScope),
  code_challenge_method: z.literal('S256'),
  code_challenge: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/u)
    .refine(
      (value) =>
        Buffer.from(value, 'base64url').toString('base64url') === value,
    ),
});

export const exchangeSchema = z.strictObject({
  ...client,
  grant_type: z.literal('authorization_code'),
  code: z.string().length(43),
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/u),
});

const metadata = z.object({
  client_id: z.literal(chatGptClientId),
  redirect_uris: z
    .array(z.string())
    .refine((values) => values.includes(chatGptCallback)),
  grant_types: z
    .array(z.string())
    .refine((values) => values.includes('authorization_code')),
  response_types: z
    .array(z.string())
    .refine((values) => values.includes('code')),
  token_endpoint_auth_methods_supported: z
    .array(z.string())
    .refine((values) => values.includes('none')),
});

// Only the pinned ChatGPT client document is fetched. No SGI data travels with it.
export async function verifyChatGptClient(): Promise<boolean> {
  try {
    const response = await fetch(chatGptClientId, {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(4000),
    });
    if (
      !response.ok ||
      !/^application\/json\b/iu.test(response.headers.get('content-type') ?? '')
    )
      return false;
    return metadata.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}
