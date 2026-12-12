# 0066. Platform actions: the install performs, on every instance, the setup an update set cannot carry

- Status: Accepted (product owner, 2026-12-05: "let's approve ADR-0066 and start running the
  spikes to prove that it will work"). That includes decision 7, the change to the safety
  invariant. The direction (option D, "split by kind") and the answers were given the same day:
  running a job once on test and production is allowed as an action; problem-review's backfill is
  an action; zero-touch is included. Spikes S-A1 to S-A5 prove it before the build. A spike that
  fails reopens the decision it touches, as an amendment to this ADR. Amended the same day with the
  spike results and, by the product owner's choice ("option D"), jobs split by risk.
- Date: 2026-12-05
- Requirements: G1, ASR-15, ASR-16
- Amends: 0012 and 0038 section 5 (a second, bounded write on test and production), ASR-15
- Supersedes: 0062 (setup jobs an admin runs once)
- Relates to: 0049 (writes kept out of the module's update set), 0060 (users and roles are data),
  0064 (settings that name a record), 0065 (scheduled job deletes)

## Context

ServiceNow moves two kinds of change in two different ways:

- **Configuration and customization** travel in update sets. The client promotes them (retrieve,
  preview, commit). ADR-0038 builds on this.
- **Switching on what ServiceNow ships** is done on each instance and never promoted. Plugins and
  store applications are the known case (ADR-0038 point 3). The same holds for:
  - Now Assist Admin's *Activate* on a skill;
  - the guided setups (Now Assist in Virtual Agent on a portal);
  - AI Search provisioning, a request to ServiceNow's cloud;
  - publishing a playbook (ServiceNow's SDK says to activate a deployed playbook on the instance);
  - refreshing an ATF suite from its filter;
  - running a Performance Analytics historic collection;
  - a one-time backfill over each instance's own records.

  ServiceNow community guidance says to activate Now Assist skills on each instance, not by
  update set, because activation writes records across several scopes.

Today the packs handle the second kind with setup jobs (ADR-0062): an on-demand scheduled job that
an admin runs by hand, on development and again on every instance an update set reaches.
ADR-0064 and pack PRs #288 and #290 already replaced the jobs that only named a record. What
remains costs a lot:

- **Steps get forgotten.** On a demo instance nobody ran *ACC setup: major incident*, and the
  decision notices reached nobody (ADR-0062's own context).
- **Custom code on the client's instance.** The ai pack's *ACC setup: AI enablement* needs 1,170
  lines of server script, its own account (`acc.ai.setup`, created by hand on every promoted
  instance, 0060), and a call from global through AI Admin Center's internal proxy that goes
  around Now Assist Admin's scope protection (`sn_nowassist_admin.whitelisted_scopes`). The team
  that runs the accelerators is not senior enough to debug that (owner, 2026-11-11).
- **Every instance after development is manual.** A promotion runs no job.

The product owner wants accelerators "as ServiceNow native as possible, but deployed without manual
steps", with a very fast initial setup as the first goal (2026-12-05).

The setup that remains after #290 (pack `main`, 2026-12-05):

| Pack | Module | Setup | Kind |
|---|---|---|---|
| ai | ai-enablement | AI Search, Now Assist, the panel, about 60 skills, the Employee Center assistant | Activation |
| itsm | incident-swarming-knowledge | AI Search | Activation (duplicates ai-enablement's) |
| itsm | major-incident-workspace | Publish the Advanced MI playbook, deactivate the shipped one | Activation |
| itsm | problem-core | Refresh the shipped problem ATF suite | Activation (development and test) |
| itsm | incident-, problem-, request-analytics | Historic data collection (shipped inactive, on demand) | Run once per instance |
| itsm | problem-review | Mark open problems that need risk approval | Backfill over the instance's records |
| itsm | request-portal | A property switches shipped filters' Active flag | Configuration: ships as records (no action) |
| zero-touch | zt-l1-specialist, zt-outage-deflection, zt-scorecard | Worker execution mode, agent team membership, historic collection | Run once per instance |

## Decision

1. **Each change has exactly one route, chosen by its kind.**
   - **Records:** everything that is configuration or customization. It ships as source in the
     module's update set on development (ADR-0038, 0064) and reaches test and production by the
     client's promotion.
   - **Actions:** switching on what ServiceNow ships, provisioning, publishing, and one-time runs
     over an instance's own records. They are listed in `module.yaml` and the install performs
     them on every instance.
   - An action's writes never enter the module's update set. snagentic runs the actions with an
     update set set to ignore as the current one, as 0049 does for demo settings, and puts the
     user's current application and update set back afterwards. Otherwise promotion would apply
     the same change a second time, on top of the action.

2. **A module lists its actions**, in the order to run them:
   ```yaml
   actions:
     - run-job: { job: "ACC action: Now Assist and its panel", kind: settings, on: [development, test, production], note: "Now Assist and the panel setting on, through NowAssistConfig" }
     - skills: { names: ["Incident summarization", "Resolution notes generation"] }
     - assistant: { deployment: "ServiceNow Otto panel - Platform (default)" }
     - run-job: { job: "ACC action: publish the Advanced MI playbook", kind: settings, after: promotion, on: [development, test, production], note: "through sn_pad.PDAutomationProvider" }
     - run-job: { job: "ACC backfill: problem risk approvals", kind: data, after: promotion, on: [development, test, production], affects: { table: problem, query: "active=true^approval=not requested" }, note: "marks open problems that need approval" }
   ```
   After the spikes (amendment below), the catalogue has three types:
   - `skills`, which activates shipped skills;
   - `assistant`, which switches on a Now Assist deployment;
   - `run-job`, which runs a job the pack or ServiceNow ships, once.

   Everything else (Now Assist, the panel setting, AI Search, playbooks, ATF suite refresh,
   historic collections, backfills) is a small pack job that calls ServiceNow's own server API,
   run by `run-job`.
   The catalogue is closed. A new type is an amendment to this ADR, with its spike. Each type has
   three parts, all in snagentic, each with contract tests over recorded HTTP:
   - **check**, read-only: done, still as shipped (so the action applies), set by someone (kept),
     or not possible yet (and why);
   - **apply**;
   - **verify**, read back.

3. **The keep rule.** An action applies only to what is still as ServiceNow shipped it, or not yet
   done. Something someone switched off is never switched back on, and nothing is re-applied later
   (owner, 2026-12-01: no automation re-applies configuration).
   - **`run-job` runs once per instance and module version.** The journal records the run. The
     same version never runs it again. A new version runs it again only when the job's script
     changed.
   - **Where the journal lives.** It is the install's journal in the workspace, as for components
     (0038 section 4). A workspace can be lost, or a second one can install, so the journal only
     saves runs; it is not the guarantee. The guarantee is that **every `run-job` job is
     idempotent**: running it again changes nothing already done (problem-review's backfill
     already is). The job's spec test runs it twice and shows the second run changes nothing, and
     the job's README states it. A missing journal
     therefore costs a harmless second run, never a second change.
   - **"Still as shipped" needs evidence from the platform.** It cannot be guessed from who
     created a row. For each typed action, S-A1 must show how the platform tells "never touched"
     apart from "switched off by someone": a version history entry, an audit row, or a status
     field. The type's check uses exactly that signal. Where no such signal exists, the check
     treats the item as someone's choice and leaves it, so an action never switches back on
     something an admin turned off (owner, 2026-12-01).
   - **Jobs a run may name.** Only jobs that ServiceNow or the pack ships, found by name and scope,
     never an arbitrary script. The plan shows the hash of the job's script, so approving the plan
     approves that code.

4. **How actions reach the instance, in order of preference.** ADR-0038 section 8 keeps modules
   on ServiceNow's supported practice, so each type uses the first route that exists:
   1. **A documented API or the SDK:** for example the CI/CD API (`sn_cicd`), or what ServiceNow's
      SDK documents for activating a deployed playbook.
   2. **Only where no documented route exists, the REST endpoint ServiceNow's own page calls**
      (Now Assist Admin, AI Admin Center, the guided setups, AI Search Status), as the installer
      user. This route is not supported by ServiceNow, and a patch can change it. The ADR names
      each such endpoint, per type, in the table below, which the spikes fill in, so accepting this
      ADR accepts each one by name.
   - **No type uses a script include from global.**
   - **Each type first checks that its route exists.** A missing route is a failure with a hint,
     never a guess.

   | Type | Route (proven on pdi15, 2026-12-05) | Documented? |
   |---|---|---|
   | skills | `POST /api/sn_nowassist_admin/now_assist_admin_console_api/util`, operations `ACTIVATE_SKILL_CONFIG` and `UPDATE_DELIVERY_MODE`: Now Assist Admin's own scripted REST API, the call its console makes | No: ServiceNow's scripted REST API, not in the public REST reference |
   | assistant | `PUT /api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant/{id}`: Now Assist in Virtual Agent's own scripted REST API. It flips the state, so it is called only after reading the deployment off | No: the same |
   | run-job | Table API on the job itself: `run_type` once, `run_start` a few seconds ahead, `run_as` the installer user. ServiceNow's own scheduler creates the trigger, as a save from *Execute Now* does. The job's fields are then put back as shipped | Yes: the Table API; scheduling is the platform's |
   - **`run-job`** creates the one-time trigger that *Execute Now* creates. It waits for the job
     within a budget, honours cancellation, and reads the result back.
   - **A lost response** leaves the state unknown. The journal holds the request, and the next run
     checks the state instead of requesting again, as components do (0038 section 4).

5. **When actions run.**
   - **Development:** after the components. An action that `needs` a module's records runs after
     the push. Everything happens in one install.
   - **Test and production:** with the components, at parity. The plan may only perform the
     actions that a completed development install recorded for the same profile, with the same
     parameters.
   - **Actions that wait for promotion.** An action marked `after: promotion` (it needs records
     that only promotion brings) is planned once those records are present. Until then the plan
     shows "waiting for promotion". The client's pipeline, or an admin, runs the same command
     again after the commit.
   - **Actions that complete later:** an action ServiceNow completes later, such as AI Search
     provisioning (hours), reports "requested". Later actions that need it wait for a later run.

6. **Test and production: the second bounded write.** Section 5 of 0038 is extended, not loosened:
   - **The command:** a new `install --platform` does components and actions.
     `install --components-only` stays, unchanged, for a client who wants no actions.
   - **Verified after, at parity of results.** After actions on test or production, a read-only
     check runs each action's check again and compares the result with what development's journal
     recorded: the same skills on, the same playbook published, the job run. The report lists any
     difference as drift; nothing is applied to fix it. The plan's parity rule covers what is
     planned, and this check covers what actually happened.
   - **Same separate installer credential:** supplied at run time, never stored, the only use case
     that can use it.
   - **Same registration:** not an MCP tool, not a hook, the only write use case registered for
     test and production. An agent without the credential cannot run it.
   - **No metadata, records, data or update set actions** on test and production, as before.

   ASR-15 is amended: the exceptions are installing components and performing a module's actions,
   at parity with development, under these conditions.

7. **The safety invariant this changes, by name.** AGENTS.md lists, under "Safety invariants
   (never weaken, always tested)": *"Never add production 'reads' that write: debug properties,
   background scripts, job, ATF or flow execution, cache flushes, impersonation, scripted REST
   calls."* `run-job` is job execution on test and production, and ATF work (a suite refresh) runs through it. Calling
   them a bounded write does not get around this: a job runs server code as its `run_as`, often an
   admin. The product owner decided on 2026-12-05 to allow running a job once on test and
   production as an action. This ADR states that change explicitly, and its acceptance accepts it.
   - **The invariant becomes:** reads never write, without exception. The only writes on test and
     production are the two bounded ones of 0038 section 5 and this ADR: components, and the
     actions a completed development install recorded, run through `install --platform` with the
     separate credential.
   - **A job may run on production only when its module says so**, with
     `on: [development, test, production]`; the default is development and test. A job that
     changes data needs a further approval there (amendment "Jobs split by risk" below). The plan shows
     the job's name, scope, `run_as` and script hash, and the hash is part of the plan id.
   - **Only jobs that ServiceNow or the pack ships, found by name and scope, may run.** No action
     takes a script as a parameter. Background scripts, flows, impersonation and cache flushes stay
     forbidden on test and production.
   - **ATF runs on test only.** A `run-job` that touches ATF declares `on: [development, test]` and never runs on production, which is ServiceNow's own
     practice: ATF is not run on production.
   - **AGENTS.md and the safety tests are updated in the same change** that builds this.

8. **The plan and the report.**
   - **One line per action and instance:** would do, done, kept (with who set it), waiting
     (promotion or ServiceNow), failed.
   - **The plan id** covers the actions, their parameters, and the hashes of the scripts of
     `run-job` jobs.
   - **The report** says what each action changed, read back.

9. **ADR-0062 is superseded.**
   - **`setup:` stays readable for one release.** The plan then warns: "a setup job: move it to
     `actions: run-job`".
   - **Packs move each setup job to an action**, or drop it when the route is records or settings
     (0064).
   - **`ACC setup:` jobs become pack-internal.** A run-job's script is a job the pack ships, so an
     admin is no longer told to run it.

## Amendment of 2026-12-05: what the spikes proved (pdi15)

Report: `docs/reports/spike-0066-platform-actions-pdi15.md`. Everything ran in two update sets set
to ignore, and was put back afterwards.

1. **The catalogue shrinks from eight types to three** (decision 2): `skills`, `assistant` and
   `run-job`.
   - The routes the other five would have needed are refused or internal:
     - a Table API write to Now Assist's settings values is refused by ServiceNow's ACLs;
     - AI Admin Hub's settings go through a UI data broker, which is not usable over REST;
     - `wfa_fluent/activate_flows` ignores playbooks (ServiceNow's SDK activates only flows and
       actions).
   - ServiceNow's server APIs do all of it (`NowAssistConfig`, `sn_ais.InfrastructureApi`,
     `sn_pad.PDAutomationProvider`, `sn_atf.TestSuiteProcessor`), so a short pack job calls them
     and `run-job` runs it.
2. **`run-job` runs the job as the installer user** (decisions 1 and 4). A job's writes are
   captured in its run-as user's current update set. Run as `admin`, the spike's write landed in
   admin's *Default* set. Run as the installer user, it landed in snagentic's ignore set. So
   `run-job` sets the job's `run_as` to the installer user for the run, then puts `run_type`,
   `run_start` and `run_as` back as shipped.
   - **A trigger added through the Table API is refused:** ServiceNow's field ACLs blank
     `document`, `document_key`, `name` and `trigger_type`, and the scheduler never runs it. This
     is the same as on everis2 (zero-touch notes); that route is out.
3. **Idempotence held:** the same job run twice logged "created" then "unchanged".
4. **The keep rule's signal** (decision 3) is the record's version history, the same evidence
   ADR-0061 reads:
   - the current version's source is the store app, an upgrade or a plugin: as shipped;
   - it comes from an update set: changed on this instance;
   - it comes from snagentic's own ignore set: changed by an action.

   A row's creator is **not** a signal. On pdi15, ServiceNow's install created the skill status
   rows as `admin`, so the current ai-enablement check (creator other than `system` means
   someone's choice) is wrong there.
5. **Writes spread across records.** One assistant toggle wrote three records: the deployment,
   its context profile and its chat configuration. One skill activation wrote one, its status
   row. This supports treating activation as an action, not as records to promote.
6. **Records that can ship:**
   - Usage rules (`sn_nowassist_usage_rules`) and Summary Fields rows are application files.
   - A skill's input values (B10) are `sys_variable_value` rows, which have no application scope.
     They travel inside their var set's update (`sn_nowassist_skill_config_var_set`, whose XML
     embeds them). Whether ServiceNow's SDK can express that as source is open: **S-A2b**.

**Not proven yet:**
- **S-A5, after promotion:** needs a second instance with Now Assist; pdi15 is the only one.
- **The AI Search request:** pdi15 is already provisioned, so only the check could run.
- **S-A2b:** whether skill input values can ship as source (point 6).

## Amendment of 2026-12-05: jobs split by risk (product owner, "option D")

Decision 7 allowed a job on production when its module says so. The product owner chose to keep
that, with an extra, traceable approval for the jobs that change data. Most jobs only switch on
what ServiceNow ships, and blocking them on production would bring back manual steps. A job that
changes records is the real risk on production, because no update set backs it out.

1. **Every `run-job` declares its kind,** with no default:
   - **`settings`:** it switches on, publishes or configures through ServiceNow's own API
     (`NowAssistConfig`, `sn_ais.InfrastructureApi`, `sn_pad.PDAutomationProvider`, and the
     like). Its writes are configuration, which an update set captures; on an action they land
     in snagentic's ignore set (spike amendment, point 2).
   - **`data`:** it writes records that are not configuration: business records (a backfill) or
     collected data (historic analytics collection).
2. **A settings job cannot write data, enforced in code.** A rule in `rules-basic` reads the job's
   script: every write must go to a configuration table (one that extends `sys_metadata`, or one
   of the settings tables the rule names) or through a ServiceNow API on the rule's list. A write
   it cannot resolve fails the rule, so an unclear job must be declared `data`. The pack's CI gate
   runs the rule, and the install refuses a module whose settings job fails it.
3. **A data job declares what it affects:** `affects: { table, query }`, an encoded query on
   indexed fields (ADR-0016).
   - **The plan counts it, read-only:** a keyset listing of sys_ids only, within the request
     budget, so the plan says "would change 12 problems", or "at least 500" when the budget ends
     first. No row count is requested, and nothing runs to preview it.
   - **The job uses the same table and query.** The `rules-basic` rule checks that the script
     holds them, so the count and the run cannot drift.
   - **The report** counts again after the run and says how many records were changed.
4. **On production, a data job needs its own approval:**
   - the run passes `--data-jobs` and `--change <reference>`, the client's change record (free
     text; snagentic does not read the client's change system);
   - both are recorded in the journal and the report, and the reference is part of the plan id;
   - without them, the plan shows the job as "held: needs --data-jobs and --change", the rest
     of the install proceeds, and the report lists it as held, not failed. A later run with the
     approval runs only what was held.
5. **On development and test,** data jobs run with the plan's normal approval, as settings jobs
   do. Settings jobs on production need no extra flag.
6. **Everything else in decision 7 stands:** only shipped jobs, no scripts as parameters, the
   plan shows name, scope, `run_as` and script hash, ATF never on production, and AGENTS.md and the
   safety tests change in the build.

## Spikes before acceptance (pdi15, throwaway update sets set to ignore, everything put back)

- **S-A1, AI activations from outside:** Now Assist, the panel (setting and deployment), one skill
  as Now Assist Admin's *Activate* does, the Employee Center assistant. First look for a documented
  route; otherwise use the REST endpoint ServiceNow's page calls, as an admin over the API. For
  each:
  - the route, and whether it is documented;
  - what it writes, and that none of it lands in the current update set;
  - the signal that tells "never touched" apart from "switched off by someone" (decision 3):
    switch the item off in ServiceNow's page, then read what changed.
- **S-A2, records next to actions:** a usage rule, a skill's input value, a Summary Fields row and
  `sn_nowassist_va.websearch_fallback_enabled` load as records and work whether the skill was
  activated before or after them.
- **S-A3, playbook:** publish and deactivate through what ServiceNow's SDK documents; only if
  there is nothing documented, through the REST endpoint the playbook designer calls.
- **S-A4, run-job and atf-suite:**
  - a one-time trigger for an on-demand job, created through the Table API: check that it runs
    under the job's `run_as`, that its result can be read, and that nothing enters the update set;
  - idempotence, the real guarantee (decision 3): run the same job twice and show that the second
    run changes nothing. Each `run-job` job's spec test in its pack does the same;
  - whether the CI/CD API can refresh an ATF suite.
- **S-A5, after promotion:** an action that needs a record arriving by update set is planned only
  once the set is committed.

## Consequences

- **No manual step on any instance.** Development is one install, and test and production are
  `install --platform`, once more after a promotion when an action waits for it.
- **Most of the setup code leaves the packs.** The ai pack loses its five script includes, the
  setup job, `acc.ai.setup` and the properties that copied ServiceNow's settings; its skill lists
  become `module.yaml` data. itsm and zero-touch keep their backfill and supervision scripts as
  jobs, but nobody runs them by hand.
- **snagentic takes on ServiceNow-specific knowledge**, limited to the closed catalogue, and each
  type has a contract test.
- **Some types may run on routes ServiceNow does not support.** Where no documented API exists, a
  type uses the endpoint ServiceNow's own page calls. A ServiceNow patch can change that endpoint,
  and ServiceNow support will not stand behind a change made through it. The route check turns a
  change into a clear failure, but it does not make the route supported. That is the price of no
  manual step. The alternative, for each such type, is the manual step in ServiceNow's page that
  this ADR removes. Each unsupported endpoint is named in decision 4's table, so accepting the
  ADR accepts each one.
- **A second write on test and production**, bounded like the first. It runs jobs only by name,
  shipped by ServiceNow or the pack, and the plan approves each job's script hash.
- **The client's change process still sees every configuration change**, because records still
  travel only by update set.

## Alternatives considered

- **Keep setup jobs run by an admin (0062):** manual on every instance, steps forgotten, custom
  code on the client's instance (the context above).
- **Split by what an update set happens to capture:** the boundary would depend on platform
  internals. A partly captured activation would arrive by promotion and also be applied again by
  the action. ServiceNow's community advises against promoting skill activation.
- **Everything as actions, nothing by update set:** fastest, but configuration would skip the
  client's change process and contradict 0038.
- **A pack-shipped scripted REST endpoint that runs setup:** pack code exposed as an endpoint on
  production, and the same custom code the owner wants gone.
- **A job that runs once when the update set is committed:** whether ServiceNow starts it after a
  commit is unproven (a pushed job's first run is push plus one period). Nothing would report the
  result, and it cannot reach what has no record.
