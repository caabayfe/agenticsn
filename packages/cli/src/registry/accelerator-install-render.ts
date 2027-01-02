// The text an admin reads from accelerator install: the plan in sections (what it installs,
// activates and lacks, then the next command), or the run as one line per step.

import { type ExistingView, existingLines } from "./accelerator-install-existing";
import { delivered, leftOut, leftOutLines } from "./accelerator-install-left-out";
import { stopLines, timeLine, type UnattendedView } from "./accelerator-install-unattended-text";
import { updateLine } from "./apps-update";

interface MissingFieldView {
  readonly field: string;
  // The plugin that ships it, when the pack names one.
  readonly from: string | null;
  // A field the install cannot go on without.
  readonly blocking: boolean;
  readonly modules: readonly { readonly module: string; readonly effect: string | null }[];
}

interface SetupJobView {
  readonly job: string;
  readonly note: string;
  readonly modules: readonly string[];
}

interface SettingView {
  readonly property: string;
  readonly module: string;
  readonly names: string;
  readonly from: string;
  readonly onInstance: string;
}

interface PageLineView {
  readonly title: string;
  readonly text: string;
  readonly items?: readonly string[] | undefined;
  readonly steps?: readonly { readonly text: string; readonly module: string }[] | undefined;
}

interface InstallView extends UnattendedView {
  readonly page: { readonly title: string; readonly lines: readonly PageLineView[] };
  readonly pack: string;
  readonly version: string;
  readonly instance: string;
  readonly planId: string;
  readonly planPath: string;
  readonly reportPath: string | null;
  readonly problems: readonly string[];
  // What the plan does past --allow, and the modules it set aside (ADR-0082).
  readonly outside: readonly string[];
  readonly setAside: readonly { readonly id: string; readonly reason: string }[];
  readonly modules: readonly string[];
  readonly activates: readonly { readonly id: string; readonly modules: readonly string[] }[];
  readonly installs: readonly {
    readonly id: string;
    readonly version: string;
    readonly demoData: boolean;
    readonly modules: readonly string[];
  }[];
  readonly updates: readonly Parameters<typeof updateLine>[0][];
  readonly demoOnly: readonly string[];
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
  readonly missingFields: readonly MissingFieldView[];
  // Warnings other than missing fields.
  readonly notes: readonly string[];
  // The setup jobs to run once after the install, in order (ADR-0062).
  readonly setup: readonly SetupJobView[];
  // The ServiceNow settings the install sets after the data (ADR-0064).
  readonly settings: readonly SettingView[];
  readonly existing: ExistingView;
  readonly steps: readonly {
    readonly step: string;
    readonly outcome: "done" | "skipped" | "stopped";
    readonly detail: string;
    readonly seconds: number;
  }[];
  readonly stopped: { readonly step: string } | null;
}

const WIDTH = 88;

// Words joined by `separator`, wrapped to lines of at most `width` (a longer word keeps its line).
function fit(words: readonly string[], width: number, separator = " "): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line === "" ? word : `${line}${separator}${word}`;
    if (line !== "" && next.length > width) {
      lines.push(`${line}${separator.trimEnd()}`);
      line = word;
    } else line = next;
  }
  if (line !== "") lines.push(line);
  return lines;
}

// Words joined by `separator`, wrapped to lines indented by `indent`.
const wrapped = (words: readonly string[], indent: string, separator = " ") =>
  fit(words, WIDTH - indent.length, separator).map((line) => `${indent}${line}`);

const text = (sentence: string, indent: string) => wrapped(sentence.split(" "), indent);

function section(title: string, body: readonly string[]): string[] {
  return body.length === 0 ? [] : ["", title, ...body];
}

function fieldLines(fields: readonly MissingFieldView[]): string[] {
  const width = Math.max(0, ...fields.flatMap((f) => f.modules.map((m) => m.module.length)));
  return fields.flatMap((f) => [
    `  ${f.field}${f.from === null ? "" : `   (ships with ${f.from})`}`,
    ...f.modules.flatMap((m) =>
      m.effect === null
        ? [`    ${m.module}`]
        : text(`${m.module.padEnd(width)}  ${m.effect}`, "    ").map((line, i) =>
            i === 0 ? line : `${" ".repeat(width + 2)}${line}`,
          ),
    ),
  ]);
}

const FIELD_FIX = "  fix: repair or activate the plugin that ships each field, then pull";

// One bullet per sentence, its wrapped lines indented under the text.
const bullets = (sentences: readonly string[]) =>
  sentences.flatMap((s) => text(s, "  - ").map((l, i) => (i === 0 ? l : `    ${l.slice(4)}`)));

// The setup jobs in the order to run them, each with what it sets up beneath it.
const setupLines = (jobs: readonly SetupJobView[]) =>
  jobs.flatMap((j, i) => [
    `  ${i + 1}. ${j.job}   for ${j.modules.join(", ")}`,
    ...text(j.note, "       "),
  ]);

// What the plan installs, activates and leaves out, and what it leaves to the admin.
function contentSections(view: InstallView): string[] {
  return [
    ...section(`Modules (${view.modules.length})`, wrapped(view.modules, "  ", ", ")),
    ...section(
      `Activates (${view.activates.length})`,
      view.activates.map((c) => `  ${c.id}   for ${c.modules.join(", ")}`),
    ),
    ...section(
      `Installs (${view.installs.length})`,
      view.installs.map(
        (c) =>
          `  ${c.id} ${c.version}${c.demoData ? " with its demo data" : ""}   for ${c.modules.join(", ")}`,
      ),
    ),
    ...section(
      `Store applications updated first (${view.updates.length}): --keep-apps leaves them`,
      view.updates.map((u) => `  ${updateLine(u)}`),
    ),
    ...section(
      `Demo modules left out (${view.demoOnly.length}): install them with --demo`,
      view.demoOnly.length === 0 ? [] : wrapped(view.demoOnly, "  ", ", "),
    ),
    ...section(
      `Left out (${view.skipped.length})`,
      bullets(view.skipped.map((m) => `${m.id}: ${m.reason}`)),
    ),
    ...section("Already on the instance", existingLines(view.existing)),
    ...section("Settings", [
      ...view.settings.flatMap((s) => [
        `  ${s.property}   for ${s.module}`,
        ...text(`${s.names}, from ${s.from}; ${s.onInstance}`, "    "),
      ]),
      "  ATF test execution: turned on where it is off, in an update set set to ignore (ADR-0047)",
    ]),
  ];
}

// The plan's first page (ADR-0095): its five lines, each record or step under its own.
const pageLines = ({ pack, page }: InstallView): string[] =>
  page.lines.flatMap(({ title, text: said, items = [], steps = [] }) => [
    ...text(`${title} ${said}`, "  "),
    ...[
      ...items,
      ...steps.map((s) => `${s.text} (snagentic accelerator describe ${pack} ${s.module})`),
    ].flatMap((item) => text(item, "      ").map((l, i) => (i === 0 ? `    - ${l.trim()}` : l))),
  ]);

export function renderPlan(view: InstallView): string {
  const blocking = view.missingFields.filter((f) => f.blocking);
  const lacking = view.missingFields.filter((f) => !f.blocking);
  const fieldProblems = new Set(blocking.map((f) => f.field));
  const others = view.problems.filter((p) => ![...fieldProblems].some((f) => p.includes(` ${f} `)));
  const ready = view.problems.length === 0;
  return [
    `Install plan ${view.planId}: ${view.page.title}`,
    `  review: ${view.planPath}`,
    timeLine(view),
    "",
    ...pageLines(view),
    ...contentSections(view),
    ...section(`Blocked (${view.problems.length})`, [
      ...bullets(others),
      ...fieldLines(blocking),
      ...(blocking.length > 0 ? [FIELD_FIX] : []),
    ]),
    ...section(
      `Missing fields (${lacking.length}): the install goes on without them`,
      lacking.length === 0 ? [] : [...fieldLines(lacking), FIELD_FIX],
    ),
    ...section(`Warnings (${view.notes.length})`, bullets(view.notes)),
    ...section(
      `Not covered by --allow (${view.outside.length}): nothing was changed`,
      bullets(view.outside),
    ),
    "",
    "Next",
    ...(ready
      ? [
          "  have the plan reviewed, then run the same command with:",
          `    --confirm ${view.planId}`,
        ]
      : ["  fix the blocking problems, then plan again"]),
  ].join("\n");
}

const MARK = { done: "✓", skipped: "–", stopped: "✗" } as const;

// A step's name takes at most this many columns: a longer one wraps, its time on the first line.
const STEP_WIDTH = 48;

function stepLines(step: InstallView["steps"][number], width: number): string[] {
  const [first = "", ...rest] = fit(step.step.split(" "), width);
  const time = `${String(Math.round(step.seconds)).padStart(5)} s`;
  return [
    `  ${MARK[step.outcome]} ${first.padEnd(width)}  ${time}`,
    ...rest.map((line) => `    ${line}`),
    // The settings step names one setting per line (ADR-0064).
    ...(step.step === SETTINGS_STEP ? step.detail.split("; ") : [step.detail]).flatMap((d) =>
      text(d, "      "),
    ),
  ];
}

const SETTINGS_STEP = "set the ServiceNow settings";

// What a finished run leaves to the admin: the setup jobs of the modules it installed.
function setupNext(view: InstallView): string[] {
  const out = new Set(leftOut(view));
  const jobs = view.setup
    .map((j) => ({ ...j, modules: j.modules.filter((m) => !out.has(m)) }))
    .filter((j) => j.modules.length > 0);
  return section(
    "Next: run once, in this order (Execute Now on each, under System Definition > Scheduled Jobs)",
    setupLines(jobs),
  );
}

const asideLines = ({ setAside }: InstallView) =>
  section(
    `Set aside (${setAside.length}): decide which version stays, then install them`,
    bullets(setAside.map((m) => `${m.id}: ${m.reason}`)),
  );

// How far a stopped run got, and the modules it has still to install.
function pending(view: InstallView): string[] {
  const installed = new Set(view.steps.flatMap(delivered));
  const out = new Set(leftOut(view));
  const modules = view.modules.filter((m) => !out.has(m));
  const left = modules.filter((m) => !installed.has(m));
  const count = `${modules.length - left.length} of ${modules.length} module(s) installed`;
  if (left.length === 0) return [`${count}; the steps after them are left`];
  return [`${count}; still to install (${left.length}):`, ...wrapped(left, "  ", ", ")];
}

export function renderRun(view: InstallView): string {
  const longest = Math.max(0, ...view.steps.map((s) => s.step.length));
  const width = Math.min(STEP_WIDTH, longest);
  const total = Math.round(view.steps.reduce((n, s) => n + s.seconds, 0) / 60);
  return [
    `Install ${view.planId}: ${view.pack} ${view.version} on ${view.instance}`,
    "",
    ...view.steps.flatMap((s) => stepLines(s, width)),
    "",
    ...(view.stopped === null
      ? [
          `Installed in ${total} min. Report: ${view.reportPath ?? ""}`,
          ...leftOutLines(view),
          ...asideLines(view),
          ...setupNext(view),
        ]
      : [
          `Stopped at ${view.stopped.step}, ${total} min so far.`,
          ...pending(view),
          ...leftOutLines(view),
          ...asideLines(view),
          ...stopLines(view),
          "Run the same command to resume.",
          `Report: ${view.reportPath ?? ""}`,
        ]),
  ].join("\n");
}
