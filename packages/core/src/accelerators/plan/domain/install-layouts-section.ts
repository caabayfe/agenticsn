import { isFormFieldFact, isListColumnFact, isListFact } from "../../layouts/domain/ensure";
import type { ListColumnStatus } from "../../layouts/domain/ensure-column";
import type { InstallPlan } from "./install-plan";
import { table } from "./markdown-table";

// What the modules change in ServiceNow's own layouts, as the install plan lists it (ADR-0042).

const replacesWhole = (layout: "section" | "list") =>
  `An update set holding a ${layout} replaces that ${layout} where it is committed: install the accelerator on each instance rather than moving these update sets by hand.`;

// Facts about layouts the modules add to (ADR-0042): found by table and view when each module is
// delivered, after any plugin activation; a list already there is left as it is.
function relatedLists(plan: InstallPlan): string[] {
  const facts = plan.modules.flatMap((m) =>
    m.ensures.filter(isListFact).map((f) => ({ ...f, module: m.id })),
  );
  if (facts.length === 0) return [];
  return [
    "",
    "**Layouts the modules add to**, found by table and view when each module is delivered; a list already there is left as it is, and a layout the client customized stops for review:",
    "",
    ...table(
      ["Module", "Table and view", "Adds", "Why"],
      facts.map((f) => [f.module, `${f.table}, ${f.view}`, `related list ${f.list}`, f.note]),
    ),
  ];
}

// Fields the modules put on forms they do not own (ADR-0042 form_field).
function formFields(plan: InstallPlan): string[] {
  const facts = plan.modules.flatMap((m) =>
    m.ensures.filter(isFormFieldFact).map((f) => ({ ...f, module: m.id })),
  );
  if (facts.length === 0) return [];
  return [
    "",
    `**Fields the modules add to forms**, found by table, view and section when each module is delivered. Each section is restated whole as the instance holds it then, the client's own fields kept, with the module's field added; a field already on the form is left where it is, and a section the instance lacks is skipped. ${replacesWhole("section")}`,
    "",
    ...table(
      ["Module", "Table and view", "Section", "Adds", "Why"],
      facts.map((f) => [
        f.module,
        `${f.table}, ${f.view}`,
        f.section === "" ? "(first)" : f.section,
        f.after === "" ? f.field : `${f.field} after ${f.after}`,
        f.note,
      ]),
    ),
  ];
}

const COLUMN_STATES: Readonly<Record<ListColumnStatus | "put-back", string>> = {
  missing: "changed by this install",
  ours: "there already",
  present: "there already",
  "no-place": "left as it is: the list shows neither",
  absent: "skipped: no such list",
  "put-back": "put back by this install",
};

// Columns the modules swap in lists they do not own (ADR-0042 list_column), and how each stands.
function listColumns(plan: InstallPlan): string[] {
  const facts = plan.modules.flatMap((m) => m.ensures.filter(isListColumnFact));
  const columns = plan.changes?.onForms.columns ?? facts.map((fact) => ({ fact, status: null }));
  if (columns.length === 0) return [];
  return [
    "",
    `**Columns the modules change in lists**, found by table and view when each module is delivered. Only that column changes, where it stands: every other one stays, the client's own included. ${replacesWhole("list")}`,
    "",
    ...table(
      ["Module", "Table and view", "Shows", "In the place of", "On this instance", "Why"],
      columns.map(({ fact: f, status }) => [
        f.capability,
        `${f.table}, ${f.view}`,
        ...(status === "put-back" ? [f.inPlaceOf, f.column] : [f.column, f.inPlaceOf]),
        status === null ? "not known" : COLUMN_STATES[status],
        f.note,
      ]),
    ),
  ];
}

export const layoutsSection = (plan: InstallPlan): string[] => [
  ...relatedLists(plan),
  ...formFields(plan),
  ...listColumns(plan),
];
