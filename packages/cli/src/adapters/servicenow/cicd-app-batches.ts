import { type BatchItem, InstanceError, type StoreAppBatches } from "@snagentic/core";
import { z } from "zod";
import { type ApiCaller, progressOf } from "./cicd-plugin-activator";

// The parts of the batch API's answers snagentic reads.
const Started = z.object({ links: z.object({ results: z.object({ id: z.string().min(1) }) }) });
// `item_id` is the application; `id`, which the documentation gives as the application, is the row of
// the batch plan (read on Brazil, 2026-12-29).
const Results = z.object({
  batch_items: z.array(
    z.object({
      item_id: z.string(),
      state: z.string(),
      status_message: z.string().nullish(),
      reason: z.string().nullish(),
    }),
  ),
});

// ServiceNow's CI/CD API for a batch of store applications (ADR-0088): POST
// /api/sn_cicd/app/batch/install starts it, GET /api/sn_cicd/progress/{id} follows it and GET
// /api/sn_cicd/app/batch/results/{id} says what became of each application.
export class CicdAppBatches implements StoreAppBatches {
  constructor(private readonly client: ApiCaller) {}

  async start(
    name: string,
    packages: Parameters<StoreAppBatches["start"]>[1],
    signal: AbortSignal,
  ) {
    const what = `updating ${packages.length} store application(s)`;
    const body = JSON.stringify({
      name,
      packages: packages.map(({ sysId, version, demoData = false }) => ({
        id: sysId,
        type: "application",
        requested_version: version,
        load_demo_data: demoData,
      })),
    });
    const path = "/api/sn_cicd/app/batch/install";
    const result = await this.client.callApi("POST", path, what, signal, { body });
    const started = Started.safeParse(result);
    const progress = progressOf(result, what);
    if (!started.success) throw new InstanceError(`${what}: the response names no batch result`);
    return { progress, resultsId: started.data.links.results.id };
  }

  async progress(progressId: string, signal: AbortSignal) {
    const what = `update progress ${progressId}`;
    const path = `/api/sn_cicd/progress/${encodeURIComponent(progressId)}`;
    return progressOf(await this.client.callApi("GET", path, what, signal), what, progressId);
  }

  async results(resultsId: string, signal: AbortSignal): Promise<readonly BatchItem[]> {
    const what = `result of batch ${resultsId}`;
    const path = `/api/sn_cicd/app/batch/results/${encodeURIComponent(resultsId)}`;
    const parsed = Results.safeParse(await this.client.callApi("GET", path, what, signal));
    if (!parsed.success) throw new InstanceError(`${what}: the response lists no applications`);
    return parsed.data.batch_items.map((i) => ({
      id: i.item_id,
      state: i.state,
      message: i.status_message || i.reason || "",
    }));
  }
}
