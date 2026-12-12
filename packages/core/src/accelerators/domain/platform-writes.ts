// The only writes a platform action may make on a test or production instance (ADR-0066,
// decisions 1, 6 and 7): its own update set, set to ignore, as the installer's current one; the
// installer's two preferences that make it current and put them back; the four fields run-job
// sets on a shipped job to run it once and puts back; and the two Now Assist routes decision 4
// names. Anything else is refused before it is sent: no metadata, records, data or update set
// work beyond these. Pure.

export const PLATFORM_ACTIONS_SET_NAME = "snagentic: platform actions (never promote)";

const PREFERENCES = new Set(["apps.current_app", "sys_update_set"]);
const JOB_FIELDS = new Set(["active", "run_type", "run_start", "run_as"]);
const API_ROUTES: readonly { readonly method: string; readonly path: RegExp }[] = [
  { method: "POST", path: /^\/api\/sn_nowassist_admin\/now_assist_admin_console_api\/util$/ },
  {
    method: "PUT",
    path: /^\/api\/sn_nowassist_va\/now_assist_in_virtual_agent\/toggle-assistant\/[0-9a-f]{32}$/,
  },
];

type Values = Readonly<Record<string, string>>;

const only = (values: Values, allowed: ReadonlySet<string>) =>
  Object.keys(values).every((key) => allowed.has(key));

function insertRefusal(table: string, values: Values): string | null {
  if (table === "sys_update_set") {
    return values["name"] === PLATFORM_ACTIONS_SET_NAME && values["state"] === "in progress"
      ? null
      : "an update set other than the platform actions' own";
  }
  if (table === "sys_user_preference") {
    return PREFERENCES.has(values["name"] ?? "") && only(values, new Set(["user", "name", "value"]))
      ? null
      : "a user preference other than the current application and update set";
  }
  return `an insert into ${table}`;
}

function updateRefusal(table: string, values: Values): string | null {
  if (table === "sys_update_set") {
    return only(values, new Set(["state"])) && values["state"] === "ignore"
      ? null
      : "an update set change other than setting the platform actions' own to ignore";
  }
  if (table === "sys_user_preference") {
    return only(values, new Set(["value"])) ? null : "a preference change other than its value";
  }
  if (table === "sysauto_script") {
    return only(values, JOB_FIELDS) ? null : "a job change beyond running it once";
  }
  return `an update of ${table}`;
}

// Why the write is refused on test or production, or null when it is one of the bounded ones.
export function platformWriteRefusal(
  operation: "insert" | "update",
  table: string,
  values: Values,
): string | null {
  return operation === "insert" ? insertRefusal(table, values) : updateRefusal(table, values);
}

// Why the API call is refused on test or production, or null for a route decision 4 names. A
// scripted REST API can write even on GET (ADR-0012), so a GET is refused too.
export function platformApiRefusal(method: string, path: string): string | null {
  return API_ROUTES.some((r) => r.method === method && r.path.test(path))
    ? null
    : `${method} ${path}`;
}
