-- AC-2.6 fixture: the table-rebuild pattern a later migration would use to change a parent table
-- (SQLite cannot alter a column in place). offers.mandate_id references mandates(id). Measured on
-- node:sqlite (arbiter/test/migrations.test.mjs):
--   - without deferring, DROP TABLE mandates fails at once (its implicit DELETE orphans the offers);
--   - with defer on and nothing else, COMMIT still fails: the drop's violations stay counted even
--     though the renamed table has every parent row again;
--   - turning defer off before COMMIT (the D1 docs' pattern) DISCARDS violations, real ones too.
-- So: defer on, rebuild, fail the migration if pragma_foreign_key_check finds any row (the CHECK
-- table below rolls everything back), and only then turn defer off.
-- Since 0005: dropping mandates also drops its triggers (mandates_currency_known, mandates_currency_fixed),
-- so a rebuild must create them again, or the currency rules would silently stop applying. And
-- offers_currency_matches reads mandates: with mandates dropped, the RENAME below fails ("error in trigger
-- offers_currency_matches: no such table: main.mandates"), so it is dropped first and created again after.
-- The test compares the triggers before and after.
PRAGMA defer_foreign_keys = true;
CREATE TABLE mandates_new (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  buyer_key TEXT NOT NULL,
  terms_key TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  max_total_cents INTEGER NOT NULL,
  deliver_within_hours INTEGER NOT NULL,
  vendor_ids TEXT,
  caller_origin TEXT,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  settle_attempt TEXT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  UNIQUE (buyer_key, terms_key)
);
INSERT INTO mandates_new (id, token_hash, buyer_key, terms_key, sku, quantity, max_total_cents, deliver_within_hours, vendor_ids, caller_origin, state, created_at, settle_attempt, currency)
  SELECT id, token_hash, buyer_key, terms_key, sku, quantity, max_total_cents, deliver_within_hours, vendor_ids, caller_origin, state, created_at, settle_attempt, currency FROM mandates;
DROP TRIGGER offers_currency_matches;
DROP TABLE mandates;
ALTER TABLE mandates_new RENAME TO mandates;
CREATE INDEX IF NOT EXISTS mandates_by_buyer ON mandates (buyer_key, sku, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS mandates_token_unique ON mandates (token_hash);
CREATE TRIGGER mandates_currency_known BEFORE INSERT ON mandates
  WHEN NEW.currency IS NULL OR NEW.currency NOT IN ('NGN', 'USD', 'EUR', 'USDC')
BEGIN SELECT RAISE(ABORT, 'currency_unknown'); END;
CREATE TRIGGER mandates_currency_fixed BEFORE UPDATE OF currency ON mandates
  WHEN NEW.currency IS NOT OLD.currency
BEGIN SELECT RAISE(ABORT, 'currency_fixed'); END;
CREATE TRIGGER offers_currency_matches BEFORE INSERT ON offers
  WHEN NEW.currency IS NOT (SELECT currency FROM mandates WHERE id = NEW.mandate_id)
    OR NEW.currency IS NOT (SELECT currency FROM listings WHERE vendor_id = NEW.vendor_id AND sku = NEW.sku)
BEGIN SELECT RAISE(ABORT, 'currency_mismatch'); END;
CREATE TABLE _fk_check (orphans INTEGER NOT NULL CHECK (orphans = 0));
INSERT INTO _fk_check (orphans) SELECT COUNT(*) FROM pragma_foreign_key_check;
DROP TABLE _fk_check;
PRAGMA defer_foreign_keys = false;
