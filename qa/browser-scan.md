# Browser scan page (site/scan/)

Asked for by a Reddit reader (17 December 2026): a page where someone can
paste a SKILL.md and see what Cleat finds, without installing anything.

## What was built

- `site/scan/` on cleat.baulin.co.uk. Paste a SKILL.md, or choose a skill
  folder, then Scan. The page shows a verdict badge and the same plain-text
  report as `cleat scan --offline`.
- It runs Cleat's own library (`site/scan/lib`, a byte-for-byte copy of
  `skills/cleat/scripts/lib`) with small browser stand-ins for the Node
  modules it imports (`site/scan/shims`). The scanner itself is unchanged.
- Nothing leaves the browser. The page's Content Security Policy has
  `connect-src 'none'`, so even a bug could not send the text anywhere. The
  network stand-ins throw if called.
- No backend, no build step. Vercel serves the files as they are.

## Limits

- Offline only: links are listed and graded but not fetched, fingerprinted
  or locked, and npm/PyPI names are not looked up. The page says so.
- Up to 500 files and 20 MB per folder.
- Cleat's own folder gets no self-recognition note here (the CLI adds that in
  `cleat.mjs`, outside the library).

## Before and after

| Check | Before | After |
|---|---|---|
| Scan a skill without installing anything | Not possible | `cleat.baulin.co.uk/scan/` |
| Same report as `scan --offline` (all red-team cases, both fixtures, Cleat itself: 61 folders) | n/a | 61 of 61 identical, same verdict |
| Requests outside the site while scanning | n/a | 0; a test `fetch()` to another site is blocked by the page |
| Page errors in Chromium | n/a | 0 |
| Unit tests (`node --test`) | 116 | 122 (6 new: library copy in sync; SHA-256, path, isIP, base64 and in-memory folder stand-ins checked against Node) |

Run the browser comparison with:

```bash
(cd site && python3 -m http.server 8765) &
node qa/browser-scan.mjs
```

It needs Playwright with Chromium, which is not a Cleat dependency.

## Keeping it current

After any change to `skills/cleat/scripts/lib`, run
`node qa/sync-site-scan.mjs`. `test/site-scan.test.mjs` fails until the copy
matches, so CI catches a forgotten sync.

One display fix found while testing: the site's monospace font turned `<!--`
and `-->` into arrow ligatures, which hides what an HTML comment looks like.
Ligatures are off on the scan page.

## 18 December 2026: card view

The result was the raw text report in a dark box, hard to read on a phone.
It is now a row of count chips (runs as code, downloads, hidden, ...) and one
card per item, highest severity first, with the reasons as bullets and quoted
skill text in its own box. Info and low items are folded away. The text
report is still there under "Show the full text report", with a copy button.
The cards use the same report object and wording as the text report
(`site/scan/view.mjs`, built with textContent only).

Also fixed: at phone width the "For the full scan" box pushed the page to
634 px wide on a 390 px screen (a grid item holding a no-wrap command), so the
page rendered zoomed out. Now 390 px.

| Check | Before | After |
|---|---|---|
| Result on a phone | Raw text in a monospace box | Chips plus one card per item |
| Page width on iPhone 13 (390 px) | 634 px | 390 px |
| 61 folders: text report identical to the CLI, one card per item, no error | 61/61 (text only) | 61/61 |
