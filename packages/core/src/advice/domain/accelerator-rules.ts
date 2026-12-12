import type { Rule } from "./rule-types";

// The gate's check on accelerator packs (ADR-0026, item 2: enforcement, not guidance).
export const ACCELERATOR_RULES: readonly Rule[] = [
  {
    id: "SN-MNT-012",
    category: "manageability",
    severity: "block",
    title: "Activate a capability's plugins before pushing it",
    why: "Source an accelerator pack added belongs to a capability whose plugins are not active in the mirror's inventory: on the instance it would reference tables or behavior that do not exist yet.",
    remediation:
      "Run snagentic accelerator check with the pack and instance, activate the plugins it names, pull, then plan again.",
    scripts: [],
  },
  // A module's run-job actions declare each job's kind (ADR-0066, jobs by risk): the gate checks
  // the job's script against it. Scripts that are not such a job are left alone.
  {
    id: "SN-MNT-020",
    category: "manageability",
    severity: "block",
    title: "A settings job writes configuration only",
    why: "A settings job runs on production with no extra approval because it only configures what an update set captures. A write to business records there has no update set to back it out.",
    remediation:
      "Write only configuration tables, through GlideRecord on a literal table name or ServiceNow's settings APIs; otherwise declare the job kind: data, with affects.",
    scripts: ["server"],
    classes: ["sysauto_script"],
  },
  {
    id: "SN-MNT-021",
    category: "manageability",
    severity: "block",
    title: "A data job uses the table and query it declares",
    why: "The install plan counts a data job's records with its declared table and query; a script that uses others changes records the plan never showed.",
    remediation:
      "Open new GlideRecord('<table>') and use the declared encoded query in the script, or correct affects in module.yaml.",
    scripts: ["server"],
    classes: ["sysauto_script"],
  },
];
