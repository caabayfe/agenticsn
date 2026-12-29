// Architecture boundaries (ADR-0001, ADR-0009, spec 001 section 8).
// Paths are unanchored so the same rules apply to the fixtures in tests/fixtures/arch,
// which prove that every rule fires.

// The parts of accelerators, each using only itself and the parts before it (ADR-0083).
const ACCELERATOR_PARTS = ["pack", "data", "layouts", "add", "plan", "run", "guide", "workshop"];

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "kernel-and-domain-are-pure",
      comment:
        "kernel, metadata and domain code may only import kernel, metadata or domain code: " +
        "no Node or Bun built-ins, no npm packages, no adapters. The single exception is " +
        "@noble/hashes: pure, audited, dependency-free SHA-256 for the hash contract " +
        "(node:crypto would break purity).",
      severity: "error",
      from: {
        path: "(^|/)packages/core/src/(kernel|metadata|[^/]+/domain|accelerators/[^/]+/domain)/",
      },
      to: {
        pathNot: [
          "(^|/)packages/core/src/(kernel|metadata|[^/]+/domain|accelerators/[^/]+/domain)/",
          "/@noble/hashes/",
        ],
      },
    },
    {
      name: "core-does-not-depend-on-cli",
      comment:
        "packages/core is the engine; interfaces and the rule packs it runs through ports " +
        "depend on it, never the reverse.",
      severity: "error",
      from: { path: "(^|/)packages/core/" },
      to: { path: "(^|/)packages/(cli|rules-basic|agent-packs)/" },
    },
    {
      name: "packs-are-pure",
      comment:
        "Rule packs and agent packs are pure data and functions: they may import only " +
        "themselves and the ESLint rule API, so a pack can never read files or call an instance.",
      severity: "error",
      from: { path: "(^|/)packages/(rules-basic|agent-packs)/src/" },
      to: { pathNot: ["(^|/)packages/$2/src/", "/eslint/", "/@types/estree/"] },
    },
    {
      name: "interfaces-do-not-import-adapters",
      comment:
        "registry, cli, mcp and console receive adapters through ports; only the composition " +
        "root (main.ts, and serve-console.ts for the console) wires adapters.",
      severity: "error",
      from: { path: "(^|/)packages/cli/src/(registry|cli|mcp|console)/" },
      to: { path: "(^|/)packages/[^/]+/src/adapters/" },
    },
    {
      name: "console-page-holds-no-product-code",
      comment:
        "The console's page (ADR-0071, decision 3) imports the types of the registry's schemas " +
        "and nothing else of the product, so no logic can reach the browser: outside its own " +
        "package it may only import types.",
      severity: "error",
      from: { path: "(^|/)packages/console/(src|page)/" },
      to: { pathNot: "(^|/)packages/console/(src|page)/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "no-deep-imports-across-packages",
      comment: "Import another package only through its src/index.ts.",
      severity: "error",
      from: { path: "(^|/)packages/([^/]+)/" },
      to: {
        path: "(^|/)packages/[^/]+/src/(?!index\\.ts$)",
        pathNot: "(^|/)packages/$2/",
      },
    },
    {
      name: "contexts-meet-through-their-index",
      comment:
        "A core context uses another context only through that context's index.ts (AGENTS.md: " +
        "contexts talk through application services, never each other's internals). kernel " +
        "and metadata are shared by every context and exempt. It has no exceptions (ADR-0083).",
      severity: "error",
      from: { path: "(^|/)packages/core/src/([^/]+)/" },
      to: {
        path: "(^|/)packages/core/src/[^/]+/(?!index\\.ts$)",
        pathNot: ["(^|/)packages/core/src/$2/", "(^|/)packages/core/src/(kernel|metadata)/"],
      },
    },
    ...ACCELERATOR_PARTS.slice(0, -1).map((part, position) => ({
      name: `accelerators-${part}-uses-no-later-part`,
      comment: `The parts of accelerators go one way: ${ACCELERATOR_PARTS.join(", ")} (ADR-0083).`,
      severity: "error",
      from: { path: `(^|/)packages/core/src/accelerators/${part}/` },
      to: {
        path: `(^|/)packages/core/src/accelerators/(${ACCELERATOR_PARTS.slice(position + 1).join("|")})/`,
      },
    })),
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-unresolvable",
      comment: "Every import must resolve (Bun built-ins excepted; they belong in adapters).",
      severity: "error",
      from: {},
      to: { couldNotResolve: true, pathNot: "^bun:" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default"],
      extensions: [".ts", ".js", ".d.ts"],
    },
  },
};
