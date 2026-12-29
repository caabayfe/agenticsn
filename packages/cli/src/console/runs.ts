import { OperationCancelledError } from "@snagentic/core";
import { describeError, executeUseCase, type ProgressEvent } from "../registry/execute";
import { qualifiedName, type UseCase, type UseCaseContext } from "../registry/use-case";
import { type Notice, noticeOf, type RunTurn } from "./notices";

// The use cases the console is running or has just run, in memory (ADR-0071, decisions 2 and 4).
// A run goes through executeUseCase like any other call. Nothing is kept once the console
// stops: a run it was following resumes as that use case resumes.

export type RunEvent =
  | ({ readonly type: "progress" } & ProgressEvent)
  // The run waits for a secret from the person; the answer never becomes an event.
  | { readonly type: "secret"; readonly prompt: string }
  | {
      readonly type: "result";
      readonly output: Record<string, unknown>;
      readonly text: string;
      readonly exitCode: number;
    }
  | {
      readonly type: "error";
      readonly code: string;
      readonly message: string;
      readonly hint: string;
      readonly exitCode: number;
    };

const isLast = (event: RunEvent) => event.type === "result" || event.type === "error";

// What a run was asked, for a page that finds it again after a reload (ADR-0079).
export interface AskedOfRun {
  readonly useCase: string;
  readonly input: unknown;
}

// A run that has not ended, for whoever asks what the console is doing (ADR-0090).
export interface WorkingRun {
  readonly id: string;
  // What it does, in the command's own words.
  readonly summary: string;
  // The workspace it works in; null outside any.
  readonly workspace: string | null;
  // Whether it can change anything.
  readonly changes: boolean;
}

interface Run {
  readonly asked: AskedOfRun;
  readonly about: WorkingRun;
  readonly events: RunEvent[];
  readonly listeners: Set<() => void>;
  readonly cancel: AbortController;
  // The secret the run waits for, when it waits for one.
  waiting: ((secret: string) => void) | null;
  // Tells the person how the run stands, wherever they look (ADR-0090).
  readonly tell: (turn: RunTurn) => void;
  // Resolved with the run's last event.
  readonly ended: Promise<void>;
  finished: boolean;
}

export interface Runs {
  // Starts the use case and returns its run; null when there is no such use case. `inContext`
  // is the context of the workspace the run works in, when it is not the console's own, and
  // `workspace` its folder.
  start(
    name: string,
    input: unknown,
    inContext?: UseCaseContext,
    workspace?: string | null,
  ): string | null;
  // The run's events from `from`, in order, ending with its result or error; null for a run
  // it does not hold.
  follow(id: string, from?: number): AsyncGenerator<RunEvent> | null;
  // What the run was asked; null for a run it does not hold.
  asked(id: string): AskedOfRun | null;
  // Gives the run the secret it waits for; false when it waits for none.
  answer(id: string, secret: string): boolean;
  cancel(id: string): boolean;
  // What has not ended yet, the oldest first.
  working(): readonly WorkingRun[];
  // Cancels every run and waits until each has ended: the console is stopping.
  stop(): Promise<void>;
}

interface RunsOptions {
  readonly newId: () => string;
  // Finished runs kept for a page that reconnects; the oldest are forgotten first.
  readonly keep?: number;
  // Shows the person a notice; without it none is shown.
  readonly notify?: (notice: Notice) => void;
}

const instanceOf = (input: unknown): string | null => {
  const named: unknown = Object(input).instance;
  return typeof named === "string" ? named : null;
};

function emit(run: Run, event: RunEvent): void {
  run.events.push(event);
  run.finished ||= isLast(event);
  for (const listener of run.listeners) listener();
}

// Asks the page for a secret, for this run only. A cancelled run stops waiting, and one already
// cancelled is not asked: nobody would answer, and the console could not stop.
const secretsFor = (run: Run) => ({
  read: (prompt: string) =>
    new Promise<string>((resolve, reject) => {
      const { signal } = run.cancel;
      if (signal.aborted) {
        reject(new OperationCancelledError());
        return;
      }
      run.waiting = resolve;
      signal.addEventListener("abort", () => reject(new OperationCancelledError()), { once: true });
      emit(run, { type: "secret", prompt });
      run.tell("asks");
    }),
});

// The one execution path every interface shares; its outcome is the run's last event.
async function execute(
  useCase: UseCase,
  input: unknown,
  context: UseCaseContext,
  run: Run,
): Promise<void> {
  const control = {
    signal: run.cancel.signal,
    progress: (event: ProgressEvent) => emit(run, { type: "progress", ...event }),
  };
  try {
    const own = { ...context, secrets: secretsFor(run) };
    const { output, exitCode } = await executeUseCase(useCase, input, own, control);
    emit(run, { type: "result", output, text: useCase.render(output, "text"), exitCode });
    run.tell(exitCode === 0 ? "done" : "stopped");
  } catch (error) {
    emit(run, { type: "error", ...describeError(error) });
    // The person stopped it themselves.
    if (!run.cancel.signal.aborted) run.tell("stopped");
  } finally {
    run.waiting = null;
  }
}

async function* eventsOf(run: Run, from: number): AsyncGenerator<RunEvent> {
  for (let next = from; ; next += 1) {
    while (next >= run.events.length) {
      // A page that reconnects after the last event has nothing left to read.
      if (run.finished) return;
      const { promise, resolve } = Promise.withResolvers<void>();
      run.listeners.add(resolve);
      await promise;
      run.listeners.delete(resolve);
    }
    const event = run.events[next];
    if (event === undefined) return;
    yield event;
    if (isLast(event)) return;
  }
}

function forget(runs: Map<string, Run>, keep: number): void {
  const finished = [...runs].filter(([, run]) => run.finished).map(([id]) => id);
  for (const id of finished.slice(0, Math.max(0, finished.length - keep))) runs.delete(id);
}

export function createRuns(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  options: RunsOptions,
): Runs {
  const runs = new Map<string, Run>();
  const byName = new Map(useCases.map((useCase) => [qualifiedName(useCase), useCase]));
  const teller = (summary: string, input: unknown) => {
    const began = context.clock().getTime();
    return (turn: RunTurn): void => {
      const tookMs = context.clock().getTime() - began;
      const notice = noticeOf(turn, { summary, instance: instanceOf(input), tookMs });
      if (notice !== null) options.notify?.(notice);
    };
  };
  return {
    start(name, input, inContext = context, workspace = null) {
      const useCase = byName.get(name);
      if (useCase === undefined) return null;
      const id = options.newId();
      const ended = Promise.withResolvers<void>();
      const summary = useCase.help?.summary ?? name;
      const run: Run = {
        asked: { useCase: name, input },
        about: { id, summary, workspace, changes: !useCase.flags.readOnly },
        tell: teller(summary, input),
        events: [],
        listeners: new Set(),
        cancel: new AbortController(),
        waiting: null,
        ended: ended.promise,
        finished: false,
      };
      runs.set(id, run);
      void execute(useCase, input, inContext, run).then(() => {
        ended.resolve();
        forget(runs, options.keep ?? 20);
      });
      return id;
    },
    follow(id, from = 0) {
      const run = runs.get(id);
      return run === undefined ? null : eventsOf(run, from);
    },
    asked: (id) => runs.get(id)?.asked ?? null,
    answer(id, secret) {
      const run = runs.get(id);
      const waiting = run?.waiting ?? null;
      if (run === undefined || waiting === null) return false;
      run.waiting = null;
      waiting(secret);
      return true;
    },
    cancel(id) {
      const run = runs.get(id);
      run?.cancel.abort();
      return run !== undefined;
    },
    working: () => [...runs.values()].filter((run) => !run.finished).map((run) => run.about),
    async stop() {
      const running = [...runs.values()];
      for (const run of running) run.cancel.abort();
      await Promise.all(running.map((run) => run.ended));
    },
  };
}
