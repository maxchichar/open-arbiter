// Used by m2-check.mjs; checked by test/m2/rollback-0005.test.mjs.
//
// ROLLBACK_TARGETS: the Workers a rollback after 0005_currency could return to. Each one's real code
// runs in test/m2/rollback-0005.test.mjs on a database migrated to HEAD. Read from each environment's
// /health (version.git) on 2026-12-24, before the staging list for 0005 was drafted.
export const ROLLBACK_TARGETS = {
  "v0.1": "the last release tag; production's arbiter runs this commit (0f1219e, Worker eb4b561f)",
  b72389a71434073cc2d4107533b09e4969e0f6f9: "staging's arbiter (Worker e5974407), mechanism 3.0.0, migrations to 0004",
};

/**
 * A release's own tests that check its own migrations folder, not compatibility. m2-check copies HEAD's
 * migrations in, so they see newer ones and fail although the release itself behaves correctly. Each is
 * skipped by its exact name, only for a rollback target, and the behaviour it stands for is checked
 * against that target's real code by the test named in `instead` (multi-currency slice 2, 0005_currency).
 */
export const PRE_0005_OWN_TREE_TESTS = [
  { name: "healthy: 200 with versions, db, key (kid only), migrations and schema", why: "expects applied = its own latest migration (0004); with 0005 applied it is 0005",
    instead: "rollback-0005: <target>'s /health is 200 and ok on a 0005 database" },
  { name: "a required migration missing (database at an older level): writes refused, nothing written", why: "drops the record of the folder's last migration, now 0005, which the target does not require",
    instead: "rollback-0005: <target> still refuses writes when one of its own required migrations is missing" },
  { name: "AC-2.6: a parent-table rebuild under PRAGMA defer_foreign_keys keeps every child row", why: "runs the target's own rebuild template, which predates 0005's triggers; its Worker never runs it",
    instead: "migrations.test.mjs AC-2.6 runs HEAD's template, triggers included" },
];

/** The skips for a ref, by commit: a tag, a short or a full SHA naming a rollback target. */
export function ownTreeTests(commitOf, ref) {
  const c = commitOf(ref);
  return Object.keys(ROLLBACK_TARGETS).some((t) => commitOf(t) === c) ? PRE_0005_OWN_TREE_TESTS : [];
}

/** The test files, in any release, that count requests in the arbiter's per-minute limit with the real clock. */
export const PER_MINUTE_TESTS = ["quota.test.mjs", "redaction.test.mjs"];

/** How long to wait so that `need` ms are left before the clock minute (the limit's window) ends. The two files take about 2 s. */
export const msUntilRoom = (now, need = 20_000) => {
  const left = 60_000 - (now % 60_000);
  return left >= need ? 0 : left;
};
