# Kiro setup for QuantumVault AI (owner actions)

Kiro deliberately blocks its agent from writing `.kiroignore` and the permission files, so you need to do these steps yourself.

## 1. Check the Kiro version
Open Help → About in Kiro and note the version in `kiro-usage-evidence.md`. These formats need IDE 1.x: v1 JSON hooks, Agent Plugins powers, and `permissions.yaml`.

## 2. Trust the workspace
Kiro loads workspace steering, custom agents and skills only for a trusted workspace. If Kiro prompts you, trust this folder.

## 3. Sensitive-file protection: `.kiroignore`
1. Create `.kiroignore` in the project root with the content below.
2. Open Settings, search for **Agent Ignore Files** (`kiroAgent.agentIgnoreFiles`), and make sure the list contains `.gitignore` and `.kiroignore`.

```gitignore
# Real secrets (the examples stay readable)
.env
.env.*
!.env.example
**/.env
**/.env.*
!**/.env.example

# Private keys and lab PKI material
*.key
*.pem
*.p12
*.pfx
backend/tls_lab/*.key
backend/tls_lab/*.csr
backend/tls_lab/*.srl
backend/pki_lab/**/*.key
backend/pki_lab/**/*.csr
backend/pki_lab/**/*.srl

# Local databases
*.db
*.db-wal
*.db-shm
*.sqlite
*.sqlite3

# Generated artefacts and dependencies
backend/venv/
**/__pycache__/
frontend/node_modules/
frontend/dist/
.pytest_cache/
.coverage
```

This file only adds exclusions for the agent. `.gitignore` is unchanged. Scripts, `.env.example`, public certificates (`*.crt`) and test fixtures stay readable.

## 4. Command and file permissions: `permissions.yaml`
Kiro stores workspace rules outside the repository, under `~/.kiro/workspace-roots/<hash>/`, so a cloned repo cannot change them. The simplest way to apply these rules to this project is your user file, `%USERPROFILE%\.kiro\settings\permissions.yaml`. Add:

```yaml
rules:
  # Never read real secrets, private keys or databases.
  - capability: fs_read
    effect: deny
    match: ["**/.env", "**/.env.*", "**/*.key", "**/*.pem", "**/*.p12", "**/*.pfx", "**/*.db", "**/*.sqlite*"]
    exclude: ["**/.env.example"]
  # Every shell command needs your approval.
  - capability: shell
    effect: ask
  # Block destructive or publishing commands outright.
  - capability: shell
    effect: deny
    match: ["git push*", "git reset --hard*", "rm -rf*", "Remove-Item * -Recurse*", "docker push*"]
```

Also keep the chat permission mode on **Supervised**. The steering rules (`product.md`) tell the agent never to run commands without your permission. These settings enforce that.

## 5. Install the custom Power (Kiro IDE 1.5.49)
1. Open the Powers panel (the Ghosty icon with a lightning bolt).
2. Choose **Add Custom Power**. In the list that appears, choose **Import power from a folder**. Do not choose **Import power from a repository URL**; that field accepts only GitHub or GitLab URLs, so a local path typed there does nothing.
3. A Windows folder picker opens. Go to `<repo>\powers\` (`<repo>` is the folder where you cloned this repository), select the `quantumvault-security-engineering` folder (the one that contains `plugin.json`), and click **Select Folder**. Do not select `skills` or `dev.kiro`.
4. Click **Install**. The Power should appear under **Installed**.
5. Check it: ask in chat "Use the QuantumVault Security Engineering Power to review backend/app/services/tls_engine.py". Then record whether the Power activated.

If nothing happens, open **View → Output**, choose the Kiro log channel in the drop-down, and copy the lines logged around the install attempt.

The manifest has no `license` field yet. Add one (for example `"license": "MIT"`) once you choose the project's LICENSE, so the two match.

## 6. Hooks
- After restarting the session, open **Agent Hooks** in the Kiro panel. Five hooks should be listed, and each can be switched on or off with its eye icon.
- These hooks trigger only on files the agent saves, never on your own edits.
- All five only add review instructions. None runs a command.

## 7. Reviewers
In chat, ask "Use the qa-reviewer agent to review …". You can also pick a reviewer from the agent picker at the bottom of the chat input. The reviewers are read-only and have no shell, web or MCP access.

## MCP
No MCP server is needed or installed. One optional, free candidate for later is a Playwright browser MCP. It could automate Step 34C browser checks such as page loads, the cookie flow and keyboard paths.
- **Benefit:** repeatable UI checks instead of manual clicking.
- **Permissions:** it launches a local browser and can open URLs.
- **Dependencies:** Node and downloaded browser binaries (hundreds of MB).
- **Risks:** the agent controls a browser, and visited pages are untrusted input.

Install it only if you approve it.
