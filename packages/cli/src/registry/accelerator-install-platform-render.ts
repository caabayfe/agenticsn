// The text an admin reads from accelerator install-platform: the plan and the command that runs
// it, or the run as one line per step and the drift the check after found.

interface PlatformView {
  readonly pack: string;
  readonly version: string;
  readonly instance: string;
  readonly kind: string;
  readonly mode: "components-only" | "platform";
  readonly from: { readonly instance: string; readonly planId: string };
  readonly planId: string;
  readonly planPath: string;
  readonly reportPath: string | null;
  readonly components: readonly {
    readonly id: string;
    readonly action: string;
    readonly version: string | null;
  }[];
  readonly actions: readonly { readonly step: string; readonly disposition: string }[];
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  readonly steps: readonly {
    readonly step: string;
    readonly outcome: string;
    readonly detail: string;
  }[];
  readonly stopped: { readonly step: string } | null;
  readonly drift: readonly string[];
}

const bullets = (title: string, items: readonly string[]) =>
  items.length === 0 ? [] : ["", `${title}:`, ...items.map((i) => `  - ${i}`)];

function renderPlan(view: PlatformView): string {
  const changes = view.components.filter((c) => c.action === "activate" || c.action === "install");
  const performed = view.actions.filter((a) => a.disposition === "perform");
  return [
    `plan ${view.planId}: ${view.pack} ${view.version} on ${view.instance} (${view.kind}), at parity with ${view.from.instance} (plan ${view.from.planId})`,
    `  components: ${changes.length} to change, ${view.components.length - changes.length} already as development has them`,
    view.mode === "platform"
      ? `  platform actions: ${performed.length} to perform, ${view.actions.length - performed.length} not here`
      : "  platform actions: none (--components-only)",
    `  plan: ${view.planPath}`,
    ...bullets("problems (nothing runs until they are resolved)", view.problems),
    ...bullets("warnings", view.warnings),
    "",
    view.problems.length > 0
      ? "next: resolve the problems, then plan again"
      : `next: review the plan, then run the same command with --confirm ${view.planId} --installer <account>`,
  ].join("\n");
}

function renderRun(view: PlatformView): string {
  return [
    `${view.pack} ${view.version} on ${view.instance} (${view.kind}):`,
    ...view.steps.map((s) => `  ${s.outcome.padEnd(7)} ${s.step}: ${s.detail}`),
    ...bullets("drift from development (reported, not fixed)", view.drift),
    "",
    view.stopped !== null
      ? `stopped at ${view.stopped.step}: run the same command again to resume`
      : view.drift.length > 0
        ? `finished with ${view.drift.length} difference(s) from ${view.from.instance}; report: ${view.reportPath ?? ""}`
        : `at parity with ${view.from.instance}; report: ${view.reportPath ?? ""}`,
  ].join("\n");
}

export const renderPlatform = (view: PlatformView): string =>
  view.reportPath === null ? renderPlan(view) : renderRun(view);
