// The workspace's accelerators to choose from, each with what it provides: `accelerator list`' words.
import { html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";

export const packsView = (state: State): Markup =>
  html`<section class="board"><h1>Choose an accelerator</h1>
    <p>An accelerator is a set of ready-made modules for the instance ${state.instance ?? ""}. Opening one changes nothing.</p>
    <ul class="bare packs">${(state.packs ?? []).map(
      (p) => html`<li class="pack"><div><h2>${p.id} <span class="tag">${p.version}</span></h2>
        ${p.summary === null ? NOTHING : html`<p>${p.summary}</p>`}</div>
        <button id="open-pack-${p.id}" class="primary" data-do="open-pack" data-value="${p.id}" aria-label="Open the accelerator ${p.id}"${whileWorking(state)}>Open</button></li>`,
    )}</ul></section>`;
