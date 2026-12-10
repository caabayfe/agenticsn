import { PlatformWriteRefusedError } from "../domain/platform-errors";
import { platformApiRefusal, platformWriteRefusal } from "../domain/platform-writes";

// The installer connection's writes on a test or production instance, checked one by one against
// the bounded writes of ADR-0066 decisions 6 and 7 before anything is sent: a write that is not
// one of them throws, whatever code asked for it.

type Values = Readonly<Record<string, string>>;

export interface BoundedWriter {
  insert(table: string, values: Values, signal: AbortSignal): Promise<Values>;
  update(table: string, sysId: string, values: Values, signal: AbortSignal): Promise<Values>;
}

export interface BoundedApi {
  callApi(
    method: "GET" | "POST" | "PUT",
    path: string,
    what: string,
    signal: AbortSignal,
    post?: { readonly body?: string },
  ): Promise<unknown>;
}

export function boundedPlatformWriter(writer: BoundedWriter): BoundedWriter {
  return {
    async insert(table, values, signal) {
      const refusal = platformWriteRefusal("insert", table, values);
      if (refusal !== null) throw new PlatformWriteRefusedError(refusal);
      return writer.insert(table, values, signal);
    },
    async update(table, sysId, values, signal) {
      const refusal = platformWriteRefusal("update", table, values);
      if (refusal !== null) throw new PlatformWriteRefusedError(refusal);
      return writer.update(table, sysId, values, signal);
    },
  };
}

export function boundedPlatformApi(api: BoundedApi): BoundedApi {
  return {
    async callApi(method, path, what, signal, post) {
      const refusal = platformApiRefusal(method, path);
      if (refusal !== null) throw new PlatformWriteRefusedError(refusal);
      return api.callApi(method, path, what, signal, post);
    },
  };
}
