export const chatGptClientId = 'https://chatgpt.com/oauth/client.json';
export const chatGptCallback =
  'https://chatgpt.com/connector_platform_oauth_redirect';
export const chatGptScope = 'mcp.catalog.read';
export const chatGptResourcePath = '/api/v1/mcp/chatgpt';
export const chatGptLinkPath = '/account/chatgpt';

export type ChatGptConnection = {
  id: string;
  phase: 'pending' | 'connected';
  expiresAt: string;
};
export type ChatGptStatus = {
  enabled: boolean;
  availableCatalog?: true;
  connection: ChatGptConnection | null;
};
