// One of the last pushes to an instance: one per line of work the working branch joined, none an
// ancestor of another. Paths are the source files of the workspace.
export interface PushSide {
  // Files the working branch holds otherwise than this push's commit.
  readonly differs: ReadonlySet<string>;
  // For each push of the list, in its order: the files this side changed since the commit both
  // came from. Its own entry is not read.
  readonly changedSince: readonly ReadonlySet<string>[];
}

// The source no push delivered. With one line of pushes, what changed since the last. When two
// installs from separate branches are joined, each last push lacks what the other delivered, so a
// file is delivered when the working branch holds it as one of them did and every other side that
// holds it otherwise never changed it (pdi15, 2026-12-27). A side that did change it delivered
// another version, so the instance may hold that one: the file stays pending.
export function pendingAfterPushes(sides: readonly PushSide[]): readonly string[] {
  const paths = new Set(sides.flatMap((side) => [...side.differs]));
  const delivered = (path: string) => {
    const holding = sides.flatMap((side, at) => (side.differs.has(path) ? [] : [at]));
    return sides.every(
      (side) =>
        !side.differs.has(path) || holding.some((at) => side.changedSince[at]?.has(path) === false),
    );
  };
  return [...paths].filter((path) => !delivered(path)).sort();
}
