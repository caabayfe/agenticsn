import { observePending, releaseUntouched } from "./pending-journal";
import type { ProjectLoad } from "./plan-units";
import { outcomes } from "./push-outcomes";
import { readBack } from "./push-read-back";
import type { ProjectRun } from "./push-types";

// fluent/load can write some files and refuse the next (pdi15, 2026-11-27: the schedule written,
// its span refused). A refusal is the instance's answer, so each unit is read back as after a
// load that returned: what was written is observed and stays pending, what was not is released
// (ADR-0050, A3). The receipts staged by earlier pushes are named in `earlier`.
export async function afterRefusedLoad(
  run: ProjectRun,
  load: ProjectLoad,
  updateSet: string,
  earlier: ReadonlySet<string>,
) {
  const back = await readBack(run.session, load, load.units);
  const pushed = await outcomes(run, load, updateSet, back);
  await observePending(run, pushed, back.copies);
  await releaseUntouched(run, pushed, earlier);
}
