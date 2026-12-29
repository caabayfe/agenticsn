# 0091. The console leads a client workshop

- Status: Accepted (2026-12-29, asked for by the product owner)
- Date: 2026-12-29
- Requirements: G1, ASR-08, ASR-11
- Amends: 0010 (scope), 0083 (`accelerators` has an eighth part, `workshop`, after the others)
- Relates to: 0038 (packs, a client's own data), 0071 (the console), 0076 (the clients' data folder)

## Context

A project starts with a client who has to be shown each process and asked what must be different.
The people who lead those sessions often do not know the accelerator. They had a guide in one
document, a sheet in Excel for the answers, and a program in the pack that read the sheet and wrote
the CSV files an install takes. The same rules, such as which values a setting accepts, would have
lived in the sheet and in the pack, and an error showed only after the session.

## Decision

1. **A pack declares its workshop** in `workshop.yaml`, beside `accelerator.yaml`: the sessions,
   what to show in each, the questions with our own answer, the lists only the client can give, and
   where each answer goes. What it names must be in the pack: a module, a setting its module
   declares, a data file and its columns. Otherwise it is refused, with every problem named.
   snagentic holds no question of its own.
2. **Three commands**, and the console's **Workshop** page drawn from them: `workshop show`,
   `workshop save` and `workshop finish`. The page offers it only for a pack that has a workshop.
   They never call an instance, and they are not MCP tools.
3. **Each answer is kept as it is given**, also when it is incomplete or wrong; it then shows as
   open, with the reason. A question is settled when the client accepted our answer, gave theirs, or
   said there is none. A session the client does without can be left out.
4. **The answers are on the person's computer, outside git**: in a folder for each client, in the
   clients' data folder of the settings, else in `~/snagentic-clients`. A folder inside a git
   repository is refused, because they hold names and email addresses.
5. **`workshop finish` writes only when nothing is open**, always in a new folder: the client's own
   data as an install takes it (ADR-0038), `decisions.md` for the client to sign, and `hand-work.md`
   with what no install does. Our answers stand for the questions nobody answered only when the
   person says so, and the page the client signs names them.
6. **What is for the consultant alone is folded** and says so, because the page is often on a shared
   screen.

## Consequences

- One place holds the questions, checks the answers and writes the files. The pack's Excel sheet and
  its reader are not needed. A client's list still comes from a spreadsheet: its rows are pasted, in
  any order of columns when the headings come with them.
- The pack's version of the workshop can change between two sessions. Answers are kept by the
  question's id; an answer the new version no longer accepts is open again, and is not lost.
- Two people cannot answer for the same client at once: the file is on one computer. The sessions
  have one person writing.
- A workspace with the pack is needed to open the page. The one of the demo instance serves.

## Alternatives

- **The Excel sheet, read by the pack.** Works with no snagentic, but checks nothing during the
  session, and is a second place for every rule.
- **A web form somewhere else.** Clients' data would leave the computer, and need accounts.
- **The questions in snagentic.** They change with the pack, and other packs have others.
