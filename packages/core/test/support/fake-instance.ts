import {
  AccessDeniedError,
  type BatchItem,
  type ConnectionStats,
  InstanceError,
  type InstanceReader,
  type InstanceWriter,
  type PluginActivator,
  type Row,
  type ServerCostReader,
  type StoreAppBatches,
  type StoreAppInstaller,
  type TableFingerprint,
  type TableName,
  type TableQuery,
  type TableStatistics,
} from "@snagentic/core";

const STATS: ConnectionStats = {
  requests: 0,
  retries: 0,
  semaphoreWaitMs: 0,
  transactionIds: [],
  concurrencyLimit: 2,
  peakConcurrency: 2,
  requestMs: 0,
  timeouts: 0,
};

type Term = (row: Row) => boolean;

// The fake signs every request in as sys_user u1.
const SESSION_USER_ID = "u1";

// field>=value, field>value, field=value, fieldINa,b, fieldNOT INa,b, fieldSTARTSWITHv,
// fieldISEMPTY
function term(text: string): Term {
  const match = /^([a-z0-9_.]+?)(>=|>|=|NOT IN|IN|STARTSWITH|ISNOTEMPTY|ISEMPTY)(.*)$/.exec(text);
  if (match === null) {
    throw new Error(`the fake instance does not understand "${text}"`);
  }
  const [, field = "", operator, raw = ""] = match;
  const value = raw === "javascript:gs.getUserID()" ? SESSION_USER_ID : raw;
  const read = (row: Row) => row[field] ?? "";
  switch (operator) {
    case ">=":
      return (row) => read(row) >= value;
    case ">":
      return (row) => read(row) > value;
    case "=":
      return (row) => read(row) === value;
    case "ISNOTEMPTY":
      return (row) => read(row) !== "";
    case "ISEMPTY":
      return (row) => read(row) === "";
    case "STARTSWITH":
      return (row) => read(row).toLowerCase().startsWith(value.toLowerCase());
    case "NOT IN": {
      const values = new Set(value.split(","));
      return (row) => !values.has(read(row));
    }
    default: {
      const values = new Set(value.split(","));
      return (row) => values.has(read(row));
    }
  }
}

// Evaluates the encoded queries snagentic sends: ^-joined terms, ^NQ groups, ORDERBY terms.
export function evaluate(rows: readonly Row[], query: string, limit: number): Row[] {
  const order: string[] = [];
  const groups = query.split("^NQ").map((group) =>
    group.split("^").flatMap((text): Term[] => {
      if (text.startsWith("ORDERBY")) {
        order.push(text.slice("ORDERBY".length));
        return [];
      }
      return text === "" ? [] : [term(text)];
    }),
  );
  const compare = (a: Row, b: Row) => {
    for (const field of order) {
      const [x, y] = [a[field] ?? "", b[field] ?? ""];
      if (x !== y) {
        return x < y ? -1 : 1;
      }
    }
    return 0;
  };
  return rows
    .filter((row) => groups.some((terms) => terms.every((matches) => matches(row))))
    .sort(compare)
    .slice(0, limit);
}

// Applies writes to the tables. Like the platform, a change to a record (not to an update set
// or a preference) is captured in the user's current update set; `capture.on` turns it off.
// `name` decides the update set entry a write lands in, as the platform does (a form section's
// fields are recorded as the section); by default the row's sys_update_name or <table>_<sys_id>.
export function memoryWriter(
  tables: Record<string, Row[]>,
  writes: string[],
  capture: { on: boolean; name?: (table: string, row: Row) => string } = { on: true },
) {
  let created = 0;
  // As the platform does: a scoped record goes to the user's update set for its scope.
  const current = (scope: string) => {
    const name =
      scope === "" || scope === "global" ? "sys_update_set" : `updateSetForScope${scope}`;
    const preferences = tables["sys_user_preference"] ?? [];
    return preferences.find((row) => row["name"] === name)?.["value"] ?? "";
  };
  const captureFor = (table: string, sysId: string, scope: string) => {
    if (capture.on && !["sys_user_preference", "sys_update_set"].includes(table)) {
      const written = (tables[table] ?? []).find((r) => r["sys_id"] === sysId) ?? {};
      const name =
        capture.name?.(table, written) ?? written["sys_update_name"] ?? `${table}_${sysId}`;
      const row = { sys_id: `x${sysId}`, name, update_set: current(scope) };
      tables["sys_update_xml"] = [...(tables["sys_update_xml"] ?? []), row];
    }
  };
  // As the platform does: an insert ignores the sys_scope it is given and lands in the user's
  // current application; an application is its own scope.
  const currentApplication = () =>
    (tables["sys_user_preference"] ?? []).find((row) => row["name"] === "apps.current_app")?.[
      "value"
    ] || "global";
  const PLUMBING = ["sys_user_preference", "sys_update_set"];
  const writer: InstanceWriter = {
    insert: async (table, values) => {
      created += 1;
      const sysId = values["sys_id"] ?? `new${created}`;
      const scope = table === "sys_app" ? sysId : currentApplication();
      // An update set, too, is created in the current application, whatever it is sent.
      const row: Row =
        table === "sys_update_set"
          ? { sys_id: sysId, ...values, application: currentApplication() }
          : PLUMBING.includes(table)
            ? { sys_id: sysId, ...values }
            : { sys_id: sysId, ...values, sys_scope: scope };
      tables[table] = [...(tables[table] ?? []), row];
      writes.push(`insert ${table} ${Object.keys(values).sort().join(",")}`);
      captureFor(table, sysId, row["sys_scope"] ?? "");
      return row;
    },
    update: async (table, sysId, values) => {
      const row = (tables[table] ?? []).find((r) => r["sys_id"] === sysId);
      if (row === undefined) {
        throw new Error(`no ${table} ${sysId}`);
      }
      tables[table] = (tables[table] ?? []).map((r) => (r === row ? { ...r, ...values } : r));
      writes.push(
        `update ${table} ${Object.entries(values)
          .map(([k, v]) => `${k}=${v}`)
          .join(",")}`,
      );
      captureFor(table, sysId, row["sys_scope"] ?? "");
      return { ...row, ...values };
    },
  };
  return writer;
}

// An in-memory instance. Rows of metadata classes are stored under their class and also
// answer queries on sys_metadata, as the real instance does.
// `slow` tables time out on aggregate requests, as a busy instance does (HTTP 500, maximum
// execution time exceeded).
// Every instance's dictionary has password fields; a pull refuses one that shows none
// (spec 012, B-06). Fixtures that don't set one get the basic auth profile's.
const PLATFORM_PASSWORD_FIELD: Row = {
  sys_id: "ffffffffffffffffffffffffffffff01",
  name: "sys_auth_profile_basic",
  element: "password",
  internal_type: "password2",
};

function withPasswordField(rows: readonly Row[]): Row[] {
  const has = rows.some((row) => ["password", "password2"].includes(row["internal_type"] ?? ""));
  return has ? [...rows] : [...rows, PLATFORM_PASSWORD_FIELD];
}

const NEVER = new AbortController().signal;

export function fakeInstance(
  tables: Record<string, Row[]>,
  denied: readonly string[] = [],
  slow: readonly string[] = [],
) {
  const queries: TableQuery[] = [];
  const fingerprints: string[] = [];
  // The instance's clock, as its responses' Date header gives it; none unless a test sets it.
  const clock: { time: number | null } = { time: null };
  // Plugin activations started, by plugin id. Activations succeed at once unless told otherwise.
  const activations: string[] = [];
  // Store application installs started, as "<scope> <version>". They succeed at once.
  const installs: string[] = [];
  const batch: BatchItem[] = [];
  // Aggregate requests other than fingerprints, as their queries.
  const counted: string[] = [];
  const rowsOf = (table: string): Row[] =>
    table === "sys_metadata"
      ? Object.values(tables).flatMap((rows) => rows.filter((row) => row["sys_class_name"]))
      : table === "sys_dictionary"
        ? withPasswordField(tables[table] ?? [])
        : (tables[table] ?? []);
  // Writes made, as "insert <table> <fields>" or "update <table> <field=value,...>".
  const writes: string[] = [];
  const writer = memoryWriter(tables, writes);
  const reader: InstanceReader &
    TableStatistics &
    ServerCostReader & {
      plugins: PluginActivator;
      apps: StoreAppInstaller;
      appBatches: StoreAppBatches;
      writer: InstanceWriter;
    } = {
    writer,
    query: async (query) => {
      queries.push(query);
      if (denied.includes(query.table)) {
        throw new AccessDeniedError(`table ${query.table}`, "Insufficient rights");
      }
      // ACLs hide rows from listings, not from aggregates; domain separation hides rows of other
      // domains unless the query asks for every domain (sysparm_query_no_domain).
      // A `__broken` row fails every page it falls in, as a row whose read ACL throws does
      // (pdi3 and pdi4, scope sn_kmf: HTTP 500 ClassCastException), whether or not it is hidden.
      // A `__hidden_in_class` row is listed by sys_metadata and hidden by its own table's ACL.
      const visible = rowsOf(query.table).filter(
        (row) =>
          (row["__hidden"] !== "true" || row["__broken"] === "true") &&
          (row["__hidden_in_class"] !== "true" || String(query.table) === "sys_metadata") &&
          (row["__other_domain"] !== "true" || query.allDomains === true),
      );
      const page = evaluate(visible, query.query, query.limit);
      if (page.some((row) => row["__broken"] === "true")) {
        throw new InstanceError(`table ${query.table}: HTTP 500: ClassCastException`);
      }
      return page.filter((row) => row["__hidden"] !== "true");
    },
    fingerprint: async (table: TableName): Promise<TableFingerprint> => {
      fingerprints.push(table);
      if (denied.includes(table)) {
        throw new AccessDeniedError(`statistics of ${table}`, "Insufficient rights");
      }
      const rows = rowsOf(table);
      const latest = rows
        .map((row) => row["sys_updated_on"] ?? "")
        .sort()
        .at(-1);
      return { count: rows.length, maxUpdatedOn: latest || null };
    },
    count: async (table: TableName, query: string) => {
      counted.push(query);
      return evaluate(rowsOf(table), query, Number.MAX_SAFE_INTEGER).length;
    },
    countBy: async (table: TableName, field: string, _signal?: AbortSignal, query = "") => {
      if (slow.includes(String(table))) {
        throw new InstanceError(`counts of ${table} by ${field}: maximum execution time exceeded`);
      }
      counted.push(`${table} by ${field}${query === "" ? "" : ` where ${query}`}`);
      const counts = new Map<string, number>();
      for (const row of evaluate(rowsOf(table), query, Number.MAX_SAFE_INTEGER)) {
        const value = row[field] ?? "";
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      return counts;
    },
    serverCost: async () => ({
      transactions: queries.length,
      responseMs: 100 * queries.length,
      maxResponseMs: 100,
      sqlMs: 40 * queries.length,
      sqlQueries: 5 * queries.length,
      cpuMs: 10 * queries.length,
      businessRuleMs: 0,
      aclMs: queries.length,
      semaphoreWaitMs: 0,
    }),
    stats: () => STATS,
    instanceTime: () => clock.time,
    apps: {
      install: async (scope: string, version: string, demoData: boolean) => {
        installs.push(`${scope} ${version}${demoData ? " with demo data" : ""}`);
        return {
          progressId: `progress-${scope}`,
          status: "running" as const,
          percent: 0,
          message: "",
          error: "",
        };
      },
      progress: async (progressId: string) => ({
        progressId,
        status: "successful" as const,
        percent: 100,
        message: "",
        error: "",
      }),
    },
    // Batches of updates, as "<sys_id> <version>". Each application asked for is installed.
    appBatches: {
      start: async (_name, packages) => {
        installs.push(...packages.map((p) => `${p.sysId} ${p.version}`));
        batch.push(...packages.map((p) => ({ id: p.sysId, state: "Installed", message: "" })));
        return { progress: await reader.apps.progress("batch", NEVER), resultsId: "results" };
      },
      progress: (progressId, signal) => reader.apps.progress(progressId, signal),
      results: async () => batch,
    },
    plugins: {
      activate: async (pluginId: string) => {
        activations.push(pluginId);
        return {
          progressId: `progress-${pluginId}`,
          status: "running" as const,
          percent: 0,
          message: "",
          error: "",
        };
      },
      progress: async (progressId: string) => ({
        progressId,
        status: "successful" as const,
        percent: 100,
        message: "",
        error: "",
      }),
    },
  };
  return {
    reader,
    queries,
    fingerprints,
    counted,
    tables,
    activations,
    installs,
    writes,
    writer,
    clock,
  };
}
