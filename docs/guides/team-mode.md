# Team mode: one pull per instance

How a team shares one mirror of each instance through git, so the instance is pulled once, not
once per developer. Design decisions: [ADR-0004](../adr/0004-deployment-topology.md) (team mode)
and [ADR-0052](../adr/0052-the-mirror-carries-its-pull-state.md) (the shared mirror).

## In short

- **One designated puller per instance.** A scheduled CI job, signed in as a service account,
  pulls the instance and publishes `servicenow-remote/<name>` to the team's git remote.
- **Everyone else gets the mirror through git.** `integrate` and `status` fetch it. A
  developer's own `pull` asks the instance nothing while the mirror is younger than its max
  age, and, when it is older, waits for the puller unless `--now` asks. The max age is 30
  minutes by default: twice the template's 15-minute schedule. Keep it at least twice the
  job's schedule.
- **Only the puller can push the mirror branch.** Protect `servicenow-remote/*` on the git host.
- **The mirror shows the instance as the puller sees it.** Give that account read access to
  everything the team works on.

## How it works

Each mirror commit carries the state it was pulled with, in `instances/<name>/pull/`: the
watermark, fingerprints and catalog. So any clone, or a CI runner that starts empty, continues
from the commit it fetched. It never needs a full pull of its own.

A pull with a shared mirror:

1. fetches `servicenow-remote/<name>` from the remote;
2. continues from whichever of the local and the shared branch was pulled later;
3. asks the instance nothing if that mirror is younger than `max_age_minutes`;
4. when it is older, and another user published it, asks the instance nothing either, unless
   `--now` is given: the mirror is **stale**, and the puller's next run is what refreshes it
   ([ADR-0052, A2](../adr/0052-the-mirror-carries-its-pull-state.md#a2-developer-pulls-outside-maxage-accepted-2026-11-10-built)).
   The puller itself, and a mirror that names no puller yet, pull from the instance as before.

So the instance sees one puller, whatever the team's size. If the scheduled pull is late or
failing, developers see a stale mirror, and `status` says so, instead of each of them starting
to pull on their own.

`pull --publish` then pushes the result, fast-forward only. Two publishers can't split the
branch's history: a refused push fetches, continues from the newer commit and tries once more.

## Set up

### 1. Name the shared mirror

In the workspace repository, add the instance with the remote that holds the team's mirror:

```sh
snagentic instance add dev --url dev12345 --username svc_snagentic --kind development \
  --shared-mirror origin
```

Then set the max age in `instances/dev/instance.yaml` (or add the whole setting to an existing
one), and commit it:

```yaml
shared_mirror:
  remote: origin
  max_age_minutes: 30   # a pull asks the instance nothing while the mirror is younger
```

```sh
git add instances/dev/instance.yaml && git commit -m "add dev"
```

**Why twice the schedule.** `instance add` writes 30 minutes, twice the template's 15-minute
schedule. A mirror is already a few minutes old when it's published: the pull's own run time,
the queue, and GitHub starting scheduled runs late, often by minutes. With a max age equal to
the schedule, the mirror would be stale for part of every cycle, and developers would see a
"stale" `status` after every late run. Keep `max_age_minutes` at least twice the schedule: 30
for every 15 minutes, 60 for every 30. Then a stale mirror means a scheduled run was missed.

`--username` names the puller's service account. Developers sign in as themselves without
changing it: see [who signs in](#who-signs-in).

### 2. Give the puller read access

The puller's account decides what the mirror holds. A record it can't read isn't in the
mirror, for anyone. Give it:

- read access to every table and application the team works on, including the dictionary
  (`sys_dictionary`, `sys_db_object`), so `describe` and `adopt` see the whole catalog;
- read access to the change feed (`sys_metadata`, `sys_update_xml`), so incremental pulls find
  every change;
- on test and production, `snc_read_only` and no write roles
  ([ADR-0012](../adr/0012-production-read-only-by-construction.md)).

Why it matters: a pull by the account that wrote the mirror removes records it no longer sees.
A pull by any other account adds and changes records, but never removes one just because its
own listing left it out (ADR-0052, item 4). So the mirror follows the puller's access, and a
developer with narrower access can't delete records from it.

### 3. Add the scheduled pull

Copy the template
[`packaging/ci/github/snagentic-pull.yml`](../../packaging/ci/github/snagentic-pull.yml) to
`.github/workflows/snagentic-pull-dev.yml`. Use the copy from the release you install, so its
commands match the binary. Replace `dev` and `DEV` with your instance name.

Then set, in the repository's settings:

| Setting | Kind | Value |
|---|---|---|
| `SNAGENTIC_DEV_PASSWORD` | secret | The puller's password, or its OAuth client secret |
| `SNAGENTIC_DEV_URL` | variable | The instance URL, for example `dev12345.service-now.com` |
| `SNAGENTIC_MIRROR_DEPLOY_KEY` | secret, optional | The private half of a deploy key with write access (step 4) |

`SNAGENTIC_DEV_KIND` is set in the workflow itself. It must match `kind` in `instance.yaml`.
The URL and kind stay in the CI configuration, so a pull request can't change them together
with `instance.yaml` ([credentials](credentials.md#in-ci-and-on-servers)).

The template:

- runs every 15 minutes, half the 30-minute max age above, and on demand;
- checks out one commit of the default branch, blobless and sparse: only `snagentic.yaml`,
  `.gitignore` and `instances/dev/instance.yaml`. The default branch holds the integrated
  mirror, gigabytes on a large instance, and the pull never reads it, because it writes the
  mirror branch with git plumbing;
- fetches the last commit of `servicenow-remote/dev` with its files, not the branch's history.
  The pull reads the mirror's files (its state, and the records it compares); a blobless fetch
  would download each file in its own request;
- runs one pull of the instance at a time (`concurrency`), and never cancels one halfway;
- grants no permissions by default, and `contents: write` only to the job that publishes;
- pins every action by commit SHA;
- installs a pinned snagentic version, and fails unless the install script verified its build
  provenance ([ADR-0043](../adr/0043-upgrade-and-installers-verify-build-provenance.md));
- keeps `.snagentic/dev/trust.json` across runs with `actions/cache` (below);
- runs `snagentic pull dev --now --publish`. `--now` makes the scheduled pull always ask the
  instance, even when the last one is a little younger than the max age.

**Why the job caches `trust.json`.** A pull doesn't rely on the catalog in the mirror commit for
redaction: anyone who can push the mirror branch could edit it. Which fields are passwords and
which classes hold credentials comes from a catalog the clone read from the instance itself. The
clone keeps only that catalog's digest, in `.snagentic/<name>/trust.json`. The file holds a hash,
no credential and no instance data, and it's the only file the job caches. Each run saves a new
entry and restores the newest one.

Without the cache, for example on the first run or after GitHub evicts the entry, the job reads
the catalog from the instance once, the first time a run has something to write. Runs that find
nothing new read nothing more. The catalog read lists every class, every scope and the
dictionary rows typed as script, HTML, CSS, XML, JSON or password. It doesn't list the whole
dictionary. Each list takes one request per page (500 to 1,000 rows, fewer when the instance is
slow), plus one empty page. That is about 17 requests on a PDI, and 25 to 45 on an instance with
about a million metadata records (10,000 classes, 1,000 scopes, 6,000 typed fields).

**The first pull of a large instance.** The job's first run makes a full pull, and its limit is
60 minutes (`timeout-minutes`). A full pull resumes where it stopped, but from its checkpoint in
`.snagentic/dev/`, which a hosted runner discards after each run: a first pull stopped at the limit
starts over on the next run, and never finishes. A PDI's first pull takes a few minutes. One of an
instance with about 870,000 metadata records in 2,880 classes took 74 minutes at the test and
production limits (2 requests at a time, 5 a second; 7,445 requests). For an instance that size,
make the first full pull once from a workstation, with the puller's account, and publish it before
you protect the mirror branch (step 4):

```sh
snagentic pull dev --publish
```

The job then starts from that mirror, and each run fetches only what changed: on the same instance,
24 requests and a few seconds when nothing did.

Raise `SNAGENTIC_VERSION` on purpose, after reading the changelog. Use the same version on the
developers' machines.

### 4. Protect the mirror branch

Anyone who can push `servicenow-remote/*` can change what the whole team sees as the instance.
So only the puller may push it:

1. Create a deploy key for the repository with write access. Store its private half as the
   `SNAGENTIC_MIRROR_DEPLOY_KEY` secret. The template's checkout uses it.
2. Add a branch ruleset for `servicenow-remote/*` that restricts creations, updates and
   deletions, and blocks force pushes.
3. Allow only that deploy key to bypass the ruleset.

Without a deploy key, the template pushes with the workflow's own token. Then any workflow in
the repository with `contents: write` can push the mirror too. Protect the workflow files with
required reviews.

snagentic checks what it can: it refuses a watermark later than the instance's clock, a
publish by an account other than the one that wrote the mirror, and a shared mirror whose
history was rewritten rather than extended (a force push): each clone remembers the shared
commit it last fetched, and stops if the new tip doesn't contain it. It can't detect a watermark
someone moved back by hand. Branch protection is what stops that.

### 5. Protect the default branch

In team mode, a push accepts only the waivers in `waivers.yaml` on the remote's default branch
(for example `origin/main`), so every accepted waiver has passed a pull request (ADR-0058).
That is as strong as the review of that branch: add a ruleset that requires a pull request and
a review to change it.

A developer who needs a waiver opens a pull request for it. Once it is merged, `git fetch
origin` makes it apply to every branch of that clone. A waiver that is only on the developer's
branch waives nothing, and `plan-push` says so. A clone that wasn't made with `git clone` runs
`git remote set-head origin --auto` once, so it knows which branch is the default.

## Daily developer flow

Each developer clones the workspace repository and signs in once:

```sh
snagentic auth login dev --username jdoe     # your own user; see "Who signs in" below
```

Then:

```sh
snagentic status             # the shared mirror's age, and whether it holds pulls you lack
snagentic integrate dev      # fetches the shared mirror, then merges it into your branch
snagentic pull dev           # takes the shared mirror; asks the instance only as status says
```

- `status` suggests `integrate` when the shared mirror is ahead of your branch.
- A `pull` inside the max age sends no request to the instance. `--now` pulls anyway.
- When the shared mirror is older than its max age, `status` calls it **stale** and names its
  puller, and `next` says to wait for the puller's next scheduled run, or to run
  `snagentic pull dev --now`. A `pull` without `--now` takes the stale mirror as it is and asks
  the instance nothing (mode `stale`); `--full` and `--verify` need `--now` too. Use `--now`
  when you need data newer than the mirror, and tell whoever runs the scheduled job if it stays
  stale.
- Never use `--publish` on your own machine. Publishing is the scheduled job's work.
- `pull`, `integrate` and `status` call the git remote with your own git credentials. Instance
  secrets never reach git.

Your agent's skills follow `status`. An agent doesn't offer a pull just because your clone
never pulled.

### Git settings for a large mirror

`snagentic init` tunes git for repositories with hundreds of thousands of files:
`feature.manyFiles` and `core.untrackedCache`. A
`git clone` doesn't copy a repository's settings, so a teammate's clone and the CI runner start
without them, and `git status` on a large mirror is several times slower.

- `snagentic doctor` reports a clone that lacks them (`git-tuning`).
- The first `integrate` or `pull` in a clone sets them, and says so. These are the commands
  that write the mirror into the clone, so they're the first ones whose speed depends on it.
- Only in the clone's own `.git/config`, never your global git configuration, and only
  settings that have no value yet. A value you set yourself, in any scope, even `false`, stays.

snagentic doesn't use git's file watcher (`core.fsmonitor`). It makes `git status` faster on a
large mirror, but when the watcher stops answering, every git command in the workspace waits for
ever. Versions up to 2.41 turned it on: the first `integrate` or `pull` of a later version turns
it off in the workspace and stops it. To use it for your own git commands, set it in your global
git configuration; snagentic's own never use it.

### Line endings

`snagentic init` writes `instances/** -text` into the workspace's `.gitattributes`. git then
checks the mirror out byte for byte on every platform. Without it, a Windows clone with
`core.autocrlf=true` (the Git for Windows default) checks scripts out with CRLF line endings, and a
script edited there would be pushed to the instance with CRLF. snagentic's own change detection
doesn't depend on it: record hashes read CRLF as LF, so a CRLF working copy never shows as a
change.

Workspaces created before this rule existed lack it, and `snagentic doctor` says so
(`mirror-line-endings`). snagentic doesn't add it for you: `.gitattributes` is committed and shared
by the whole team. To add it, once, in one clone:

1. Commit or push any edits under `instances/` first. With the rule, git stops converting them
   and would commit CRLF.
2. Add the line `instances/** -text` to `.gitattributes`, and commit only that file
   (`git add .gitattributes`, never `git commit -a`).
3. Push it. Everyone gets it with their next `git pull` of the workspace.

A clone whose mirror was already checked out with CRLF (Windows with `core.autocrlf=true`) may
then show every mirror file as modified. Don't commit them. Check the mirror out again, once, with
nothing uncommitted under `instances/`:

```sh
git rm -r --cached -q instances
git checkout HEAD -- instances
```

`git status` is clean afterwards, and the files have LF line endings. Don't use
`git add --renormalize` for this: it would record the CRLF copies in the mirror. macOS and Linux
clones, and Windows clones with `core.autocrlf=false`, already have LF and need nothing.

## Who signs in

ADR-0004 asks each developer to push with their own instance user, so update sets show who made
each change. [ADR-0054](../adr/0054-each-developer-signs-in-as-themselves.md) makes that work
without touching the committed `instance.yaml`. The username comes from the first of:

| Source | Set by | Used for |
|---|---|---|
| `SNAGENTIC_<NAME>_USERNAME` | the CI or server configuration | a job that signs in as someone else than `instance.yaml` names |
| this clone's identity | `snagentic auth login <name> --username <you>` | each developer's clone |
| `auth.username` in `instance.yaml` | the team, committed | the puller: the scheduled pull, and solo mode |

So name the puller's service account in `instance.yaml`, and each developer signs in once as
themselves:

```sh
snagentic auth login dev --username jdoe    # jdoe's password; stored for jdoe@<host>
snagentic instance list                     # dev  development  jdoe (this clone)  https://...
```

- The identity is kept in the OS keychain, next to the password, and bound to the instance's
  URL and kind like it. It belongs to this clone (its folder) and this instance: another clone,
  even on the same machine, still uses `instance.yaml` until it logs in. Moving the clone to
  another folder needs one more `auth login`.
- One username is used everywhere: the keychain item `jdoe@<host>`, the check that the instance
  signed in jdoe, the update sets and preferences a push uses, and the user a pull records.
- `doctor`, `instance list` and the start of `pull` and `push` say who they act as, and where
  that came from: `environment`, `this clone` or `instance.yaml`.
- A pull from a developer's clone counts as another user's: it adds and changes records, and
  never removes one by absence. Only the puller can `--publish`.
- Changing the identity never releases someone else's password: the password is still found
  by `<username>@<host>`. A new identity finds nothing until that person logs in.
- `snagentic auth logout dev` deletes the password and the identity. The clone then signs in
  as `instance.yaml`'s user again.
- With an OAuth client ([ADR-0021](../adr/0021-oauth-client-credentials.md)), the user is the
  client's OAuth Application User, and `--username` doesn't apply.
- A clone that only reads (status, integrate, describe, search) doesn't need an instance
  login at all.

## One push per instance user at a time

A push makes its update sets and application the instance user's current ones while it loads,
then puts the earlier ones back. These are the user's preferences on the instance, so they are
shared by every push signed in as that user.

- In one clone, the workspace lock keeps two commands from changing the same instance at once.
  The lock is a file in that clone (`.snagentic/<name>/workspace.lock`), so it does not see
  another clone, another git worktree or another machine.
- Two pushes signed in as the same user at the same time can record each other's changes in the
  wrong update set, and leave the user's current update set pointing at the other push's batch.
- snagentic doesn't detect this. The push reads each preference only before it switches it, and
  finding a change made under it would take an extra request per preference.

So:

- Each developer signs in as themselves (see [who signs in](#who-signs-in)). Pushes by different
  users never share preferences.
- Where a user is shared, such as a service account or CI, run one push for that user at a
  time: a CI concurrency group, or one clone that pushes.
- If two pushes did overlap, check the update set each push reports. A load that isn't in its
  update set is reported as not captured. Then set your current update set on the instance
  again.

## Troubleshooting

| Code | Meaning | What to do |
|---|---|---|
| `status` says stale | The scheduled pull hasn't published for longer than `max_age_minutes` | Check the scheduled job's runs. Meanwhile, `pull --now` asks the instance yourself |
| `publish-rejected` | The remote refused the mirror branch twice: another pull published in between | Run the pull again. Pushes are fast-forward only, so nothing was lost. If it repeats, check that only one job pulls this instance |
| `publish-refused` | The shared mirror was written by another instance user | Publish only from the scheduled job, signed in as the puller. On your machine, pull without `--publish` |
| `publish-needs-shared-mirror` | `--publish` on a profile without `shared_mirror` | Add `shared_mirror` to `instance.yaml`, or pull without `--publish` |
| `mirror-moved` | Another pull moved the mirror branch while this one ran. Nothing was committed | Run the pull again: it continues from what the other pull left |
| `watermark-in-future` | The mirror's state says it was pulled later than the instance's clock. A pull didn't write that state | Run `snagentic pull <name> --full` from the puller, and check who can push `servicenow-remote/<name>` |
| `workspace-locked` | Another command is changing the instance in this workspace, or this workspace's own files | Wait for it to finish. If it's no longer running, remove the lock file the hint names: `.snagentic/<name>/workspace.lock`, or `.snagentic/workspace.lock` |
| `git-command-failed` | A git fetch or push failed | Check your git credentials for the remote, and that the remote named in `shared_mirror` exists (`git remote -v`) |

See also: [getting started](../getting-started.md#team-mode-one-pull-per-instance),
[credentials and instance trust](credentials.md).
