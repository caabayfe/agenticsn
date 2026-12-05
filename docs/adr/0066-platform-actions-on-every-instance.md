# 0066. Platform actions: the install performs, on every instance, the setup an update set cannot carry

- Status: Proposed. The product owner chose the direction on 2026-12-05 (option D: "split by kind").
  The same day the owner answered: running a job once on test and production is allowed as an
  action; problem-review's backfill is an action; zero-touch is included. Spikes S-A1 to S-A5 must
  pass before this is accepted.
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
     - ai-search: {}
     - now-assist: {}
     - now-assist-panel: {}
     - skills: { names: ["Incident summarization", "Resolution notes generation"] }
     - portal-assistant: { portals: [esc] }
     - playbook: { publish: "Advanced Major Incident", deactivate: "Major Incident Process" }
     - atf-suite: { refresh: "ACC shipped problem tests (PRB MGMT)", on: [development, test] }
     - run-job: { job: "ACC backfill: problem risk approvals", after: promotion, note: "marks open problems that need approval" }
   ```
   The catalogue is closed. A new type is an amendment to this ADR, with its spike. Each type has
   three parts, all in snagentic, each with contract tests over recorded HTTP:
   - **check**, read-only: done, still as shipped (so the action applies), set by someone (kept),
     or not possible yet (and why);
   - **apply**;
   - **verify**, read back.

3. **The keep rule.** An action applies only to what is still as ServiceNow shipped it, or not yet
   done. Something someone switched off is never switched back on, and nothing is re-applied later
   (owner, 2026-12-01: no automation re-applies configuration).
   - **`run-job` runs once per instance and module version.** The instance's journal records the
     run. The same version never runs it again. A new version runs it again only when the job's
     script changed.
   - **Jobs a run may name.** Only jobs that ServiceNow or the pack ships, found by name and scope,
     never an arbitrary script. The plan shows the hash of the job's script, so approving the plan
     approves that code.

4. **How actions reach the instance.**
   - **Typed actions** call the REST endpoints that ServiceNow's own pages call (Now Assist Admin,
     AI Admin Center, the guided setups, AI Search Status), as the installer user. They don't use
     a script include from global.
   - **Each type first checks that its endpoint exists.** A missing endpoint is a failure with a
     hint, never a guess.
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
   - **The command:** `install --components-only` becomes `install --platform`: components and
     actions.
   - **Same separate installer credential:** supplied at run time, never stored, the only use case
     that can use it.
   - **Same registration:** not an MCP tool, not a hook, the only write use case registered for
     test and production. An agent without the credential cannot run it.
   - **No metadata, records, data or update set actions** on test and production, as before.

   ASR-15 is amended: the exceptions are installing components and performing a module's actions,
   at parity with development, under these conditions.

7. **The plan and the report.**
   - **One line per action and instance:** would do, done, kept (with who set it), waiting
     (promotion or ServiceNow), failed.
   - **The plan id** covers the actions, their parameters, and the hashes of the scripts of
     `run-job` jobs.
   - **The report** says what each action changed, read back.

8. **ADR-0062 is superseded.**
   - **`setup:` stays readable for one release.** The plan then warns: "a setup job: move it to
     `actions: run-job`".
   - **Packs move each setup job to an action**, or drop it when the route is records or settings
     (0064).
   - **`ACC setup:` jobs become pack-internal.** A run-job's script is a job the pack ships, so an
     admin is no longer told to run it.

## Spikes before acceptance (pdi15, throwaway update sets set to ignore, everything put back)

- **S-A1, AI activations from outside:** Now Assist, the panel (setting and deployment), one skill
  as Now Assist Admin's *Activate* does, the Employee Center assistant. Each through the REST
  endpoint ServiceNow's page calls, as an admin over the API. For each: what it writes, and that
  none of it lands in the current update set.
- **S-A2, records next to actions:** a usage rule, a skill's input value, a Summary Fields row and
  `sn_nowassist_va.websearch_fallback_enabled` load as records and work whether the skill was
  activated before or after them.
- **S-A3, playbook:** publish and deactivate through the REST endpoint the playbook designer calls.
- **S-A4, run-job:** a one-time trigger for an on-demand job, created through the Table API.
  Check that it runs under the job's `run_as`, that its result can be read, and that nothing
  enters the update set.
- **S-A5, after promotion:** an action that needs a record arriving by update set is planned only
  once the set is committed.

## Consequences

- **No manual step on any instance.** Development is one install, and test and production are
  `install --platform`, once more after a promotion when an action waits for it.
- **Most of the setup code leaves the packs.** The ai pack loses its five script includes, the
  setup job, `acc.ai.setup` and the properties that copied ServiceNow's settings; its skill lists
  become `module.yaml` data. itsm and zero-touch keep their backfill and supervision scripts as
  jobs, but nobody runs them by hand.
- **snagentic takes on ServiceNow-specific knowledge**, limited to the closed catalogue. Each
  type follows ServiceNow's pages, so a ServiceNow release can break it. The endpoint check turns
  that into a clear failure, and each type has a contract test.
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
