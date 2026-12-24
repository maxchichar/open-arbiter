-- 0005_currency (multi-currency slice 2, ADR 0007, owner's decisions MC1 to MC3 on 2026-12-24).
-- The currency rules live in the database, so they hold for simultaneous writes and for a Worker
-- rolled back to an older release (invariant 10, ADR 0005 M2):
--   - listings, mandates and offers hold only NGN, USD, EUR or USDC;
--   - a listing's and a mandate's currency never change (MC3: a floor is observed on one currency's
--     grids only), also through the listing upsert, whose ON CONFLICT ... DO UPDATE runs these triggers;
--   - an offer's currency equals its mandate's and its listing's: no cross-currency offer can be stored,
--     whichever Worker resolved it.
-- Expand only. mandates and offers gain a currency column that defaults to NGN: rows from before 0005,
-- and rows an older Worker writes without naming the column (it names its columns in these INSERTs), are
-- NGN, which is what they are. No table is rebuilt; listings already has its currency (0000).
-- A later migration that rebuilds mandates or listings must create their triggers again, and must drop
-- offers_currency_matches (which reads both) before dropping the old table and create it again after:
-- see test/fixtures/rebuild-mandates.sql, which AC-2.6 runs.

-- Refuse a database holding a listing in another currency (3.0.0 took any three capital letters):
-- nothing below runs and nothing is recorded. premigrate-check.mjs reports it first.
CREATE TABLE _currency_check (ok INTEGER NOT NULL CONSTRAINT currency_unknown_listing CHECK (ok = 1));
INSERT INTO _currency_check (ok)
  SELECT CASE WHEN EXISTS (SELECT 1 FROM listings WHERE currency NOT IN ('NGN', 'USD', 'EUR', 'USDC')) THEN 0 ELSE 1 END;
DROP TABLE _currency_check;

ALTER TABLE mandates ADD COLUMN currency TEXT NOT NULL DEFAULT 'NGN';
ALTER TABLE offers ADD COLUMN currency TEXT NOT NULL DEFAULT 'NGN';

CREATE TRIGGER listings_currency_known BEFORE INSERT ON listings
  WHEN NEW.currency IS NULL OR NEW.currency NOT IN ('NGN', 'USD', 'EUR', 'USDC')
BEGIN SELECT RAISE(ABORT, 'currency_unknown'); END;

CREATE TRIGGER listings_currency_fixed BEFORE UPDATE OF currency ON listings
  WHEN NEW.currency IS NOT OLD.currency
BEGIN SELECT RAISE(ABORT, 'currency_fixed'); END;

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

CREATE TRIGGER offers_currency_fixed BEFORE UPDATE OF currency ON offers
  WHEN NEW.currency IS NOT OLD.currency
BEGIN SELECT RAISE(ABORT, 'currency_fixed'); END;
