ALTER TABLE "model_configs"
  ADD COLUMN IF NOT EXISTS "default_text_order" integer;

CREATE INDEX IF NOT EXISTS "model_configs_default_text_order_idx"
  ON "model_configs" ("default_text_order");
