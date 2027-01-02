import type { Adoption } from "../../add/domain/materialize";
import type { InstallSteps } from "../ports";

// A layout of ServiceNow's an install changes one part of (ADR-0042 form_field and list_column):
// written whole, as the instance holds it with that change, in the project of the scope that owns
// it, and taken over as restated: what the client changed in it stays (D1).

export type RestateSteps = Pick<InstallSteps, "project" | "writeFile" | "readFile" | "commit">;

interface RestatedLayout {
  readonly table: "sys_ui_section" | "sys_ui_list";
  readonly sysId: string;
  readonly scope: { readonly name: string; readonly sysId: string };
  // Where its source goes in that scope's project.
  readonly path: (project: string) => string;
  readonly text: string;
  readonly note: string;
}

export interface Restated {
  readonly adoptions: Adoption[];
  readonly written: readonly string[];
}

// Writes them, and the pack's record of what its modules changed when that is different, as one
// commit. The record is no Fluent source: it is not among the files written, and gets no keys.
export async function restateLayouts(
  steps: RestateSteps,
  layouts: readonly RestatedLayout[],
  record: { readonly path: string; readonly before: string; readonly after: string },
  message: string,
): Promise<Restated> {
  const written: string[] = [];
  const adoptions: Adoption[] = [];
  for (const { table, sysId, scope, path, text, note } of layouts) {
    const project = await steps.project(scope);
    const file = path(project.path);
    await steps.writeFile(file, text);
    written.push(...project.written, file);
    adoptions.push({
      capability: "ensure",
      table,
      sysId,
      note,
      whenAbsent: "stop",
      restated: true,
    });
  }
  const changed = record.before === record.after ? [] : [record.path];
  if (changed.length > 0) await steps.writeFile(record.path, record.after);
  if (written.length + changed.length > 0) await steps.commit([...written, ...changed], message);
  return { adoptions, written };
}
