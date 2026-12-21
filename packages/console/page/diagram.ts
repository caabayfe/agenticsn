// The browser's part of a sheet's flow (ADR-0074): it measures the steps as the browser sets
// them, asks ../src where each one goes, and puts it there. It decides nothing about the flow.
import type { Diagram, SheetBlock } from "../src/api";
import { drawn, type Rect } from "../src/diagram-drawing";
import type { Size } from "../src/diagram-layers";

const NO_SIZE: Size = { w: 0, h: 0 };

const sizeOf = (element: HTMLElement | undefined): Size =>
  element === undefined ? NO_SIZE : { w: element.offsetWidth, h: element.offsetHeight };

// A flow's elements that carry one data attribute, by its value.
const named = (flow: HTMLElement, name: string): Map<string, HTMLElement> =>
  new Map(
    [...flow.querySelectorAll<HTMLElement>(`[data-${name}]`)].map((element) => [
      element.dataset[name] ?? "",
      element,
    ]),
  );

function put(element: HTMLElement | undefined, rect: Rect | null): void {
  if (element === undefined || rect === null) return;
  element.style.left = `${rect.x}px`;
  element.style.top = `${rect.y}px`;
}

const tipOf = (flow: HTMLElement, lit: boolean): string =>
  `url(#tip-${flow.dataset["diagram"] ?? ""}${lit ? "-lit" : ""})`;

// Which end of a line its arrow is at: the start for a line that closes a loop.
const headOf = (path: Element): "marker-start" | "marker-end" =>
  path.hasAttribute("marker-start") ? "marker-start" : "marker-end";

function draw(flow: HTMLElement, diagram: Diagram): void {
  const steps = named(flow, "step");
  const said = named(flow, "said");
  // The room the flow has is its own width before it is given one.
  flow.style.width = "";
  flow.style.height = "";
  const drawing = drawn(diagram, flow.clientWidth, (stepWidth, saidWidth) => {
    flow.style.setProperty("--step", `${stepWidth}px`);
    flow.style.setProperty("--said", `${saidWidth}px`);
    return {
      step: (id) => sizeOf(steps.get(id)),
      said: (line) => sizeOf(said.get(String(line))),
    };
  });
  flow.style.width = `${drawing.width}px`;
  flow.style.height = `${drawing.height}px`;
  flow.dataset["drawn"] = drawing.direction;
  for (const [id, rect] of drawing.steps) put(steps.get(id), rect);
  for (const line of drawing.lines) {
    put(said.get(String(line.line)), line.said);
    const path = flow.querySelector(`path[data-line="${line.line}"]`);
    if (path === null) continue;
    path.setAttribute("d", line.d);
    path.removeAttribute(line.back ? "marker-end" : "marker-start");
    path.setAttribute(line.back ? "marker-start" : "marker-end", tipOf(flow, false));
  }
}

// Draws every flow under `root`. A flow names its block by its place in the sheet.
export function drawDiagrams(root: ParentNode, blocks: readonly SheetBlock[]): void {
  for (const flow of root.querySelectorAll<HTMLElement>(".flow[data-diagram]")) {
    const block = blocks[Number(flow.dataset["diagram"])];
    if (block?.kind === "diagram") draw(flow, block);
  }
}

// Lights the lines that reach a step or leave it, and the steps at their other ends; with no
// step, nothing is lit.
function light(flow: HTMLElement, id: string | null): void {
  const near = new Set(id === null ? [] : [id]);
  for (const element of flow.querySelectorAll<HTMLElement | SVGElement>("[data-from]")) {
    const from = element.dataset["from"] ?? "";
    const to = element.dataset["to"] ?? "";
    const lit = id !== null && (from === id || to === id);
    element.classList.toggle("lit", lit);
    if (lit) near.add(from).add(to);
    if (element instanceof SVGPathElement) element.setAttribute(headOf(element), tipOf(flow, lit));
  }
  for (const step of flow.querySelectorAll<HTMLElement>("[data-step]")) {
    step.classList.toggle("lit", near.has(step.dataset["step"] ?? ""));
  }
  flow.classList.toggle("lighting", id !== null);
}

// Pointing at a step shows what leads to it and what follows.
export function lightOnPointing(): void {
  const pointed = (event: Event, on: boolean): void => {
    const target = event.target instanceof Element ? event.target : null;
    const step = target?.closest<HTMLElement>(".flow [data-step]") ?? null;
    const flow = step?.closest<HTMLElement>(".flow") ?? null;
    if (step === null || flow === null) return;
    light(flow, on ? (step.dataset["step"] ?? null) : null);
  };
  document.addEventListener("pointerover", (event) => pointed(event, true));
  document.addEventListener("pointerout", (event) => pointed(event, false));
}
