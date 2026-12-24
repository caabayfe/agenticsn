import { describe, expect, it } from "bun:test";
import {
  AuthenticationFailedError,
  InstanceHibernatingError,
  InstanceUnreachableError,
  RequestTimedOutError,
} from "@snagentic/core";
import { answering } from "../../src/registry/accelerator-install-unattended";

const url = "https://dev1.service-now.com";
const asked: string[] = [];
const connection = (fails: Error | null) => ({
  reader: {
    query: async (query: { readonly query: string }) => {
      asked.push(query.query);
      if (fails !== null) throw fails;
      return [];
    },
    stats: () => ({
      requests: 0,
      retries: 0,
      semaphoreWaitMs: 0,
      transactionIds: [],
      concurrencyLimit: 1,
      peakConcurrency: 1,
      requestMs: 0,
      timeouts: 0,
    }),
  },
});
const answers = (fails: Error | null) => answering(connection(fails))(new AbortController().signal);

describe("whether the instance answers, while an install waits (ADR-0079)", () => {
  it("asks with one small read", async () => {
    asked.length = 0;
    expect(await answers(null)).toBe(true);
    expect(asked).toEqual(["name=instance_name"]);
  });

  it("does not where nothing came back, or it is asleep", async () => {
    for (const gone of [
      new InstanceUnreachableError(url, "refused"),
      new InstanceHibernatingError(url),
      new RequestTimedOutError(url),
    ]) {
      expect(await answers(gone)).toBe(false);
    }
  });

  it("takes a refusal as an answer: the install goes on, and says what is wrong", async () => {
    expect(await answers(new AuthenticationFailedError("pdi"))).toBe(true);
  });
});
