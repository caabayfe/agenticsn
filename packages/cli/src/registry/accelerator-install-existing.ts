import { z } from "zod";

// The client's rows that find a record already on the instance (ADR-0087), in the plan's output.

export const ExistingOutput = z
  .array(
    z.object({
      entity: z.string(),
      rows: z.number(),
      kept: z.number().describe("rows that find a record of the client's: used, never changed"),
      loaded: z.number().describe("rows that find a record an earlier load created: updated"),
      several: z.array(z.number()).readonly().describe("rows whose name several records have"),
      unread: z.array(z.number()).readonly().describe("rows whose name could not be looked up"),
    }),
  )
  .readonly()
  .describe("what the client's rows find on the instance, by entity; empty when not read");

export type ExistingView = z.output<typeof ExistingOutput>;

const rowsAt = (rows: readonly number[], why: string) =>
  rows.length === 0 ? [] : [`    row${rows.length > 1 ? "s" : ""} ${rows.join(", ")}: ${why}`];

export function existingLines(existing: ExistingView): string[] {
  const width = Math.max(0, ...existing.map((e) => e.entity.length));
  return existing.flatMap((e) => {
    const counts = [
      [e.kept, "yours, kept as they are"],
      [e.loaded, "loaded before"],
      [e.rows - e.kept - e.loaded - e.unread.length, "new"],
    ] as const;
    const said = counts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
    return [
      `  ${e.entity.padEnd(width)}  ${said.join(", ") || "not looked up"}`,
      ...rowsAt(e.several, "several records have this name, the load uses the first"),
      ...rowsAt(e.unread, "not looked up"),
    ];
  });
}
