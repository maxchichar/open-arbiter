// Used by m2-check.mjs; checked by test/m2/rollback-0005.test.mjs.
/**
 * A release's own tests that check its own migrations folder, not compatibility. m2-check copies HEAD's
 * migrations in, so they see newer ones and fail although the release itself behaves correctly. Each is
 * skipped by its exact name, and the behaviour it stands for is checked against the real release code
 * by the test named in `instead` (multi-currency slice 2, 0005_currency).
 */
export const OWN_TREE_TESTS = {
  "v0.1": [
    { name: "healthy: 200 with versions, db, key (kid only), migrations and schema", why: "expects applied = its own latest migration (0004); with 0005 applied it is 0005",
      instead: "rollback-0005: v0.1's /health is 200 and ok on a 0005 database" },
    { name: "a required migration missing (database at an older level): writes refused, nothing written", why: "drops the record of the folder's last migration, now 0005, which v0.1 does not require",
      instead: "rollback-0005: v0.1 still refuses writes when one of its own required migrations is missing" },
    { name: "AC-2.6: a parent-table rebuild under PRAGMA defer_foreign_keys keeps every child row", why: "runs v0.1's own rebuild template, which predates 0005's triggers; the v0.1 Worker never runs it",
      instead: "migrations.test.mjs AC-2.6 runs HEAD's template, triggers included" },
  ],
};
