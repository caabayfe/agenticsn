import { describe, expect, it } from "bun:test";
import { catalog, changed, clicked, hashFor, runEvent, workspaceIn } from "../src/dom-actions";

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
    expect(touch("no-licences", "on", true)).toEqual({
      type: "answer",
      answers: { noLicences: true },
    });
    expect(clicked("all-licences", "")).toEqual({ type: "all-licences" });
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
    expect(clicked("unfold-all", "on")).toEqual({ type: "unfold-all", on: true });
    expect(clicked("unfold-all", "off")).toEqual({ type: "unfold-all", on: false });
    expect(clicked("select", "on")).toEqual({ type: "select", on: true });
    expect(clicked("select", "off")).toEqual({ type: "select", on: false });
    expect(clicked("event", "")).toBeNull();
    expect(clicked("secret", "")).toBeNull();
  });

  it("knows the buttons of an install and its panel", () => {
    expect(clicked("install", "incident")).toEqual({ type: "install", module: "incident" });
    expect(clicked("install", "")).toBeNull();
    expect(clicked("install-group", "process:incident")).toEqual({
      type: "install-group",
      group: "process:incident",
    });
    for (const type of ["install-ticked", "edit-install", "close-panel", "show-run"] as const) {
      expect(clicked(type, "")).toEqual({ type });
    }
    expect(clicked("how", "incident")).toEqual({ type: "how", module: "incident" });
    expect(clicked("how", "")).toEqual({ type: "how", module: null });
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
    expect(catalog({ version: "2.36.0", workspace: "/work/acme", useCases })).toMatchObject({
      type: "catalog",
      version: "2.36.0",
      installOn: ["pdi", "pdi2"],
      workspace: "/work/acme",
    });
  });

  it("installs nowhere when the console does not offer the install", () => {
    expect(catalog({ version: "2.36.0", useCases: [{ name: "instance list" }] })).toMatchObject({
      type: "catalog",
      version: "2.36.0",
      installOn: [],
      workspace: null,
    });
    expect(catalog({ useCases: [] })).toBeNull();
    expect(catalog("nope")).toBeNull();
  });

  it("serves no workspace when the console names none", () => {
    for (const workspace of [null, 5, undefined]) {
      expect(catalog({ version: "2.39.0", workspace, useCases: [] })).toMatchObject({
        workspace: null,
      });
    }
  });

  it("turns the fields of the form that connects an instance into its answers", () => {
    const answer = (answers: Record<string, unknown>) => ({
      type: "connect-answer" as const,
      answers,
    });
    expect(touch("connect-url", "dev12345")).toEqual(answer({ url: "dev12345" }));
    expect(touch("connect-name", "dev")).toEqual(answer({ name: "dev" }));
    expect(touch("connect-username", "ana.ruiz")).toEqual(answer({ username: "ana.ruiz" }));
    expect(touch("connect-client", "abc")).toEqual(answer({ clientId: "abc" }));
    expect(touch("connect-path", "~/work/acme")).toEqual(answer({ path: "~/work/acme" }));
    expect(touch("connect-kind", "production")).toEqual(answer({ kind: "production" }));
    expect(touch("connect-read-only", "", true)).toEqual(answer({ readOnly: true }));
    expect(touch("connect-kind", "sandbox")).toBeNull();
    expect(touch("connect-toString", "x")).toBeNull();
  });

  it("knows the buttons that connect an instance", () => {
    expect(clicked("add-instance", "")).toEqual({ type: "add-instance" });
    expect(clicked("connect", "")).toEqual({ type: "connect" });
    expect(clicked("connect-edit", "")).toEqual({ type: "connect-edit" });
  });

  it("keeps the workspace in the page's address, whatever its folder is called", () => {
    for (const workspace of ["/home/ana/snagentic/dev", "C:\\work\\acme & co", "/tmp/a#b?c=d é"]) {
      expect(workspaceIn(hashFor(workspace))).toBe(workspace);
    }
    expect(hashFor(null)).toBe("");
    for (const hash of ["", "#", "#workspace=", "#other=/x", "#workspace=%E0%A4%A"]) {
      expect(workspaceIn(hash)).toBeUndefined();
    }
  });

  it("reads the workspace and the instance of a row in the list of every instance", () => {
    const at = JSON.stringify({ workspace: "/home/ana/snagentic/dev", instance: "dev" });
    expect(clicked("open-instance", at)).toEqual({
      type: "open-instance",
      workspace: "/home/ana/snagentic/dev",
      instance: "dev",
    });
    expect(clicked("finish-instance", at)).toEqual({
      type: "finish-instance",
      workspace: "/home/ana/snagentic/dev",
      instance: "dev",
    });
    const empty = JSON.stringify({ workspace: "/home/ana/snagentic/new", instance: null });
    expect(clicked("open-instance", empty)).toEqual({
      type: "open-instance",
      workspace: "/home/ana/snagentic/new",
      instance: null,
    });
    expect(clicked("all-instances", "")).toEqual({ type: "all-instances" });
  });

  it("ignores a row it cannot read", () => {
    for (const value of ["", "dev", "{}", '{"workspace":""}', '{"workspace":7,"instance":"dev"}']) {
      expect(clicked("open-instance", value)).toBeNull();
    }
    expect(clicked("finish-instance", '{"workspace":"/w","instance":null}')).toBeNull();
  });
});
