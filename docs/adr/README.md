# Architecture decision records

Each significant decision gets one short record. Records are immutable once accepted. To
change a decision, write a new ADR that supersedes or amends the old one, and update the
old one's status line (`Superseded by NNNN` or `Accepted (amended by NNNN)`).

The table is generated from each record's title and `- Status:` line, and from the `- Amends:`
field of the records that amend it. Run `bun run docs` after changing a record; a test fails
when the table is stale.

<!-- adr-index:start -->
| ADR | Title | Status |
|---|---|---|
| [0001](0001-modular-monolith-hexagonal.md) | Modular monolith with hexagonal architecture and bounded contexts | Accepted |
| [0002](0002-agent-interface-model.md) | Agent interface model: files and CLI first, one small MCP, task-level skills | Accepted (amended by 0011, 0012, 0019, 0026, 0057, 0071) |
| [0003](0003-use-case-registry.md) | One use-case registry generates CLI, MCP and hook interfaces | Accepted (amended by 0012, 0071) |
| [0004](0004-deployment-topology.md) | One binary, git as the distribution layer, three operating modes | Accepted (amended by 0011, 0012, 0022, 0052, 0054, 0071) |
| [0005](0005-typescript-and-bun.md) | TypeScript compiled to a single binary with Bun | Accepted |
| [0006](0006-governance-model.md) | Governance validates any change source with three rule tiers | Accepted (amended by 0058) |
| [0007](0007-disk-format-and-hash-contract.md) | Keep the v1 disk format, mirror branch and hash contract | Accepted (amended by 0014, 0015, 0017) |
| [0008](0008-commercial-boundary.md) | Open core with a sealed premium engine behind the `Validator` port | Proposed |
| [0009](0009-engineering-practices.md) | Engineering practices: TDD, strict typing, enforced boundaries | Accepted |
| [0010](0010-v1-scope.md) | v1 scope and explicit exclusions | Accepted (amended by 0011, 0012, 0013, 0024, 0026, 0036, 0039, 0056, 0057, 0071, 0073, 0091) |
| [0011](0011-enforcement-layers.md) | Enforcement layers | Accepted (amended by 0019) |
| [0012](0012-production-read-only-by-construction.md) | Production access is read-only by construction | Accepted, pending the read-only role spike (amended by 0013, 0020, 0021, 0038, 0066) |
| [0013](0013-v1.0-release-scope.md) | v1.0 release scope | Accepted (amended by 0018) |
| [0014](0014-workspace-layout.md) | Synced data lives in a workspace with a standard layout | Accepted (amended by 0017, 0020, 0052) |
| [0015](0015-yaml-writing-style.md) | YAML writing style | Accepted |
| [0016](0016-instance-load-and-pagination.md) | Instance load and pagination policy | Accepted (amended by 0053, 0057) |
| [0017](0017-flat-record-layout-and-full-sync.md) | Flat record layout and full sync by default | Accepted (amended by 0025, 0027) |
| [0018](0018-update-sets-read-live.md) | Update sets are read live, and exported from reads | Accepted |
| [0019](0019-engine-served-through-mcp.md) | The engine is served through MCP; the harness only triggers it | Accepted (amended by 0057) |
| [0020](0020-instance-trust-outside-the-repository.md) | Instance kind and address are trusted from outside the repository | Accepted (amended by 0021, 0054) |
| [0021](0021-oauth-client-credentials.md) | OAuth client credentials, with checks bound to the authenticated session | Accepted |
| [0022](0022-pull-requests-through-the-platform-cli.md) | Pull requests are linked and opened through the git platform's CLI | Accepted |
| [0023](0023-upgrade-and-update-notice.md) | `snagentic upgrade` and an update notice, with no silent self-update | Accepted (amended by 0043) |
| [0024](0024-elevated-session-for-acl-writes.md) | ACLs are written through an elevated browser session | Superseded by 0031 |
| [0025](0025-choices-and-layouts-as-editable-child-rows.md) | Choice lists, form and list layouts, and applications are delivered from files | Superseded by 0031 |
| [0026](0026-accelerators-as-content-packs.md) | Accelerators are versioned content packs, installed through the existing flow | Accepted (amended 2026-10-14; amended by 0031, 0038, 0095) |
| [0027](0027-domains-are-record-attributes-written-explicitly.md) | A record's domain is an attribute, written explicitly on push | Accepted |
| [0028](0028-flows-authored-in-fluent-delivered-by-push.md) | Flows are authored in Fluent and delivered by push, published into the batch | Accepted (amended 2026-10-14) |
| [0029](0029-list-layouts-delivered-whole-through-fluent-load.md) | List layouts are delivered whole, through the Fluent load route | Superseded by 0031 |
| [0030](0030-what-the-platform-does-not-record-is-loaded.md) | What the platform does not record is loaded as the update it records | Superseded by 0031 |
| [0031](0031-changes-are-authored-in-fluent.md) | Changes are authored in Fluent; the mirror is read-only | Accepted (amended by 0095) |
| [0032](0032-the-sdk-runs-behind-snagentics-connector.md) | The SDK runs in-process, behind snagentic's connector | Accepted (amended by 0044) |
| [0033](0033-plans-compare-the-build-with-the-instance.md) | Plans compare the build with the instance; owned records have a base | Accepted (amended by 0046, 0063, 0095) |
| [0034](0034-the-mirror-keeps-typed-property-values-and-names-what-it-leaves-out.md) | The mirror keeps typed property values and names what it leaves out | Accepted |
| [0035](0035-pulls-scan-what-they-write-for-secrets.md) | Pulls scan what they write for secrets | Accepted |
| [0036](0036-verified-documentation-site.md) | Verified documentation: pages anchored to the mirror, published as a static site | Accepted (amended by 0037, 0040, 0041) |
| [0037](0037-an-employee-guide-and-an-it-guide-from-one-source.md) | An employee guide and an IT guide, published from one source | Accepted |
| [0038](0038-accelerator-install-and-platform-components.md) | Accelerators install by plan; platform components install automatically on every instance | Accepted (amended 2026-10-24; amended by 0042, 0048, 0061, 0064, 0065, 0066, 0068, 0070, 0072, 0073, 0076, 0082, 0084, 0087, 0092, 0095) |
| [0039](0039-a-change-shows-what-it-does-to-the-documentation.md) | A change shows what it does to the documentation, sentence by sentence | Accepted |
| [0040](0040-every-feature-of-a-process-has-a-decision.md) | Every feature of a process is found and has a decision | Accepted (amended by 0041) |
| [0041](0041-open-questions-are-records-with-an-answer.md) | Open questions are records, each with someone to ask and an answer | Accepted (amended 2026-10-20) |
| [0042](0042-modules-add-to-shipped-layouts-by-business-key.md) | Modules add to shipped layouts through ensure rules, found by table and view | Accepted |
| [0043](0043-upgrade-and-installers-verify-build-provenance.md) | `upgrade` and the installers verify where a release was built | Accepted |
| [0044](0044-the-sdk-runs-in-a-worker-without-credentials.md) | The workspace is untrusted; the SDK runs in a worker that holds no credential | Accepted (amended by 0055) |
| [0045](0045-configuration-is-restored-by-installing-its-fluent-source.md) | Configuration is restored by installing its Fluent source on a development instance | Proposed |
| [0046](0046-related-lists-load-whole-from-sdk-4-14.md) | Related lists load whole from SDK 4.14; modules add to shipped ones entry by entry | Accepted |
| [0047](0047-installs-turn-on-test-execution-on-development.md) | An install turns on ATF test execution on a development instance, in an update set that is never promoted | Accepted |
| [0048](0048-store-application-demo-data-on-request.md) | `--demo` is the one demo switch: demo data, demo modules and store applications' demo data | Accepted (amended by 0049, 0084) |
| [0049](0049-demo-modules-turned-on-with-demo.md) | `--demo` turns on the demo modules it installs, on development only, never promoted | Accepted |
| [0050](0050-push-requires-content-and-durable-capture-evidence.md) | Push requires content and durable capture evidence | Accepted |
| [0052](0052-the-mirror-carries-its-pull-state.md) | The mirror carries its pull state, so any clone continues a pull from git | Accepted |
| [0053](0053-instance-owners-set-load-limits.md) | Instance owners set load limits; one scheduler per instance; the cost report is opt-in | Accepted |
| [0054](0054-each-developer-signs-in-as-themselves.md) | Each developer signs in as themselves, whatever user the committed profile names | Accepted |
| [0055](0055-the-sdk-worker-on-windows-runs-at-low-integrity.md) | The SDK worker on Windows: a sandbox in two steps, low integrity first | Accepted |
| [0056](0056-onboard-an-instance-with-one-command.md) | Onboard an instance with one command, built into the binary | Accepted (amended by 0071) |
| [0057](0057-bundled-user-skills-and-mcp-profiles.md) | Bundled user skills and workspace MCP profiles | Accepted |
| [0058](0058-team-waivers-come-from-the-reviewed-branch.md) | In team mode, the gate accepts only waivers on the reviewed branch | Accepted |
| [0059](0059-installs-state-the-clients-licences.md) | An install states the client's licences and installs only what they cover | Accepted (amended by 0089, 0092) |
| [0060](0060-records-without-application-scope-change-as-data.md) | Records of tables without an application scope change as data | Accepted |
| [0061](0061-a-released-shipped-record-gets-the-platforms-version-back.md) | A released shipped record gets the platform's version back | Accepted |
| [0062](0062-modules-name-the-setup-jobs-to-run-once.md) | A module names the setup jobs an admin runs once after the install | Accepted (amended by 0064) |
| [0063](0063-drift-on-a-record-source-cannot-refresh.md) | Drift on a record that source cannot refresh | Accepted |
| [0064](0064-install-sets-the-servicenow-settings-a-module-names.md) | The install sets the ServiceNow settings a module names, from the client's data or a default | Accepted (amended by 0067, 0085) |
| [0065](0065-a-scheduled-job-delete-carries-active.md) | A scheduled job's delete carries the field the platform's loader reads | Accepted |
| [0066](0066-platform-actions-on-every-instance.md) | Platform actions: the install performs, on every instance, the setup an update set cannot carry | Accepted (amended by 0068) |
| [0067](0067-a-setting-may-hold-a-plain-value.md) | A module's setting may hold a plain value | Accepted (amended by 0085) |
| [0068](0068-a-module-may-require-a-module-of-another-pack.md) | A module may require a module of another pack | Accepted (amended by 0092) |
| [0069](0069-a-run-reuses-a-build-of-identical-project-files.md) | A run reuses a build of identical project files | Proposed |
| [0070](0070-the-install-upgrades-a-store-application-older-than-a-module-needs.md) | The install upgrades a store application older than a module needs | Superseded by 0088 |
| [0071](0071-a-local-console-runs-use-cases-for-people-without-a-terminal.md) | A local console runs use cases for people who don't use a terminal | Accepted (amended by 0072, 0073, 0076, 0077, 0090) |
| [0072](0072-a-pack-names-the-process-of-each-module.md) | A pack names the process of each module; the board reads by process and by licence | Accepted (amended by 0077, 0084) |
| [0073](0073-a-module-says-what-it-provides-in-its-sheet.md) | A module says what it provides in its sheet; the status and the console show it | Accepted (amended by 0074, 0075) |
| [0074](0074-a-sheets-flow-is-given-as-steps-and-lines.md) | A sheet's flow is given as steps and lines; the console draws it | Accepted |
| [0075](0075-a-modules-sheet-has-named-sections.md) | A module's sheet has named sections; the console arranges them as the module's page | Accepted (amended by 0077) |
| [0076](0076-a-persons-settings-are-saved.md) | A person's folders and answers are saved on their computer | Accepted (amended by 0082) |
| [0077](0077-one-install-button-and-one-panel.md) | One Install button for each module, one panel, one confirm; the console has a frame | Accepted |
| [0078](0078-an-install-that-leaves-out-all-that-was-asked-for-is-refused.md) | An install that leaves out everything that was asked for is refused | Proposed |
| [0079](0079-an-install-can-be-left-alone.md) | An install can be left alone | Proposed (amended by 0082) |
| [0080](0080-what-to-install-is-chosen-by-process.md) | What to install is chosen by process | Proposed (amended by 0084, 0092) |
| [0081](0081-an-install-ends-in-a-checklist.md) | An install ends in a checklist | Proposed |
| [0082](0082-a-set-up-is-asked-and-approved-once.md) | A set-up is asked and approved once | Accepted |
| [0083](0083-the-code-stays-small-enough-to-maintain.md) | The code stays small enough to maintain | Accepted (amended by 0086, 0091) |
| [0084](0084-a-choice-is-made-by-process-everywhere.md) | What to install is chosen by process everywhere, and profiles go | Accepted (amended by 0089, 0092) |
| [0085](0085-a-client-sets-a-modules-own-property-at-install.md) | A client sets a module's own property at install | Accepted |
| [0086](0086-structure-is-limited-not-size.md) | Structure is limited, not size | Accepted |
| [0087](0087-the-plan-says-what-is-already-there.md) | The plan says what a client's rows find on the instance | Accepted |
| [0088](0088-store-applications-at-their-latest-version.md) | An install brings every store application to its latest version first | Accepted |
| [0089](0089-a-pack-says-what-a-licence-includes-and-what-is-not-ready.md) | A pack says what a licence includes, and which process is not ready | Accepted |
| [0090](0090-the-console-runs-in-the-background-one-per-person.md) | The console runs in the background, one per person | Accepted |
| [0091](0091-the-console-leads-a-client-workshop.md) | The console leads a client workshop | Accepted (amended by 0092, 0093, 0094) |
| [0092](0092-one-guided-set-up-for-new-and-existing-clients.md) | One guided set-up, for a new client and for one that only adds AI | Accepted |
| [0093](0093-a-client-is-shown-a-process-as-a-story.md) | A client is shown a process as a story | Accepted (amended by 0094) |
| [0094](0094-a-client-who-differs-can-finish-the-workshop.md) | A client who differs can finish the workshop | Accepted |
| [0095](0095-an-install-deletes-what-the-new-version-no-longer-has.md) | An install deletes what the new version no longer has, and says so on its first page | Accepted |
<!-- adr-index:end -->

Requirements referenced as `ASR-nn` are in
[`../architecture/significant-requirements.md`](../architecture/significant-requirements.md).

## Open questions

These need a decision. Each will become an ADR.

1. **Core license.** Apache-2.0 (maximum community appeal) or FSL (stops competitors
   reselling)? Depends on ADR-0008.
2. **Agentic troubleshooting console inside ServiceNow.** Should troubleshooting also be
   offered as a console running in the instance? It has different security properties
   (identity, data residency, platform AI controls). Deferred to a later stage
   (see ADR-0012).

Resolved: *when is a remote MCP worth running?* For production troubleshooting, as the
read gateway (ADR-0012). *Default mirror scope?* Everything, out-of-box included (ADR-0017).
*ServiceNow SDK / Fluent?* Changes are authored in Fluent (ADR-0031).

## Accepted, not built

An accepted decision is not always built yet. These parts wait for a plan step:

- **ADR-0038, section 5:** components-only installs on test and production
  (`install --components-only`, a separate installer credential, the parity check). Not built:
  `install` runs on development instances only.
- **ADR-0042:** the `inactive` ensure rule. `related_list` and `form_field` are built.

## Template

```markdown
# NNNN. Title

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD
- Requirements: ASR-nn, ...

## Context
What forces are at play, and what problem needs a decision.

## Decision
What we will do, stated plainly.

## Consequences
What becomes easier, what becomes harder, and what we must now do.

## Alternatives considered
Each option and why it was not chosen.
```
