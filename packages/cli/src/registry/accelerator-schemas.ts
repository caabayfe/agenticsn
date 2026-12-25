import { resolve } from "node:path";
import {
  type DataSource,
  DataSourceRequiredError,
  type InstallRequest,
  type Selection,
} from "@snagentic/core";
import { z } from "zod";

// What every accelerator command selects: the modules of some processes (ADR-0084), modules by
// name, or both. Profiles go once the packs have dropped them.
export const SelectionInput = {
  profile: z.string().optional().describe("install this profile's modules"),
  processes: z
    .array(z.string())
    .optional()
    .describe("the modules of these processes (accelerator status names them)"),
  modules: z.array(z.string()).optional().describe("install these modules (with what they need)"),
};

export const selectionOf = (input: {
  readonly profile?: string | undefined;
  readonly processes?: readonly string[] | undefined;
  readonly modules?: readonly string[] | undefined;
}): Selection => ({
  ...(input.profile === undefined ? {} : { profile: input.profile }),
  ...(input.processes === undefined ? {} : { processes: input.processes }),
  ...(input.modules === undefined ? {} : { modules: input.modules }),
});

// Where data templates come from: a customer directory outside git, or the pack's demo set.
export const DataSourceInput = {
  data: z.string().optional().describe("the directory with the templates, outside the workspace"),
  demo: z.boolean().default(false).describe("use the pack's fictional demo data"),
  domain: z
    .string()
    .optional()
    .describe("the domain the data goes into, on an instance that separates data by domain"),
};

export function dataSourceOf(
  input: { readonly data?: string | undefined; readonly demo: boolean },
  cwd: string,
): DataSource {
  if (input.demo === (input.data !== undefined)) throw new DataSourceRequiredError();
  return input.data === undefined
    ? { kind: "demo" }
    : { kind: "directory", directory: resolve(cwd, input.data) };
}

// An install may name no source: the plan then refuses only a selection that has data.
export function installSourceOf(
  input: { readonly data?: string | undefined; readonly demo: boolean },
  cwd: string,
): DataSource {
  return !input.demo && input.data === undefined ? { kind: "none" } : dataSourceOf(input, cwd);
}

// What an install was asked, as the input that asks it again (the reverse of installSourceOf).
export const installInputOf = (request: InstallRequest) => ({
  ...(request.profile === undefined ? {} : { profile: request.profile }),
  ...(request.processes === undefined ? {} : { processes: [...request.processes] }),
  ...(request.modules === undefined ? {} : { modules: [...request.modules] }),
  demo: request.source.kind === "demo",
  ...(request.source.kind === "directory" ? { data: request.source.directory } : {}),
  ...(request.domain === undefined ? {} : { domain: request.domain }),
  ...(request.licences === undefined ? {} : { licences: [...request.licences] }),
});

// The plugins and store applications a module needs, as the instance has them.
export const Components = z
  .array(
    z.object({
      kind: z.enum(["plugin", "app"]),
      id: z.string(),
      state: z.enum(["active", "inactive", "available", "missing", "too-old", "upgradable"]),
      version: z.string().nullable(),
      minVersion: z.string().nullable(),
      entitlement: z.enum(["free", "licensed"]),
    }),
  )
  .readonly();

// The modules a process that follows leaves out until what they need is there (ADR-0084).
export const Waiting = z
  .array(z.object({ id: z.string(), reason: z.string() }))
  .readonly()
  .describe("modules left out until what they need is picked or installed, each with why");

export const waitingLines = (waiting: z.output<typeof Waiting>) =>
  waiting.map(({ id, reason }) => `left out: ${id} ${reason}`);

export const PackSummary = z.object({
  id: z.string(),
  version: z.string(),
  modules: z.array(z.object({ id: z.string(), label: z.string() })).readonly(),
  profiles: z.record(z.string(), z.array(z.string()).readonly()),
});
