# 0092. One guided set-up, for a new client and for one that only adds AI

- Status: Accepted (2026-12-29, by the product owner, on a working mock-up)
- Date: 2026-12-29
- Requirements: G1, ASR-08, ASR-10, ASR-11, ASR-16
- Amends: 0038 (what a client's own data may change), 0059 (where a licence is named), 0068 (a
  module of another pack), 0080 and 0084 (how modules are grouped), 0091 (where a workshop leads)
- Relates to: 0064 (settings), 0071 (the console decides nothing), 0082 (asked and approved once),
  0087 (the plan says what is there), 0089 (what is not ready)

## Context

The console was walked on 2026-12-29 as a consultant who does not know the accelerators.

- The workshop, the install and the data are three places. The workshop knows the client, the
  licences, the processes and the data; the install asks for all of it again.
- Two packs offer 24 groups: processes, *basic* and *advanced*, a base, a ServiceNow app, Teams,
  dashboards, AI, demo and tests, side by side.
- Nothing says whether a prediction or an AI feature is worth installing. The licence is one
  condition. A prediction also needs about 10,000 solved incidents, and nobody counts them.
- `change-ai-quality` needs ITSM Prime and cannot say so: a licence is named on a component, and
  the module has none. With ITSM Advanced it installs and does nothing.
- **Existing clients often want AI and nothing else.** The packs allow it: on 2026-12-26 four AI
  modules went onto an instance with none of our processes, after two small modules of the ITSM
  pack. It took two installs and commands that only we know.
- A client's own data is loaded onto instances that are in use. People, teams, places and services
  that are there are left alone. Categories, routing rules, knowledge bases and articles are not:
  a row with the same key changes the client's record. A row that adds a member to a client's team
  stops the whole load.

## Decision

1. **The first question is what the client wants**: *Set up processes*, or *Add AI to what they
   have*. Both lead through the same steps, and the second leaves out the workshop and the data.

2. **Five choices over all the packs of a workspace**: Incident, Major incident and on-call,
   Problem, Change, and Help for employees. A pack's `processes` name them, and a process has
   **extras**. A module names its process, and its extra when it is not part of the process itself.

   ```yaml
   processes:
     incident: { label: "Incident", when: "Report, route, solve, survey" }
   extras:
     incident-triage:
       process: incident
       label: "AI sorts and investigates new incidents"
       kind: acts          # works | predicts | assists | acts
       note: "Runs by itself: 25 assists or more each time"
   ```

   - The same process id in two packs is one choice. Their labels must be equal, or it is a
     manifest problem.
   - The base, the tests and what a licence brings (the ITSM Advanced app) are not a choice. Demo
     is a kind of data. What is not ready stays one line (0089).

3. **An extra says what it needs, and the console says whether it is there.**
   - A module may name its `licence` itself, not only through a component.
   - `needs` names a history that can be counted: a table, a fixed filter on indexed fields and a
     minimum. It is read once, as one bounded count, through the request scheduler (ASR-16).
   - What nobody can count, such as a telephone provider, is a line of text.
   - The answer is one of three, always with its reason: *ready*; *it can be installed, and will not
     do much yet*; *not possible*, naming the licence. The second is never ticked for the person.

4. **Add AI to what they have** offers the extras of kind `predicts`, `assists` and `acts`.
   - It installs no process, no team and no data. It takes the small helper modules it requires.
   - An extra that needs one of our processes says so before it is ticked, with the number of
     modules it would bring. It is never brought in silently.
   - What the client already switched on, or off, stays. The check names it.

5. **One install covers the packs it needs.** 0068 left this out until a second case came; this is
   it. The modules a pack requires from another are installed first, then the rest.
   - Each pack keeps its own plan, update sets and journal. The person sees them as one list and
     approves once, within the limits of 0082.
   - The second plan can only be made once the first is in. It is checked against the same limits,
     and anything outside them stops and asks.

6. **A client's own data only adds.** For every list that holds records:
   - A row whose record is there changes nothing, whoever created it. It counts as *already there*,
     and other rows can still name it.
   - Nothing is deleted or switched off.
   - A row that would change what the client has, such as a member or a role for one of their teams,
     is **left to a person**: listed, not loaded, and it does not stop the load.
   - Loading again adds the rows that are new. A correction is made in ServiceNow.
   - A row may name what ServiceNow already has, such as a manager or a team, without a row of its
     own. Today it needs one.
   - Before the approval, the page says for each list how many rows would be added, are there
     already, or are left to a person. A user with the same email and another ID may be a double:
     the person says *same person*, and every row that names one then means the other.
   - Somebody ServiceNow already has may join a team the load creates, once the page has named them
     and that team and the person has said yes (product owner, 2026-12-30). It gives them the team's
     access, so it is asked whether or not they ever signed in. The yes is for that person in that
     team on that instance; the loader is told of it row by row, and without it leaves the row to a
     person. A team the client already had takes no member from a load, whatever the answer.
   - A list can be loaded while others are still empty. A row ServiceNow refuses does not stop the
     others; the report names it with the reason.
   - The report lists each record that was added, with its id. snagentic deletes none of them.
   - Demo data is not a client's: a load still updates the records the pack created.

   The rule is enforced in the pack's loaders on the instance, not in the page (0011).

   **Two lists are not records but settings of ours:** Holidays, which replace the pack's own, and
   Targets, which change the pack's own service levels. The page shows them apart, says so, and
   changes them only on what the pack created. The three lists no install loads (on-call rotas,
   freeze periods, routine changes) are collected, checked and handed to an administrator.

7. **The workshop leads into the install.** The client, licences, processes and lists carry over.
   Nobody types a folder. Rows pasted from a client's sheet are matched by its own headings, and
   the person corrects the match before the rows are taken. The data can be loaded again later without an install.

8. **A client's data comes and goes as one Excel workbook** (asked for by the product owner,
   2026-12-29).
   - **Download:** an `.xlsx` with one sheet for each list, its columns, its drop-downs, and the rows
     given so far, or empty. It is made from the pack's `workshop.yaml` at that moment and never
     stored, so it cannot be out of date. It says the pack's version it was made from.
   - **One file for everything, or a smaller one:** what every process shares (people, teams,
     services, holidays), one process with only its own lists, or one list. The file for a process
     goes to its owner. The teams and services its drop-downs offer are on a sheet of names, which
     an import does not read. A list two processes use, such as Categories, is in both files, and
     is the same list on the page. A process that only picks a team, such as Problem, gets the list
     of teams.
   - **Import:** the page shows, for each sheet, the list it goes to, how its columns match, and how
     many rows are new, changed or the same. The person corrects it, then takes the rows.
   - A workbook of an older version, and a client's own file, work the same way: sheets and columns
     are matched by name. What the file lacks is said, and keeps what the page has.
   - The rules stay in one place. The workbook helps with drop-downs; the page checks every row.
     That is what 0091 refused in the earlier sheet, which held rules of its own.
   - Only `.xlsx`. Values are read, formulas by their last result, and nothing in the file is run.
     The file's size, its unpacked size and its rows are limited, because it comes from outside.
   - It holds names and email addresses, so it is kept like the answers: outside git (0091).
   - Reading and writing `.xlsx` is an adapter's work, on a small unzip library and the XML reader
     we already have. The two known Excel libraries are not taken: the npm release of `xlsx` has
     open security advisories, and `exceljs` brings nine more packages.
   - The terminal has the same two: `workshop export` and `workshop import`.

9. **One module can be installed alone**, from one search over all the packs. It shows what it
   brings along and the answer of decision 3, and goes through the same check and approval.

## Consequences

- The packs change with it: `processes` and `extras` in both; the loaders of the lists that can
  change a record today; `incident-predictive`, which needs only `shared-scripts` and brings
  `foundation`. An existing client with years of incidents is who gains most from predictions.
- An older snagentic cannot read `extras`: the packs raise their `requires`.
- A wrong row that was loaded is corrected in ServiceNow, not by loading again. That is the price
  of a load that is safe to try on an instance in use.
- The preview adds reads: one per batch of keys for each list, never a listing of a whole table.
- `accelerator` commands take the same choice, so the terminal and the page install the same.

## Order of work

1. The data only adds, with a test that loads each list over records that are there.
2. That load on an existing instance, then the same load again: the second adds nothing.
3. A licence on a module, `needs`, and the three answers.
4. The five choices in both packs, and an install that covers both.
5. The steps on the page, the Excel workbook, and *Add AI to what they have*.
6. One module alone.
7. A colleague who does not know the accelerators does it, while we only watch.

## Not verified

- No install with a client's own data has been recorded.
- The AI agents that work by themselves were tried only on an instance with our processes. On the
  one without them, the licence was missing.
- The packs are tested on the Brazil release only. An existing client may run an older one.

## Alternatives considered

- **A separate step for AI.** Easier to sell alone, but it asks again what belongs where. Decision 4
  gives the same result from the one list.
- **A third pack that names the choices.** One more thing to release, only to group two others.
- **Load again corrects what an earlier load created.** It is what happens today for some lists. A
  person cannot tell from a list which rows are still the pack's.
- **Add members to a client's team too.** It is an addition, but it gives people that team's rights.
