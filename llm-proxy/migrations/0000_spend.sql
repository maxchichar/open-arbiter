-- What each day's calls cost, for the whole site and for each address (docs/rpi/llm-proxy/plan.md). In nano-dollars.
-- The Worker inserts a call only if both sums stay under their caps, in one statement. The triggers keep the sums, so
-- the check and the sums can't come apart, however many calls arrive at once.
CREATE TABLE spend (
  day TEXT NOT NULL,                                -- UTC, 2027-01-12
  who TEXT NOT NULL,                                -- 'site', or a salted hash of the address that changes every day
  nusd INTEGER NOT NULL CHECK (nusd >= 0),
  PRIMARY KEY (day, who)
) WITHOUT ROWID;

CREATE TABLE calls (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  who TEXT NOT NULL CHECK (who <> 'site'),
  held_nusd INTEGER NOT NULL CHECK (held_nusd > 0), -- the most it can cost
  cost_nusd INTEGER CHECK (cost_nusd >= 0)          -- what the provider's report makes it; NULL: the hold stands
) WITHOUT ROWID;

CREATE TRIGGER calls_hold AFTER INSERT ON calls
BEGIN
  INSERT INTO spend (day, who, nusd) VALUES (NEW.day, 'site', NEW.held_nusd), (NEW.day, NEW.who, NEW.held_nusd)
    ON CONFLICT (day, who) DO UPDATE SET nusd = nusd + excluded.nusd;
END;

CREATE TRIGGER calls_settle AFTER UPDATE OF cost_nusd ON calls WHEN OLD.cost_nusd IS NULL AND NEW.cost_nusd IS NOT NULL
BEGIN
  UPDATE spend SET nusd = nusd - OLD.held_nusd + NEW.cost_nusd WHERE day = OLD.day AND who IN ('site', OLD.who);
END;
