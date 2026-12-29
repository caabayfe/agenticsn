// The client's licences, to tick. What a licence includes comes ticked with it (ADR-0089): the
// console says what each one includes, the page only shows it.
import type { Status } from "./api";
import { titled } from "./groups";
import { flag, html, type Markup, NOTHING } from "./html";

type Licences = Status["licences"];

// `name`: how the ticks are named, in the install's form or on the Settings page.
export const licenceTicks = (
  licences: Licences,
  ticked: readonly string[],
  name: "licence" | "settings-licence",
): Markup[] =>
  licences.map(({ id, label }) => {
    const holder = licences.find((l) => ticked.includes(l.id) && l.includes?.includes(id) === true);
    const { title, note } = titled(label);
    const said = holder === undefined ? note : `Included in ${titled(holder.label).title}`;
    return html`<label class="choice"><input type="checkbox" id="${name}-${id}" data-set="${name}" value="${id}"${flag("checked", holder !== undefined || ticked.includes(id))}${flag("disabled", holder !== undefined)}> <span>${title}${said === "" ? NOTHING : html`<span class="hint">${said}</span>`}</span></label>`;
  });

// How to tick them: where none says what it includes, the person ticks each one held.
export const howToTick = (licences: Licences): string =>
  licences.some((l) => l.includes !== undefined)
    ? "Tick what the client bought. What it includes is ticked with it."
    : "Tick every one the client has, the smaller ones too.";
