import { describe, expect, it } from "bun:test";
import { catalog, changed, clicked, runEvent } from "../src/dom-actions";

const touch = (name: string, value: string, checked = false) => changed({ name, value, checked });

describe("what the page's controls mean", () => {
  it("turns a control that changed into the action it stands for", () => {
    expect(touch("instance", "pdi")).toEqual({ type: "choose", instance: "pdi" });
    expect(touch("pack", "itsm")).toEqual({ type: "choose", pack: "itsm" });
    expect(touch("module", "incident", true)).toEqual({
      type: "tick",
      module: "incident",
      on: true,
    });
    expect(touch("licence", "itsm-pro", false)).toEqual({
      type: "licence",
      licence: "itsm-pro",
      on: false,
    });
    expect(touch("data", "demo")).toEqual({ type: "answer", answers: { data: "demo" } });
    expect(touch("not-client", "", true)).toEqual({
      type: "answer",
      answers: { notClient: true },
    });
    expect(touch("folder", "/clients/acme")).toEqual({
      type: "answer",
      answers: { folder: "/clients/acme" },
    });
    expect(touch("domain", "TOP/Acme")).toEqual({
      type: "answer",
      answers: { domain: "TOP/Acme" },
    });
  });

  it("takes nothing from a control it does not know, or an empty choice", () => {
    expect(touch("instance", "")).toBeNull();
    expect(touch("pack", "")).toBeNull();
    expect(touch("data", "elsewhere")).toBeNull();
    expect(touch("nope", "x")).toBeNull();
  });

  it("turns a button into its action", () => {
    expect(clicked("approve", "")).toEqual({ type: "approve" });
    expect(clicked("sign-in", "")).toEqual({ type: "sign-in" });
    expect(clicked("profile", "core")).toEqual({ type: "profile", profile: "core" });
    expect(clicked("profile", "")).toBeNull();
    expect(clicked("profile-demo", "all")).toEqual({ type: "profile", profile: "all", demo: true });
    expect(clicked("profile-demo", "")).toBeNull();
    expect(clicked("group", "licence")).toEqual({ type: "group", by: "licence" });
    expect(clicked("group", "process")).toEqual({ type: "group", by: "process" });
    expect(clicked("group", "colour")).toBeNull();
    expect(clicked("show", "left")).toEqual({ type: "show", show: "left" });
    expect(clicked("show", "all")).toEqual({ type: "show", show: "all" });
    expect(clicked("show", "none")).toBeNull();
    expect(clicked("fold", "process:incident")).toEqual({
      type: "fold",
      group: "process:incident",
    });
    expect(clicked("tick-group", "licence:")).toEqual({ type: "tick-group", group: "licence:" });
    expect(clicked("detail", "incident")).toEqual({ type: "detail", module: "incident" });
    expect(clicked("detail", "")).toBeNull();
    expect(clicked("fold-all", "on")).toEqual({ type: "fold-all", on: true });
    expect(clicked("fold-all", "off")).toEqual({ type: "fold-all", on: false });
    expect(clicked("event", "")).toBeNull();
    expect(clicked("secret", "")).toBeNull();
  });

  it("opens a module's sheet, or the accelerator's own, and closes it", () => {
    expect(clicked("about", "incident")).toEqual({ type: "about", module: "incident" });
    expect(clicked("about", "")).toEqual({ type: "about", module: null });
    expect(clicked("close", "")).toEqual({ type: "close" });
  });
});

describe("what the page reads from the console", () => {
  it("reads a run's events, and nothing that is not one", () => {
    expect(runEvent('{"type":"progress","message":"pulling","depth":1}')).toEqual({
      type: "progress",
      message: "pulling",
      depth: 1,
    });
    expect(runEvent('{"type":"secret","prompt":"password: "}')?.type).toBe("secret");
    expect(runEvent('{"type":"result","output":{"a":1},"text":"a","exitCode":0}')?.type).toBe(
      "result",
    );
    expect(
      runEvent('{"type":"error","code":"c","message":"m","hint":"h","exitCode":3}')?.type,
    ).toBe("error");
    for (const data of [
      "not json",
      "null",
      '"text"',
      '{"type":"progress"}',
      '{"type":"result","output":[],"text":"a"}',
      '{"type":"error","code":"c"}',
      '{"type":"other"}',
    ]) {
      expect(runEvent(data)).toBeNull();
    }
  });

  it("reads the instances the console installs on from its list of use cases", () => {
    const useCases = [
      { name: "instance list", input: { properties: {} } },
      {
        name: "accelerator install",
        input: { properties: { instance: { type: "string", enum: ["pdi", "pdi2", 3] } } },
      },
    ];
    expect(catalog({ version: "2.36.0", useCases })).toEqual({
      type: "catalog",
      version: "2.36.0",
      installOn: ["pdi", "pdi2"],
    });
  });

  it("installs nowhere when the console does not offer the install", () => {
    expect(catalog({ version: "2.36.0", useCases: [{ name: "instance list" }] })).toEqual({
      type: "catalog",
      version: "2.36.0",
      installOn: [],
    });
    expect(catalog({ useCases: [] })).toBeNull();
    expect(catalog("nope")).toBeNull();
  });
});
