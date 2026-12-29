// What went wrong and what to do next: in the page's words where it knows the failure's code, with
// what the use case said folded under them; else as the use case said it, with its code.
import type { Failure } from "./api";
import { html, type Markup, NOTHING } from "./html";
import { plainly } from "./plain-failures";

type Said = Pick<Failure, "code" | "message" | "hint">;

// `role="alert"` is for what just failed, not for a part of a page that could not be read.
export function problemView({ code, message, hint }: Said, alert: boolean): Markup {
  const plain = plainly(code);
  const role = alert ? html` role="alert"` : NOTHING;
  if (plain === null) {
    return html`<section class="notice problem"${role}>
        <h2>${message}</h2>
        <p>${hint}</p>
        <p class="code">${code}</p>
      </section>`;
  }
  const { title, next, action } = plain;
  return html`<section class="notice problem"${role}>
        <h2>${title}</h2>
        <p>${next}</p>
        ${action === null ? NOTHING : html`<button type="button" class="primary" data-do="${action.does}">${action.label}</button>`}
        <details class="reason"><summary>Details</summary><p>${message}</p><p>${hint}</p><p class="code">${code}</p></details>
      </section>`;
}

export const failureView = (failure: Failure | null): Markup =>
  failure === null ? NOTHING : problemView(failure, true);
