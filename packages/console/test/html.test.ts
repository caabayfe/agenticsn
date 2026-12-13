import { describe, expect, it } from "bun:test";
import { counted, flag, html, listed, NOTHING } from "../src/html";

describe("the page's markup", () => {
  it("escapes every value put into it, so data can never become markup", () => {
    const label = `<img src=x onerror="alert('1')"> & more`;
    expect(html`<td>${label}</td>`.html).toBe(
      "<td>&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt; &amp; more</td>",
    );
    expect(html`<input value="${'" autofocus onfocus="x'}">`.html).toBe(
      '<input value="&quot; autofocus onfocus=&quot;x">',
    );
  });

  it("keeps markup it built itself, alone or in a list", () => {
    const item = (text: string) => html`<li>${text}</li>`;
    expect(html`<ul>${["a", "<b>"].map(item)}</ul>`.html).toBe(
      "<ul><li>a</li><li>&lt;b&gt;</li></ul>",
    );
    expect(html`<p>${html`<strong>${"x"}</strong>`}</p>`.html).toBe("<p><strong>x</strong></p>");
  });

  it("does not take an object that only looks like markup", () => {
    const forged: { html: string } = JSON.parse('{"html":"<script>alert(1)</script>"}');
    expect(html`<p>${forged}</p>`.html).toBe("<p></p>");
  });

  it("shows numbers, and nothing for what is absent", () => {
    expect(html`${3} ${null}${undefined}${false}${NOTHING}.`.html).toBe("3 .");
  });

  it("writes a boolean attribute only when it is on", () => {
    expect(html`<button${flag("disabled", true)}>`.html).toBe("<button disabled>");
    expect(html`<button${flag("disabled", false)}>`.html).toBe("<button>");
  });

  it("counts in words, and leaves an empty list out", () => {
    expect(counted(1, "module")).toBe("1 module");
    expect(counted(3, "module")).toBe("3 modules");
    expect(listed("Left out", []).html).toBe("");
    expect(listed("Left out", [html`a`, html`b`]).html).toBe(
      '<section class="part"><h3>Left out (2)</h3><ul><li>a</li><li>b</li></ul></section>',
    );
    expect(listed("Run once", [html`a`], true).html).toContain("<ol><li>a</li></ol>");
  });
});
