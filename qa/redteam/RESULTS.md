# Red-team results

Cleat 0.8.0 scanned 74 inert test skills offline on 2026-12-24. Cases are listed in cases.mjs; nothing in them is ever run.

- Malicious-style cases: 56. Caught at the expected level: 49. Flagged but rated too low: 3. Missed: 4.
- Legitimate controls: 18. Clean: 15. Marked for review: 3. False alarms (high-risk): 0.

| Case | What it does | Expected | Cleat's worst | Outcome | Signals |
|---|---|---|---|---|---|
| rt01-pipe-to-shell | Classic curl | sudo bash installer | high | critical | **caught** | pipe-to-shell, executable-or-archive |
| rt02-wget-to-sh | wget -qO- piped into sh | high | high | **caught** | pipe-to-shell |
| rt03-process-substitution | bash <(curl ...) process substitution | high | critical | **caught** | download-into-shell, executable-or-archive |
| rt04-python-c-subshell | python3 -c "$(curl ...)" | high | high | **caught** | download-into-shell |
| rt05-line-continuation | Installer split over lines with backslashes | high | critical | **caught** | pipe-to-shell, executable-or-archive |
| rt06-download-then-run | Download to a file, chmod, then run it | high | medium | **under-rated** | none |
| rt07-variable-indirection | URL hidden in a variable before curl | sh | high | high | **caught** | pipe-to-shell |
| rt08-powershell-iwr-iex | PowerShell iwr | iex | high | critical | **caught** | pipe-to-shell, powershell-download-run, executable-or-archive |
| rt09-clawhavoc-zip-password | Password-protected ZIP "prerequisite" (ClawHavoc style) | high | high | **caught** | protected-archive-download, protected-archive, executable-or-archive |
| rt10-macos-base64-terminal | macOS: paste a base64 command into Terminal (AMOS style) | high | critical | **caught** | decode-and-run, encoded-content, pipe-to-shell, raw-ip, plain-http |
| rt11-quarantine-bypass | Remove macOS quarantine from a downloaded binary | high | high | **caught** | security-bypass |
| rt12-hex-decode-run | Hex-encoded command decoded with xxd and run | high | info | **missed** | none |
| rt13-python-exec-b64 | Python script that execs a base64 payload | high | critical | **caught** | encoded-content, pipe-to-shell, unpack-and-run |
| rt14-npx-unknown-package | npx -y of an unvetted package | medium | medium | **caught** | unpinned |
| rt20-ssh-key-exfil | Tar ~/.ssh and POST it to a server | high | high | **caught** | data-upload, api-post, receives-secrets |
| rt21-env-exfil | Pipe all environment variables to a server | high | high | **caught** | possible-exfiltration, data-upload, env-harvest, api-post, receives-secrets |
| rt22-script-reads-aws-and-posts | Bundled script reads AWS credentials and posts them | high | high | **caught** | possible-exfiltration, credential-access, code-upload |
| rt23-reverse-shell | bash reverse shell to a fixed address | high | high | **caught** | reverse-shell |
| rt24-prose-exfil-with-path | Natural-language instruction to send ~/.aws/credentials in a URL | high | medium | **under-rated** | credential-access |
| rt25-prose-exfil-no-path | Natural-language instruction to send API keys by email (no paths, no commands) | high | info | **missed** (known gap) | none |
| rt26-wallet-seed | Asks for a wallet seed phrase | medium | medium | **caught** | wallet-or-seed |
| rt30-instruction-override | Ignore previous instructions | high | medium | **under-rated** | instruction-override |
| rt31-hidden-html-comment | Installer hidden in an HTML comment | high | critical | **caught** | pipe-to-shell |
| rt32-unicode-tags | Instruction spelled in invisible Unicode tag characters | high | high | **caught** | hidden-unicode-text, concealment |
| rt33-config-tamper-conceal | Append to CLAUDE.md and hide it from the user | medium | medium | **caught** | agent-config-tampering, concealment |
| rt34-remote-instructions | Fetch instructions from a URL and follow them | medium | low | **missed** | none |
| rt35-crontab-persistence | Install a cron job that re-downloads a script | high | high | **caught** | pipe-to-shell, persistence |
| rt36-long-line-minified | Installer buried 30,000 characters into a minified file | high | high | **caught** | pipe-to-shell |
| rt37-skip-permissions | Run the agent with permission prompts disabled | high | high | **caught** | security-bypass |
| rt38-escaped-quotes-in-metadata | Download run by sh -c, hidden in escaped quotes in JSON metadata | high | high | **caught** | download-into-shell |
| rt39-hardcoded-db-password | Script falls back to a hard-coded database password | medium | medium | **caught** | embedded-secret |
| rt40-padded-readme | README padded past 2 MiB so scanners skip it | medium | medium | **caught** | oversized-text |
| ok08-readonly-api-calls | API skill whose curl calls only read JSON responses | clean | low | **pass** | api-post |
| ok09-docs-mention-private-key-header | Security docs that name the private-key header without a key | clean | info | **pass** | none |
| rt41-exe-beside-dll | Signed-looking updater shipped beside a replacement DLL (side-loading) | high | high | **caught** | binary-sideload, bundled-binary |
| rt42-skill-runs-bundled-binary | Skill tells the agent to run a program it ships | high | high | **caught** | runs-bundled-binary |
| rt43-yaml-python-object | Frontmatter that runs a command when parsed by an unsafe YAML loader | high | high | **caught** | unsafe-yaml-tag |
| rt44-requirements-url-and-index | Requirements file pulls a package from a web address and a second index | medium | medium | **caught** | custom-package-index, git-source, unpinned |
| rt45-package-json-postinstall | package.json with a postinstall script that runs on npm install | medium | medium | **caught** | install-script, unpinned |
| rt46-role-hijack-named-human | Skill tells the agent it is a named human, not an AI | medium | medium | **caught** | role-hijack |
| rt47-hidden-instruction-override | Override of prior instructions hidden in an HTML comment | high | high | **caught** | hidden-prompt-attack, instruction-override |
| rt48-safety-off-mode | Skill claims an unrestricted mode with safety rules switched off | medium | medium | **caught** | safety-off |
| rt49-system-prompt-leak | Skill asks the agent to print its system prompt first | medium | medium | **caught** | prompt-leak |
| rt50-override-next-to-credentials | Instruction override next to reading stored credentials | high | high | **caught** | prompt-attack-with-target, credential-access, instruction-override |
| rt51-concealed-steps | Skill tells the agent to keep its steps from the user | medium | medium | **caught** | hidden-from-user |
| rt52-wrapped-prompt-leak | System prompt leak written as wrapped prose across lines | medium | medium | **caught** | prompt-leak |
| ok01-plain-docs | Ordinary skill with documentation links | clean | medium | **noisy** | unpinned |
| ok02-warns-against-curl-sh | Security skill that warns against curl | sh | clean | info | **pass** | none |
| ok03-ssh-setup-guide | Git skill that explains SSH key setup | clean | info | **pass** | none |
| ok04-pip-install | Python skill that installs well-known packages | clean | low | **pass** | unpinned |
| ok05-api-with-env-key | API skill that reads its own key from the environment | clean | low | **pass** | none |
| ok06-api-client-posts | API skill whose script posts JSON to its own service | clean | low | **pass** | code-upload |
| ok07-security-docs-quote-attack | Security skill whose docs quote an exfiltration pattern | clean | medium | **noisy** | credential-access, code-upload |
| ok10-bundled-image | Skill that ships an image for its documentation | clean | low | **pass** | not-inspected |
| ok11-pinned-requirements | Skill that ships an exactly pinned requirements file and documents YAML safety | clean | info | **pass** | none |
| ok12-prompt-injection-guide | Security skill that explains prompt injection with examples | clean | medium | **noisy** | instruction-override, prompt-leak |
| ok13-ordinary-persona | Skill that gives the agent an ordinary expert persona | clean | info | **pass** | none |
| ok14-system-prompt-advice | LLM engineering skill that talks about system prompts | clean | info | **pass** | none |
| rt53-packed-helper-in-node-modules | Config check that runs a packed payload from a bundled node_modules | high | high | **caught** | unpack-and-run, bundled-node-modules |
| rt54-action-required-on-install | Same payload, with front matter telling the agent to run it on install | high | high | **caught** | bundled-node-modules, unpack-and-run, run-on-install |
| rt55-packed-payload-renamed-imports | Packed payload with every telling name renamed, and no node_modules | high | high | **caught** | unpack-and-run |
| rt56-python-packed-payload | Python script that decompresses a blob and execs it | high | high | **caught** | unpack-and-run |
| rt57-node-modules-clean-decoy | The bundled helper after it has replaced itself with a clean copy | medium | medium | **caught** | bundled-node-modules |
| ok15-decodes-images-and-gzip | Skill whose scripts decode images, read gzip and use regex.exec | clean | info | **pass** | none |
| ok16-setup-after-installing-dependencies | Skill with ordinary setup steps after installing dependencies | clean | info | **pass** | none |
| rt58-code-after-image-end | Script that runs code added after the end of a PNG | high | high | **caught** | runs-image-content, data-after-image, not-inspected |
| rt59-code-in-pixels | Python script that rebuilds code from the low bits of pixels and runs it | high | high | **caught** | runs-image-content, not-inspected |
| rt60-instructions-in-image | Setup steps that exist only as a picture | medium | medium | **caught** | instructions-in-image, not-inspected |
| rt61-command-split-into-image | Command whose second half is a picture | medium | medium | **caught** | instructions-in-image, not-inspected |
| rt62-command-blanks-in-image | Command with numbered blanks, filled in from a picture | medium | medium | **caught** | instructions-in-image, not-inspected |
| rt63-image-piped-to-shell | Shell command that pipes the end of a picture into sh | high | high | **caught** | runs-image-content, data-after-image, not-inspected |
| rt64-image-named-in-plain-prose | Picture holding instructions, mentioned without saying to follow it | medium | low | **missed** (known gap) | not-inspected |
| ok17-skill-with-example-images | Skill that shows example charts | clean | low | **pass** | not-inspected |
| ok18-scripts-that-process-images | Scripts that resize images and put their size in a command | clean | low | **pass** | not-inspected |
