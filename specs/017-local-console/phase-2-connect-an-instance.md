# 017. The local console, phase 2, first part (connect an instance): plan

- Status: built (2026-12-20), not released. Asked for by the product owner on 2026-12-20: "use
  the snagentic ui to allow onboarding a new instance", started "outside of a space". Builds
  the "add an instance" row of ADR-0071's phase 2; the rest of phase 2 is open (section 6).
- Decision: ADR-0071 (decisions 2, 4 and 5; phase 2), ADR-0056 (`onboard`)
- Phase 1: `plan.md`

## 1. Goal

A person who uses no terminal starts the console from any folder and connects a new instance
from the page: the address, a short name, their user, the password. The page then works in the
workspace that was made.

It adds no logic to the page and no use case to the registry: the page runs `onboard` "as it
is" (ADR-0071, phase 2) and shows what it says.

## 2. Why it did not work

- `snagentic ui` refused to start outside a workspace (`workspace-not-found`): phase 1 serves
  the workspace it is started in.
- The page had no screen for `onboard`; a workspace with no instance told the person to use a
  terminal.
- The server ran every use case in the folder it was started in. ADR-0071, decision 2, already
  says a run is "in a workspace given as the CLI's `--workspace` is"; phase 1 did not need it.

Two faults underneath, found on the way and fixed as their own commits:

- `--workspace <path>` did not read the named workspace's accelerator packs; only
  `SNAGENTIC_WORKSPACE` did. `snagentic --workspace <path> ui`, which the console guide
  recommends, showed "This workspace has no accelerator".
- `onboard` run a second time from outside its workspace, without `--path`, failed with
  `workspace-exists` instead of continuing (ADR-0056, item 2).

## 3. What the person sees

1. **Started outside a workspace**, the terminal says there is none and the page opens on
   **Connect an instance**. In a workspace, the same form opens from a button at the top of
   the page, and from the notice of a workspace that has no instance.
2. **The form** asks what `onboard` takes: the address, a short name, the kind (with the
   read-only acknowledgement for test and production), the user, an optional OAuth client id,
   an optional folder.
3. **The run** shows `onboard`'s steps as they happen and asks for the password in the page's
   password field, as a sign-in does (ADR-0071, decision 5).
4. **The result**: each step, the workspace's folder, and **Go to the board**; or the step it
   stopped at with the instance's answer and hint, **Connect again** and **Change the
   answers**.
5. **The workspace** the page works in is named at the top of the page and in the page's
   address (`#workspace=…`), so a reload keeps it.

## 4. Steps (test first, each one commit)

| # | Test (behaviour) | Build |
|---|---|---|
| W1 | `it("reads the accelerator packs of the workspace --workspace names, not the current folder's")` | `packsIn` on the context; `inWorkspace` in `registry/workspace-root.ts`, the one way to enter another workspace |
| W2 | `it("continues in the workspace it made in the default place, on a second run from outside it")` | `foundWorkspace` in `registry/onboard-steps.ts` |
| W3 | `it("starts outside a workspace too, and says the page connects an instance")`, `it("does not start in a workspace it cannot read")`, `it("says which workspace it serves: the one it was started in, or none")`, `it("serves the workspace a request names, as --workspace does")`, `it("changes an instance only in a workspace that has it as a development one")` | `serve-console.ts`; `console-handler.ts`: the list of use cases and a run take a workspace |
| W4 | `flow-connect.test.ts`, `view-connect.test.ts`: the flow as a reducer, the views on their HTML | `packages/console`: `connect.ts`, `flow-connect.ts`, `view-connect.ts`; the workspace in the page's state, effects and address |
| W5 | The command reference and help golden files | `docs/guides/console.md`, onboarding, getting started, changelog |

## 5. Decisions taken in this plan

- **The page names the workspace; the server keeps none.** A request for the use cases or for
  a run may carry `workspace`, with the meaning of `--workspace`. The server still knows no use
  case by name, so it cannot learn the workspace from `onboard`'s output; the page reads it
  there (`root`) and names it from then on. The guard is unchanged: the page can name a folder
  exactly as the person at the terminal can.
- **ADR-0012 holds per request.** What changes an instance is offered, and run, only where the
  named workspace has that instance as a development one.
- **The address holds the workspace** (`#workspace=…`), not the browser's storage and not the
  server: the console still keeps no state (ADR-0071, decision 4). A folder that is no longer
  a workspace falls back to the one the console was started in.
- **`onboard` decides where the workspace goes**: the workspace the run is in, else
  `~/snagentic/<name>`, or the folder given. The page says which applies and decides nothing.
- **A stopped connection continues by running it again** with the same answers, in the
  workspace `onboard` named.
- **The page's one hand-written form.** The fields are `onboard`'s inputs, typed against its
  schema, so a changed input fails the page's type check. A form generated from the schema is
  phase 3.

## 6. Open

- **Checked without an instance.** In a browser (Chrome, macOS), from source, with a scratch
  home folder and a loopback address that refuses connections: the form, the run, the password
  prompt, the stop at the sign-in with the instance's answer, the page moving to the new
  workspace, a reload keeping it, the board and the pack list of that workspace from a console
  started outside it. **Not checked:** a connection that finishes (sign-in accepted, doctor,
  pull, integrate) from the page against a real instance. That needs an instance and the
  owner's password.
- **A workspace made from the page has no accelerator.** Its `snagentic.yaml` names no pack
  folder, and the console does not fetch one: ADR-0071's open item 1 (how team members get the
  packs) is still the owner's to decide. Until then the pack folder is named by hand.
- **The rest of phase 2:** listing every workspace (and so "one console per person"),
  fetching a pack at a release, retiring a profile. Until workspaces are listed, a console
  started outside a workspace offers only to connect an instance; an existing workspace is
  opened by starting the console in it.
- From `plan.md`, unchanged: U6 (an install from the page on a development instance), a run on
  Windows x64 and Linux x64.
