# 0076. A person's folders and answers are saved on their computer

- Status: Accepted (product owner, 2026-12-21, on a plan that kept nothing because of ADR-0071:
  "the settings and folders should be saved, ADR-71 is not correct"). What is saved, where, and
  what wins over it are this ADR's proposal for it.
- Date: 2026-12-21
- Requirements: G1, ASR-05, ASR-10
- Amends: 0071 (decision 4: the console "keeps no state of its own"; decision 7: "no file lists"
  the root of the workspaces), 0038 (item 7: where packs are looked for)
- Relates to: 0014 (the workspace's layout, unchanged), 0020 and 0054 (credentials, unchanged),
  0059 (the client's licences), 0077 (the install panel)
- Evidence, 2026-12-21: to use an accelerator from the page a person had to open the workspace's
  `snagentic.yaml` in a text editor and add `accelerators.paths`, once for each workspace; to keep
  workspaces elsewhere, to set a variable in their shell; and to tick the same client's licences
  and type the same data folder at every install.

## Context

ADR-0071 made the console keep nothing, to keep it from growing an approval store or durable
jobs. The rule caught too much: a folder the person always uses is not a job. It put the console
out of reach of the people it was built for, who edit neither a YAML file nor a shell profile.

## Decision

1. **snagentic keeps one settings file for each person, on their computer**:
   `snagentic/settings.json` in their configuration folder (`~/Library/Application Support` on
   macOS, `%APPDATA%` on Windows, `~/.config` elsewhere, `XDG_CONFIG_HOME` where it is set).
   It is outside every workspace: it is a person's, not a team's, and is never committed.
2. **It holds:**
   - the folder their workspaces are kept in;
   - the folder that holds accelerators, for every workspace;
   - the folder with the clients' own data;
   - the licences answered for each instance and accelerator, by the instance's address.
3. **It never holds a password, a token or a client secret.** Those stay in the keychain.
4. **Two use cases, so the terminal has them too:** `settings show` and `settings save`. Saving
   changes only what is named. A folder is checked before it is kept: accelerators must be found
   in it (or in its `packs` folder), workspaces cannot be inside a git repository, the data
   folder must exist. Neither is an MCP tool.
5. **What is more specific wins.** For workspaces: `SNAGENTIC_WORKSPACES_DIR`, then the saved
   folder, then `~/snagentic`. For accelerators: the workspace's own `accelerators.paths`, which
   a team commits, then the saved folder, then the packs snagentic ships.
6. **A saved answer is a starting point, never a decision.** The page fills in the licences and
   the data folder; the install still shows each one, and the terminal's commands use neither
   unless they are given. **The source of the data is never saved**: demo data is a deliberate
   choice each time, with the tick that the instance is not a client's.
7. **The page saves an install's licences when it checks the install**, and has a Settings page
   for all of it.
8. **A file that cannot be read stops the command that needs it**, and is never written over.
9. **The rest of ADR-0071's decision 4 stands**: no durable job, no approval store, no token kept.
   A plan is still approved by its id.

## Consequences

- A new person connects an instance, names the accelerators' folder once, and installs.
- Two computers of one person have their own settings.
- A pack that a person's saved folder offers can be missing on a colleague's computer. The
  workspace's `accelerators.paths` stays the way to pin one version for a team.
- Moving the workspaces folder moves no workspace: those in the old one leave the list, and the
  page says where it looks.

## Alternatives considered

- **Keep nothing (ADR-0071).** Turned down by the product owner.
- **The browser's storage.** Lost with the console's port at each start, and out of the terminal's
  reach.
- **In each workspace.** The folder of the workspaces cannot be in one, and the file would be
  committed with one person's paths.
- **The console writes `accelerators.paths` into the workspace.** A person's path in a team's file.
- **`accelerator install` uses the saved licences by itself.** A command would then do something
  its line does not say.
