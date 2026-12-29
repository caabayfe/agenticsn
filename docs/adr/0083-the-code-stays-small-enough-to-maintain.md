# 0083. The code stays small enough to maintain

- Status: Accepted (2026-12-24, by the product owner), principle 2 and the budgets replaced by 0086; amended by 0091 (an eighth part)
- Date: 2026-12-24
- Requirements: ASR-10, ASR-11
- Relates to: 0001 (layers), 0009 (contexts), 0010 (scope)
- Evidence: product code went from about 45,000 lines on 1 November 2026 to 74,000 on 24 December,
  with every existing check passing. Files and functions had limits; the whole had none.

## Decision

Six principles, listed in `AGENTS.md`:

1. Remove before adding.
2. Each area has a size budget.
3. One area, one job, used only through its public entry.
4. Decide on codes and types, never on the words of a message.
5. One place for each fact and helper, and nothing exported that is not used.
6. No feature without a person who needs it.

A check holds what a check can:

| Principle | Held by |
|---|---|
| 2 | `bun run size`: every folder of product code has a budget in `scripts/area-budgets.json`. A new folder without one fails |
| 3 | `bun run arch`. The 85 exceptions recorded on this day were removed, and with them the means to record one |
| 5 | A test that no exported name is used only by its own file |
| 1, 4, 6 | Review: no check can tell |

The budgets started at each area's size on this day, with 100 to 200 lines to spare. The product
owner found that too tight the same day: the size has to be manageable, not counted line by line.
Each is now a quarter above the area's size, rounded up to 500 lines.

## Consequences

- A budget is there to catch an area that keeps growing, not to weigh each change. An area that
  reaches it makes someone choose: remove something, split it, or ask for a larger budget.
- A budget counts comments and blank lines. They are cheap; do not remove one to fit.
- The unused-export test compares names, so two different things with one name hide each other. It
  misses some, and never accuses one that is used. Names only an area's `index.ts` passes on are
  not reported yet.
- What the domains of two areas share (a built unit, a severity, an instance's kind) lives in
  `kernel` or `metadata`, because pure code cannot import another area's `index.ts`.
- `accelerators` was the largest area. It is now seven parts, in one direction: `pack`, `data`,
  `layouts`, `add`, `plan`, `run`, `guide`. Each uses only itself and the parts before it
  (`bun run arch`) and has a budget of its own.
- Documentation sites, animations included, stay part of the product (product owner, 2026-12-24).
