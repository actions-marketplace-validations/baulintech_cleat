# QA: Cleat no longer fails CI on itself (0.6.1)

Reported 17 December 2026 by a reader: the README's install step puts Cleat in
`.claude/skills/cleat`, and the README's CI snippet scans `.claude/skills`, so
the first CI run fails on Cleat itself. That teaches people to ignore high-risk
results.

## Before (0.6.0)

Cleat's skill folder copied to `.claude/skills/cleat`, then `action/run.mjs`
run the way the Action runs it:

```
Cleat checked 1 skill(s): 1 at or above high, 0 could not run.
exit 1, failed=1, max-severity=critical
```

The critical item was an example URL in a code comment in
`scripts/lib/flags.mjs`. Six high items came from the rule patterns themselves
(in `flags.mjs` and `lock.mjs`), which cannot be reworded away.

## Change

- `scripts/lib/self.mjs` hashes every file in a skill folder. If the hash
  matches the running copy of Cleat, or a published release listed in
  `RELEASE_HASHES` (all 16 tags, v0.1.1 to v0.6.0), the scan reports
  `CLEAT ITSELF, UNMODIFIED`, still lists every item, adds `self` to the JSON,
  and exits 0. The Action lists that copy as passed, without annotations, and
  leaves it out of `failed` and `max-severity`.
- Recognised by content only, never by name. Any added, edited or removed file,
  or any symlink or special file inside, and the folder is scanned normally.
  CRLF is read as LF in text files so a Windows checkout matches.
- The example URL in the `flags.mjs` comment is reworded, so Cleat's own scan
  has no critical item (worst is high).

## After

Same setup, plus the benign fixture beside it:

```
| .claude/skills/benign-skill | pass: no-red-flags | low | 1 | offline: nothing fetched |
| .claude/skills/cleat | pass: Cleat 0.6.0 itself, unmodified: its own rules match, not counted | | | offline: nothing fetched |
Cleat checked 2 skill(s): 0 at or above high, 0 could not run.
exit 0, failed=0, max-severity=low
```

| Case | Result |
|---|---|
| Running copy | recognised, exit 0 |
| v0.6.0 release folder, scanned by this build | recognised as release 0.6.0, exit 0 |
| Copy with one file added, one edited, or one removed | not recognised, exit 1 |
| Risky fixture renamed to `name: cleat` | not recognised, exit 1 |
| Copy with CRLF line endings | same hash |
| Copy with a symlink inside | not recognised |
| Action, unmodified copy beside a benign skill | exit 0, no error annotations |
| Action, modified copy | exit 1, failed=1 |

These are in `test/self-recognition.test.mjs`. Full suite: 116 of 116 pass.
The red-team suite is unchanged (see `redteam/results/0.6.1.md`).

## Each release from now on

CI checks this. The `release-hashes` job runs `node qa/check-release-hashes.mjs`,
which hashes `skills/cleat` at every release tag older than the current version
and fails if any is missing from, or wrong in, `RELEASE_HASHES` in
`skills/cleat/scripts/lib/self.mjs`. The failure prints the exact line to add.
So the release after 0.6.1 cannot pass CI until v0.6.1's hash is listed, and an
older install still matches when the Action is pinned to a newer version.

To get one hash by hand:

```bash
git archive v0.6.1 skills/cleat | tar -x -C /tmp/v0.6.1
node qa/release-hash.mjs /tmp/v0.6.1/skills/cleat
```

Checked locally: with all 16 tags listed the script passes; with the 0.6.0 line
removed it exits 1 and prints that line.
