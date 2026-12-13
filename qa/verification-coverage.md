# QA log: verification coverage and registry privacy

Date: 13 December 2026. Node.js 22.23.5 on Linux. Base: `main` at 1bf2ed0 (Cleat 0.5.0).

Source of the issues: an outside code review of Cleat 0.4.1 (commit 3560d99).
Before changing anything, each finding was re-checked against 0.5.0 with
synthetic inputs fed to the real `compare` and `scanSkill` functions. All six
still reproduced on 0.5.0.

| # | Finding | On 0.5.0 | Fixed here |
|---|---|---|---|
| 1 | A locked link skipped by a fetch limit gives no change; the Action shows "unchanged since lock" | Reproduced: `{"changes": [], "maxSeverity": "info", "unchecked": 1}`; the Action ignores `unchecked` | Yes |
| 2 | A failed registry lookup skips the package comparison, unreported | Reproduced: `{"changes": [], "unchecked": 0}` | Yes |
| 3 | README says nothing leaves the machine except the skill's links, but package names go to npm and PyPI | Reproduced: a scan of 35 `npm install` lines sent 30 requests to `registry.npmjs.org/<name>/latest`. Same claim in the README FAQ, getting-started guide and website FAQ | Yes |
| 4 | `foo@^1.0.0` is reported as "will now install" 2.0.0 | Reproduced: `package-updated medium` | Yes |
| 5 | Only the first 30 packages are looked up, silently | Reproduced: 5 of 35 not looked up, no note, no count | Yes |
| 6 | Committing `.cleat` commits content snapshots | Reproduced: docs say `git add .cleat`; snapshots are on by default | Documented only |

## What changed

1. **Coverage in verify.** `compare` now returns `coverage`: locked links and
   npm/PyPI packages, how many were compared, and a `notCompared` list with a
   reason for each (fetch limit, failed fetch, failed lookup, not looked up
   when locked). `unchecked` now means locked links the agent acts on plus
   locked packages that were not compared. Template URLs and reserved hosts,
   which are never fetched by design, are counted separately and are not a gap.
   Plain mentions that were not fetched are shown but are not counted in
   `unchecked`.
2. **No more false "UNCHANGED".** Text output says `NOT FULLY VERIFIED` and
   lists what was not compared. The Action summary has a Coverage column, says
   `NOT FULLY VERIFIED` instead of "unchanged since lock", and lists the items.
3. **`--strict` (CLI) and `strict: true` (Action).** `verify` exits 1 when
   `unchecked` is above 0. Refused with `--offline` and with `scan`.
4. **Registry coverage in scan.** `summary.coverage` gains `packagesEligible`,
   `packagesLookedUp`, `packagesLookupFailed`, `packagesNotLookedUp`. Each
   eligible package records why it was not looked up
   (`registry.skipped`). Notes say when the 30-lookup limit was hit and when
   lookups failed. `lock` warns when packages were not looked up.
5. **`--no-registry` (CLI) and `registry: false` (Action).** No package name is
   sent. The README, getting-started guide, website FAQ, threat model,
   `--help` and SKILL.md now state every outbound request, with a table in the
   README ("What leaves your machine").
6. **Version ranges.** When the registry's newest version is outside every
   range the skill declares, the change is `package-published-outside-range`
   at info, not `package-updated`. Handles common npm forms (`^`, `~`, x-ranges,
   partial versions, comparators, `||`) and PyPI specifiers (`==`, `!=`, `>=`,
   `<=`, `>`, `<`, `~=`, `==x.*`). Anything else is "cannot tell" and keeps the
   old, stricter wording. Cleat still checks only the newest version, so a
   release inside the range is reported as before.
7. **Snapshots.** `docs/github-action.md` explains what goes into `.cleat`, the
   size and content implications of committing snapshots, and `--no-snapshots`.

Not changed: the 30-lookup limit itself, the lock file format (old locks
still work; a package locked without a lookup shows as "not looked up when
locked"), and default exit codes without `--strict`.

## Tests

`node --test`: before 97 tests, 97 pass. After 108 tests, 108 pass
(11 new in `test/verification-coverage.test.mjs`).

Each new test was run against 0.5.0 (lib files from `main`, the new test file
and `versions.mjs` copied in so the file loads):

| Test | On 0.5.0 | On this branch |
|---|---|---|
| a locked link that could not be fetched is reported as not compared | fail (no coverage) | pass |
| a failed registry lookup is reported as a package not compared | fail (`unchecked` 0) | pass |
| full coverage still reads as unchanged, with the counts | fail (no coverage) | pass |
| registry off: no package name is sent anywhere | fail (npm request made) | pass |
| packages over the lookup limit are counted and named in a note | fail | pass |
| a release outside the declared range is not reported as installed | fail (`package-updated`) | pass |
| range checks: common npm and PyPI forms | pass (new helper copied in) | pass |
| CLI: verify --strict fails when a locked package was not compared | fail (unknown option) | pass |
| CLI: help and README state every outbound request | fail | pass |
| action: verify lists what was not compared, and strict fails the step | fail | pass |
| action: scan shows package coverage, and registry off sends no lookups | fail | pass |

The CLI and Action tests use `--no-registry` to create the gap, so they need
no network on this branch.

## Red-team suite (`node qa/redteam/run.mjs`)

| | Before | After |
|---|---|---|
| Malicious cases | 44: 38 caught, 3 under-rated, 3 missed | Identical |
| Controls | 14: 11 pass, 3 noisy, 0 false alarms | Identical |

## Not in this change

From the review's roadmap: SARIF is already open as PR #14; signed releases
and organisation policies are out of scope for now. An updated benchmark run
for the current release is still to do.
