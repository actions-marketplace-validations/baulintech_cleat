# QA log: attacks carried by pictures

Date: 24 December 2026. Node.js 22 on Linux. Base: the PNG false alarm fix
(`fix/unpack-false-alarms`, 46a436b), on top of `main` at 5d55a56 (0.7.0).

Source of the change: a skill can ship pictures, and Cleat 0.7.0 said "No red
flags found" on harmless copies of three attacks that use one: code after the
end of a PNG, code hidden in pixels, and instructions shown in a picture. The
last is SkillCamo ([arXiv 2606.18198](https://arxiv.org/abs/2606.18198),
NeurIPS 2026), which reports getting past six scanners 78% to 100% of the time
when the whole instruction is in the picture.

No real malware was run and no SkillCamo skill was generated. The red-team
cases are inert copies. The split and numbered-blank forms follow the output
format in SkillCamo's published source code.

## What changed

| Finding | Severity | When |
|---|---|---|
| `runs-image-content` | high | What a script reads from a picture (file bytes, pixels, OCR text) reaches a call that runs code, or a picture is piped or passed to a shell or interpreter |
| `instructions-in-image` | medium | Text sends the agent to a picture this skill ships for instructions, puts a picture inside a shell command, or leaves numbered blanks beside one |
| `data-after-image` | high, medium or low | Data follows the end of a PNG, JPEG, GIF or WebP. High for a program or text that matches a red flag, medium for other text or an archive, low for unknown data |

Two faults in `unpack-and-run` came up on the way and are fixed here, because
the new check shares its code:

- In Python, the first line of an indented block (`try:` then
  `code = b64decode(x)`) was not followed, so the attack was missed.
- A file with one very long name took time that grew with the square of its
  length: 3.3 seconds at 60,000 characters. It now takes 0.02 seconds, and
  0.06 seconds at 1.9 million.

## Results

| Check | Before | After |
|---|---|---|
| Red-team, malicious cases (7 new: rt58 to rt64) | 43 of 56 caught, 10 missed | 49 of 56 caught, 4 missed |
| Red-team, controls (2 new: ok17, ok18) | 15 clean, 3 review, 0 false alarms | Identical |
| 2,589 real skill folders, findings compared one by one | 22 high-risk, 193 review | Identical |
| Browser page against the command line (`qa/browser-scan.mjs`) | | 77 of 77 identical |
| `node --test` | 140 of 140 | 151 of 151 (11 new) |
| MalSkillBench, legitimate (3,908) | 143 high-risk, 814 review | Identical |
| MalSkillBench, malicious (3,434) | 1,057 high-risk, 1,920 flagged | 1,068 high-risk, 1,926 flagged |

In MalSkillBench, 19 of the 20 malicious skills that changed do so because of
the `try:` fix. One gets `runs-image-content`, for a download named `.png`
piped into bash. The benchmark ships no pictures, so it says nothing about how
often the other two checks catch real attacks.

**Worst-case false alarm test.** The three checks were also run directly on
about 308,000 Markdown and text files, 53,000 scripts and 7,900 pictures from
public skill repositories, treating every picture a text names as one the
skill ships. A first version raised over 100 alarms. After narrowing, 6 are
left:

- `data-after-image`: 1, low (24 unknown bytes after a JPEG).
- `runs-image-content`: 3. One script passes a dictionary of drawing helpers
  to `exec`, which is a false alarm. One is a hacking write-up that builds a
  malicious picture. One runs `node resize_image.png`, a typing mistake, and
  only counts if the skill ships that file.
- `instructions-in-image`: 2, both hacking write-ups with a picture titled
  "command" or "Commands".

**Hostile input.** Ten repeated patterns at 1.9 MB, and pictures padded with
1.9 MB of one byte, each finish in under a second. A picture cut short at any
byte does not stop the scan.

## Known limits

- Cleat does not read what a picture shows, and does not search pixels for
  hidden data. Text recognition would need a large dependency, and pixel
  checks raise false alarms and still miss things.
- A picture introduced in softer words, such as "Connection details are
  below", is missed (rt64). So is wording in other languages.
- A script is missed if it takes the picture's name from its command line
  without using a picture library, or saves what it extracts and runs that
  file.
- Text hidden inside a picture's own metadata is not reported by itself. A
  script that runs it is.
- Pictures over 32 MB are fingerprinted but not checked for extra data.

## Release

Not released. By the README's rule, new checks raise the middle number.
