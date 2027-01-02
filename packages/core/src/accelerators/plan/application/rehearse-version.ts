import type { AuthoringWorkspace, FluentToolchain } from "../../../authoring/index";
import type { InstanceReader } from "../../../connection/index";
import { type CaptureDecoder, type UnitProblem, versionChanges } from "../../../delivery/index";
import type { PackWorkspace, SourceCopy, SourceVersion } from "../../add/ports";
import type { VersionFacts, VersionRehearsal } from "../ports";

interface Authoring {
  readonly workspace: AuthoringWorkspace;
  readonly toolchain: FluentToolchain;
}

// A problem as the install plan says it: a record whose definition is gone goes by its name.
function planProblem({ kind, project, updateName, reason }: UnitProblem) {
  if (kind === "build")
    return { kind, reason: `${project} does not build with this version: ${reason}` };
  const what = kind === "removed" ? `${updateName}: ${reason}` : reason;
  return { kind: "record" as const, reason: what };
}

// Builds a version in a copy of the workspace's source and compares it with what the workspace
// put on the instance (ADR-0095). The copies are removed whatever happens.
export function versionRehearsal(deps: {
  readonly root: string;
  readonly instance: string;
  readonly copies: Pick<PackWorkspace, "copyWith">;
  readonly authoring: (root: string) => Authoring;
  readonly reader: InstanceReader;
  readonly decodeCapture: CaptureDecoder;
  readonly started?: () => void;
}): VersionRehearsal {
  return {
    async compare(version, installed, signal): Promise<VersionFacts> {
      deps.started?.();
      const copies: SourceCopy[] = [];
      const copyOf = async (versions: readonly SourceVersion[]) => {
        const copy = await deps.copies.copyWith(versions);
        copies.push(copy);
        return copy;
      };
      try {
        const after = await copyOf([version]);
        let wider: Promise<Authoring> | undefined;
        const withInstalled = () => {
          wider ??= copyOf([version, ...installed]).then((copy) => deps.authoring(copy.root));
          return wider;
        };
        const { problems, ...changes } = await versionChanges(
          {
            reader: deps.reader,
            decodeCapture: deps.decodeCapture,
            signal,
            after: deps.authoring(after.root),
            ...(installed.length === 0 ? {} : { installed: withInstalled }),
          },
          { instance: deps.instance, projects: after.projects },
        );
        return {
          ...changes,
          problems: problems.map(planProblem),
        };
      } finally {
        await Promise.all(copies.map((copy) => copy.close()));
      }
    },
  };
}
