// The Settings page (ADR-0076): what `settings show` says, and the fields `settings save` takes.
import type { Settings } from "./api";
import { titled } from "./groups";
import { flag, html, type Markup, NOTHING } from "./html";
import type { SettingsForm } from "./settings-form";
import type { State } from "./state";

const folder = (name: string, label: string, value: string, hint: Markup): Markup =>
  html`<label class="field" for="settings-${name}">${label}</label>
    <input type="text" id="settings-${name}" data-set="settings-${name}" value="${value}" autocomplete="off" spellcheck="false">
    <p class="hint">${hint}</p>`;

const workspaces = ({ workspaces: kept }: Settings): Markup =>
  kept.from === "environment"
    ? html`<code>SNAGENTIC_WORKSPACES_DIR</code> names <code>${kept.folder}</code> on this computer, and wins over this folder.`
    : html`Each instance has a folder of its own in it. Now: <code>${kept.folder}</code>. Leave it empty for <code>~/snagentic</code>. What is already kept elsewhere is not moved.`;

const accelerators = ({ accelerators: kept }: Settings): Markup =>
  kept.saved === null
    ? html`The folder that holds the accelerators, or the repository they come from. Every workspace then offers them.`
    : html`Found in it: ${kept.packs.length === 0 ? "no accelerator" : kept.packs.join(", ")}.`;

function licences(state: State, form: SettingsForm): Markup {
  const { board } = state;
  if (board === null || form.licences === null) return NOTHING;
  const ticked = form.licences;
  return html`<fieldset${flag("disabled", state.working !== null)}><legend>The client's licences on ${board.instance}</legend>
    <p>For the accelerator ${board.pack}. An install starts from these and still shows them.</p>
    ${board.licences.map((licence) => {
      const { title, note } = titled(licence.label);
      return html`<label class="choice"><input type="checkbox" id="settings-licence-${licence.id}" data-set="settings-licence" value="${licence.id}"${flag("checked", ticked.includes(licence.id))}> ${title}${note === "" ? NOTHING : html` <span class="hint">${note}</span>`}</label>`;
    })}</fieldset>`;
}

// What is kept for other instances, or for this one with another accelerator.
function others(state: State, settings: Settings): Markup {
  const here = state.instances?.find((i) => i.name === state.instance)?.url;
  const shown = settings.licences.filter(
    (l) => state.board === null || l.url !== here || l.pack !== state.pack,
  );
  if (shown.length === 0) return NOTHING;
  return html`<h2>Licences kept for other instances</h2>
    <ul>${shown.map((l) => html`<li>${l.url.replace(/^https:\/\//, "")}, ${l.pack}: ${l.licences.length === 0 ? "none" : l.licences.join(", ")}</li>`)}</ul>
    <p class="hint">Open the instance to change them.</p>`;
}

export function settingsView(state: State, form: SettingsForm | null, saved: boolean): Markup {
  const { settings } = state;
  if (form === null || settings === null) {
    return html`<h1>Settings</h1>${state.failure === null ? html`<p>Reading your settings…</p>` : NOTHING}`;
  }
  const held = flag("disabled", state.working !== null);
  return html`<form data-form="settings" class="connect">
    <h1>Settings</h1>
    <p>What this computer remembers for you, so you say it once.</p>
    <fieldset${held}><legend>Folders on this computer</legend>
      ${folder("workspaces", "Instances", form.workspaces, workspaces(settings))}
      ${folder("accelerators", "Accelerators", form.accelerators, accelerators(settings))}
      ${folder("data", "Clients' data", form.data, html`Where the clients' own data is. An install that asks for it starts from this folder.`)}
    </fieldset>
    ${licences(state, form)}
    <div class="actions"><button type="submit" class="primary"${held}>Save</button>${saved ? html`<span role="status" class="stands installed">Saved</span>` : NOTHING}</div>
    ${others(state, settings)}
    <p class="hint">Kept in <code>${settings.file}</code>. Passwords are never in it: they are in this computer's keychain.</p>
  </form>`;
}
