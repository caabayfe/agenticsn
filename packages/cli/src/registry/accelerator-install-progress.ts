import type { HowFar, InstallPlace, InstallProgress } from "@snagentic/core";
import type { ProgressEvent } from "./use-case";

// Where a module step stands, as [4/13], or [1-3/13] for the modules already installed.
const at = (place: InstallPlace | null) =>
  place === null
    ? ""
    : `[${place.first === place.last ? place.first : `${place.first}-${place.last}`}/${place.total}] `;

// An install's steps as progress lines: the run, then each step starting and how it ended.
export const installProgress = (event: InstallProgress, far?: HowFar): ProgressEvent => ({
  ...lineOf(event),
  ...(far === undefined || far.total === 0 ? {} : { overall: far }),
});

function lineOf(event: InstallProgress): ProgressEvent {
  switch (event.kind) {
    case "begin": {
      const left = event.modules - event.finished;
      return {
        message:
          event.finished === 0
            ? `installing ${event.title}: ${event.modules} module(s), plan ${event.planId}`
            : `resuming plan ${event.planId}, ${event.title}: ${event.finished} of ${event.modules} module(s) done before, ${left} to go`,
      };
    }
    case "start":
      return { message: `${at(event.place)}${event.step}`, depth: 1 };
    case "rest":
      return {
        message: `letting the instance rest for ${Math.round(event.seconds / 60)} min`,
        depth: 1,
      };
    case "waiting":
      return {
        message:
          event.minutes === 0
            ? "the instance stopped answering: waiting for it"
            : `still waiting for the instance, ${event.minutes} min so far`,
        depth: 1,
      };
    case "end":
      return {
        message: `${at(event.place)}${event.step} (${Math.round(event.seconds)} s): ${event.detail}`,
        depth: 1,
        outcome: event.outcome,
      };
  }
}
