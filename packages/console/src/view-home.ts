// Every instance of the person, in whatever workspace it is: what `workspaces` says, as a
// list to choose from. The page words what the use case states and decides nothing: which
// instance is connected, and where workspaces are kept, are in its output.
import type { Place, PlacedInstance, Places } from "./api";
import { flag, html, type Markup, NOTHING } from "./html";
import type { State } from "./state";

function ago(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 48 * 60
    ? `${Math.floor(minutes / 60)} h ago`
    : `${Math.floor(minutes / 1440)} days ago`;
}

// What is left of connecting an instance, by where its first read is.
const UNFINISHED: Readonly<Record<PlacedInstance["phase"], string>> = {
  "never-pulled": "Not read yet",
  interrupted: "Its first read stopped part way",
  "not-integrated": "Read, not in the workspace yet",
  integrated: "Not connected yet",
};

function where(instance: PlacedInstance): Markup {
  if (!instance.ready) {
    return html`<span class="state pending">${UNFINISHED[instance.phase]}</span>`;
  }
  const read =
    instance.minutesSinceLastPull === null ? "" : `, read ${ago(instance.minutesSinceLastPull)}`;
  return html`<span class="state ready">Connected</span><span class="hint">${read}</span>`;
}

// The button's value: the workspace and the instance, read back by the page (dom-actions).
const at = (workspace: string, instance: string | null): string =>
  JSON.stringify({ workspace, instance });

function instanceRow(place: Place, instance: PlacedInstance, busy: boolean): Markup {
  const value = at(place.path, instance.name);
  return html`<tr>
    <td><strong>${instance.name}</strong> <span class="kind ${instance.kind}">${instance.kind}</span></td>
    <td>${instance.url}<br><span class="hint">as ${instance.username}</span></td>
    <td>${where(instance)}</td>
    <td><code>${place.path}</code></td>
    <td class="actions">
      ${
        instance.ready
          ? NOTHING
          : html`<button class="primary" data-do="finish-instance" data-value="${value}"${flag("disabled", busy)}>Continue connecting</button>`
      }
      <button data-do="open-instance" data-value="${value}"${flag("disabled", busy)}>Open</button>
    </td>
  </tr>`;
}

// A workspace with no instance, or one this snagentic cannot work in: named, so the person
// knows the folder is there.
function emptyRow(place: Place, busy: boolean): Markup {
  if (place.problem !== null) {
    return html`<tr class="unusable">
      <td colspan="3">Cannot be used: ${place.problem}.</td>
      <td><code>${place.path}</code></td>
      <td></td>
    </tr>`;
  }
  return html`<tr>
    <td colspan="3">No instance yet.</td>
    <td><code>${place.path}</code></td>
    <td class="actions"><button data-do="open-instance" data-value="${at(place.path, null)}"${flag("disabled", busy)}>Open</button></td>
  </tr>`;
}

const rows = (place: Place, busy: boolean): Markup[] =>
  place.instances.length === 0
    ? [emptyRow(place, busy)]
    : place.instances.map((instance) => instanceRow(place, instance, busy));

function list(places: Places, busy: boolean): Markup {
  return html`<table class="instances">
    <thead><tr><th>Instance</th><th>Address</th><th>Where it is</th><th>Its folder on this computer</th><th></th></tr></thead>
    <tbody>${places.workspaces.flatMap((place) => rows(place, busy))}</tbody>
  </table>
  <p class="hint">Each instance has a workspace: a folder that holds a copy of its configuration. Yours are kept in <code>${places.folder}</code>.</p>`;
}

export function homeView(state: State): Markup {
  const busy = state.working !== null;
  const { places } = state;
  return html`<section class="home">
    <div class="title"><h1>Instances</h1><button class="primary" data-do="add-instance"${flag("disabled", busy)}>Connect an instance</button></div>
    ${
      places === null
        ? state.failure === null
          ? html`<p>Looking for your instances…</p>`
          : html`<p>Your instances could not be listed. Reload this page to try again.</p>`
        : list(places, busy)
    }
  </section>`;
}
