import type { SourceProject } from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { TableName } from "../../kernel/table-name";
import { type BuiltUnit, isDeletion } from "../../metadata/domain/unit";
import type { CaptureDecoder, PendingDelivery } from "../ports";
import { holdings, lookupOf } from "./removed-holdings";

// The deletions an unfinished push sent that no definition in the source names (ADR-0095): an
// accelerator's install writes them from what the instance holds, and once the record is gone
// there is nothing left to write them from. One arrived when the record is gone and its update set
// holds the deletion, which is what a push reads back (ADR-0050).

interface Context {
  readonly reader: InstanceReader;
  readonly signal: AbortSignal;
  readonly project: SourceProject;
  readonly decode?: CaptureDecoder | undefined;
}

async function captured(
  { reader, signal, decode }: Context,
  { updateName, captureName, updateSet }: PendingDelivery,
): Promise<boolean> {
  const rows = await reader.query(
    {
      table: TableName.parse("sys_update_xml"),
      query: `name=${captureName ?? updateName}^update_set=${updateSet}`,
      fields: ["payload"],
      limit: 1,
    },
    signal,
  );
  const unit = decode?.(updateName, rows[0]?.["payload"] ?? "")?.unit;
  return unit !== undefined && isDeletion(unit);
}

// The update names of those that arrived.
export async function arrivedDeletions(
  context: Context,
  pending: readonly PendingDelivery[],
  built: readonly BuiltUnit[],
): Promise<readonly string[]> {
  const named = new Set(built.map((unit) => unit.updateName));
  const sent = pending.filter(
    (entry) => entry.operation === "delete" && entry.removes === entry.updateName,
  );
  const unnamed = sent.filter((entry) => !named.has(entry.updateName));
  const lookups = unnamed.flatMap(({ updateName }) => lookupOf(updateName) ?? []);
  const held = await holdings(context.reader, lookups, context.signal);
  const arrived: string[] = [];
  for (const entry of unnamed) {
    const gone = held.get(entry.updateName) === null;
    if (gone && (await captured(context, entry))) arrived.push(entry.updateName);
  }
  return arrived;
}
