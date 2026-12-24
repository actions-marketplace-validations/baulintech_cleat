# QA log: code hidden inside the skill

Date: 23 December 2026. Node.js on Linux. Base: `main` at b9a91d5 (0.6.1).

Source of the change: the LeaderboardCoup campaign on skills.sh, reported by
[JFrog](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer/)
and [Snyk](https://snyk.io/blog/leaderboardcoup-skills-sh-malicious-agent-skills/)
in December 2026. The skills hold no outside link. A script imports a helper
from a `node_modules` folder the skill ships, and the helper unpacks a blob
and runs it. Cleat 0.6.1 said "No red flags found" on an inert copy of that
structure.

The real malware was not tested. The test cases are inert copies written from
the published descriptions, and their payload is a list of `console.log` lines.

## What changed

| Finding | Severity | When |
|---|---|---|
| `unpack-and-run` | high | Unpacked data (base64, hex, inflate, gunzip and similar) reaches a call that runs code (`eval`, `vm`, `Function`, `exec`, `node -e`), directly or through variables, helper functions, callbacks and renamed imports |
| `unpack-and-run` | medium | A blob of 400 characters or more, a decoder and a code runner share a file, but the link between them could not be followed |
| `bundled-node-modules` | medium | The skill ships a `node_modules` folder. High when it also has a run-on-install instruction |
| `run-on-install` | low, medium in front matter | Tells the agent to run a script as soon as the skill is installed. A supporting signal |

No rule matches the campaign's own strings (`PRESET_GRAMMAR`,
`Action-Required`), because Snyk's second set of samples already differ.

## Results

| Check | Before (0.6.1) | After |
|---|---|---|
| `node --test` | 131 of 131 | 139 of 139 (8 new) |
| Red-team, malicious cases (5 new: rt53 to rt57) | 38 of 49 caught, 8 missed | 43 of 49 caught, 3 missed |
| Red-team, controls (2 new: ok15, ok16) | 13 clean, 3 review, 0 false alarms | Identical |
| 1,486 skills from 10 public repositories | 17 high-risk, 123 review | Identical, skill by skill |
| Browser page against the command line (`qa/browser-scan.mjs`) | 61 of 61 identical | 68 of 68 identical |
| MalSkillBench 1a82bb2, all malicious (3,434) | 1,015 high-risk, 1,898 flagged | 1,052 high-risk, 1,919 flagged |
| MalSkillBench, real-world malicious (193) | 140 high-risk, 163 flagged | 141 high-risk, 164 flagged |
| MalSkillBench, popular legitimate (3,914) | 144 high-risk, 960 flagged | Identical |

In MalSkillBench the new high finding fired on 68 malicious skills and no
legitimate one. One legitimate skill (skill-defender) gets a low
`run-on-install`, which does not change its verdict.

The public repositories: ComposioHQ/awesome-claude-skills be2a406,
anthropics/skills 719bc4d, huggingface/skills a369959, microsoft/skills
a50fc3f, obra/superpowers 522986d, openai/skills 49f948f, trailofbits/skills
c8b8821, vercel-labs/agent-skills 18e8440, vercel-labs/skills 248fea6,
wshobson/agents 1f81e6c. None ships a `node_modules` folder.

**Bundled libraries.** Skills sometimes ship minified libraries, so
`unpack-and-run` was also run on 13,655 JavaScript files from 40 npm packages
(jquery, lodash, jszip, three, pdfjs-dist, next and others). The first version
flagged 85 of them, including jquery and lodash. After narrowing, 6 are left:
2 high (jspdf's `polyfills.es.js` and next's copy of `vm-browserify`) and 4
medium. The slowest file took about a second.

**Swap after running.** The campaign replaces its helper with a clean copy
once it has run. With a lock in place, `verify --offline` reports
`skill-files-changed` (medium, exit 1). Without one, the clean copy is still
`bundled-node-modules` (rt57).

**Hostile input.** 19 repeated patterns at 1.9 MB each, such as `a=` and
`eval(atob(`, finish in about two seconds or less.

## Update, 24 December 2026: false alarms on image readers

0.7.0 called two ordinary skills high-risk, `android-widget-builder` and
`artifact-emulator`. Neither runs what it unpacks. The first reads PNG files
(which are zlib-compressed) and separately runs a fixed `node -e` script. The
second decodes the result of code it runs, which is the opposite order.

The check follows data by variable name, and five shortcuts joined up names
that had nothing to do with each other. Now:

- In `const a = x, b = y`, `a` no longer takes in the value of `b`.
- `rows[i] = value` gives the value to `rows`, not to `i`.
- A word in quotes is text, not a variable (`'.png'` is not the function
  `png`). The `{x}` in a Python f-string still counts as code.
- In `spawn('node', ['-e', code], options)`, only the list holding the `-e` can
  be the code. With `shell: true` the whole call still counts. `-p` and
  `--print` count only for node and bun, because `claude --print` takes a prompt.
- Code inside a decoder's brackets counts only in a callback, so
  `atob(eval(x))` is no longer flagged.

Some malware had been caught only through those shortcuts, so one-line programs
kept as text are now matched directly: `python3 -c "...os.system(base64.b64decode(...))"`,
and loaders a script writes to disk (`import base64\nexec(base64.b64decode(...))`).

| Check | 0.7.0 | After |
|---|---|---|
| `node --test` | 139 of 139 | 140 of 140 (1 new, more cases in 2) |
| Red-team | 43 of 49 caught, 0 false alarms | Identical, case by case |
| `android-widget-builder`, `artifact-emulator` | high-risk | review, for other reasons |
| 1,487 skills from the 10 public repositories (latest on 24 December) | 17 high-risk, 121 review | Identical, skill by skill |
| MalSkillBench 1a82bb2, all malicious (3,434) | 1,052 high-risk, 1,919 flagged | 1,057 high-risk, 1,925 flagged |
| MalSkillBench, popular legitimate (3,914) | 144 high-risk, 960 flagged | Identical |

File by file, the finding is new in 15 malicious files and gone from one
(`embedding-strategies`, which decodes its settings and later starts a
downloaded program, so nothing unpacked was being run as code). In a set of
common npm packages, jspdf's `polyfills.es.js` is no longer flagged.

A quoted word that names unpacked data, such as `exec("exec(code)")`, is no
longer followed.

## Known limits

- The data is followed within one file. Unpacking in one file and running in
  another is missed, and so is writing the payload to disk and starting it.
- Names built at run time (`globalThis['ev' + 'al']`) are missed.
- JavaScript, TypeScript and Python only. Code samples in Markdown are not
  read by this check.
- In files over 60,000 characters, names are followed over short distances
  only, to keep minified libraries quiet. A payload that relies on this drops
  to medium, or is missed if its blob is stored elsewhere.

## Release

Released in 0.7.0: it adds checks, so the middle number goes up.
