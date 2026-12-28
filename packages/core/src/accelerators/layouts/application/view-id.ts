import type { InstanceReader } from "../../../connection/index";
import { TableName } from "../../../kernel/table-name";

// The default view's value on a layout; any other view is named by its sys_id.
const DEFAULT_VIEW = "Default view";

// A view as layouts reference it; null when the instance has no view of that name.
export async function viewId(
  reader: InstanceReader,
  view: string,
  signal: AbortSignal,
): Promise<string | null> {
  if (view === DEFAULT_VIEW) return DEFAULT_VIEW;
  const rows = await reader.query(
    { table: TableName.parse("sys_ui_view"), query: `name=${view}`, fields: ["sys_id"], limit: 1 },
    signal,
  );
  return rows[0]?.["sys_id"] ?? null;
}
