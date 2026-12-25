# 0085. Structure is limited, not size

- Status: Accepted (2026-12-25, by the product owner)
- Date: 2026-12-25
- Requirements: ASR-10, ASR-11
- Amends: 0083 (principle 2 and the area budgets)
- Relates to: 0001 (layers), 0016 (instance load), 0071 (the console's page)
- Evidence: on 2026-12-25 the console's page stood 89 characters under the limit a test set, and an
  approved feature had been reworked and its texts shortened to fit it. The product's 828 files held
  seven passages written twice, and a program was started and waited for in six places.

## Decision

The product owner: a limit must not block a capability; code that is well structured may be as
large as it needs; what has to hold is that it is clean, maintainable, secure and performant, with
libraries where code is reused.

1. No limit on how much code the product, an area or the console's page has. The area budgets and
   the page's limit are removed.
2. What limits one file (300 lines), one function (50 lines) and its complexity (15) stays. They
   decide how code is divided, never how much of it there is.
3. Principle 2 becomes **write it once**. Code used in two places moves to the lowest place both
   may use: `kernel` for any area, an area's `index.ts` for the others, `adapters/` for programs and
   files, `registry/` for what use cases share.

| What has to hold | Held by |
|---|---|
| Written once | A test that no passage of 60 words, about ten lines, is written twice |
| Clean, maintainable | `bun run arch`, `bun run size`, `bun run lint`, the unused-export test, 90 % coverage of each file |
| Secure | The safety invariants in `AGENTS.md`, each with its tests |
| Performant | The request limits of ADR-0016 and their tests |

## Consequences

- The first libraries: `runProcess` (start a program and wait for it, never with an instance
  credential), `replaceFile` (write a file whole or not at all) and `readRows` (every row of a short
  listing).
- The test compares words, names included. It misses a copy whose names were changed, and does not
  accuse two things that only look alike. Review looks for the first.
- Nothing warns when an area grows. Principles 1 and 6 of ADR-0083 (remove before adding, no feature
  without a person who needs it) still hold, by review.
- No check measures how fast the console's page draws.

## Alternatives considered

- **Raise the limits.** The next feature meets them again, and each time someone cuts text or asks.
- **Report sizes without failing.** A number nobody has to act on is not read.
- **A library that finds copies.** The TypeScript compiler, already a dependency, reads the words.
