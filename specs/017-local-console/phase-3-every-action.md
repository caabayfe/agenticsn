# Phase 3: every action from the console

ADR-0071, decision 7: "Run any everyday use case from a form generated from its input schema. New
in the registry: none." Built 2026-12-21. The page's code: `packages/console/src/tasks.ts` (a form
from a schema), `flow-tasks.ts`, `view-tasks.ts`, `view-task-results.ts`.

## How a form is made

| From the use case | On the page |
|---|---|
| `summary`, `details`, `effects` | the title, the text, what the button does |
| an option's type | text, number, tick, choice (`enum`), or one value on each line (array) |
| `arguments`, then `required` | what is asked first; the rest is under **More options** |
| `instance`, `pack` | a choice of the workspace's, filled in with the ones in use |
| a `default` | what the field starts from; sent only when it was changed or typed |
| `confirm: boolean` | not a field: it is the answer to the page's own question |

## Rules

1. A command that says it is read-only runs when asked. Any other, and any that says nothing,
   first shows its `effects` and waits for a yes (ADR-0071, decision 6). An answer changed after
   the question asks it again. A button that opens a filled-in command never starts one that
   changes something.
2. `demo` or `demoData`, once ticked, adds the question the install asks: whose instance it is.
3. `accelerator install`, `onboard` and `settings save` keep their own screens, which ask what a
   form would not. The list leads to them; the page refuses to open them as a form.
4. After a change the page reads the workspace again.
5. Six outputs are shown as tables (update sets: list, show, export; plugins; find; doctor). The
   others are what the terminal prints.
6. The console's server is unchanged: it offers and runs what it did (ADR-0071, decision 2).

## Left for later

- The words of the forms are those of the terminal's help, `--option` names included.
- Handing a plan from `plan-push` to `push` with one button. Today its id is copied.
