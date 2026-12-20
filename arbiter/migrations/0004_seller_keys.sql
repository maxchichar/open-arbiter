-- 0004_seller_keys (P1.4c, demo data): a stable, unique name for a seller that an admin registers, so a
-- repeated or retried registration finds the same seller instead of making a second one.
-- Its own table, not a column of vendors: v0.0 inserts vendors without naming columns, so a new column
-- would break it after a rollback (M2). Older Workers never touch this table.
CREATE TABLE seller_keys (
  seller_key TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL UNIQUE REFERENCES vendors(id)
);
