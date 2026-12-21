// What went wrong, as the use case said it: its message, what to do next, and its code.
import type { Failure } from "./api";
import { html, type Markup, NOTHING } from "./html";

export const failureView = (failure: Failure | null): Markup =>
  failure === null
    ? NOTHING
    : html`<section class="notice problem" role="alert">
        <h2>${failure.message}</h2>
        <p>${failure.hint}</p>
        <p class="code">${failure.code}</p>
      </section>`;
