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

No version bump here. The README's versioning rule says a release that adds
checks raises the middle number, so this fits 0.7.0. `run.mjs --record` keeps
one table per version, so record the red-team run in the release commit.
