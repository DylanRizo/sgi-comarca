-- ADR-032. Adds the assistant scope that also records in Finances and Treasury.
-- Existing keys are unchanged, and a key still serves exactly one purpose.
ALTER TABLE integration_keys
  DROP CONSTRAINT integration_keys_purpose_check,
  ADD CONSTRAINT integration_keys_purpose_check CHECK (
    (marketplace_bot_instance_key IS NULL
      AND cardinality(scopes) = 1
      AND scopes <@ ARRAY['inventory.read', 'mcp.catalog.read', 'mcp.finance.read', 'mcp.finance.write']::TEXT[])
    OR
    (marketplace_bot_instance_key IS NOT NULL
      AND marketplace_bot_instance_key ~ '^[A-Za-z0-9_-]{8,64}$'
      AND scopes = ARRAY['marketplace-bot.sync']::TEXT[])
  );
