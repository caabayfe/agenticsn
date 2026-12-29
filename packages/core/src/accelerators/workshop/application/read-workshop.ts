import type { DataTemplates } from "../../data/ports";
import { manifestOf } from "../../pack/application/check-pack";
import { dataOrder } from "../../pack/domain/capability-graph";
import type { DataEntity } from "../../pack/domain/manifest-types";
import { demoPath, WORKSHOP_FILE } from "../../pack/domain/pack-layout";
import type { PackSource } from "../../pack/ports";
import { workshopProblems } from "../domain/check-workshop";
import { type DataFile, dataFile } from "../domain/data-files";
import { InvalidWorkshopError, NoWorkshopError } from "../domain/errors";
import { parseWorkshop } from "../domain/parse-workshop";
import type { Workshop } from "../domain/workshop";

export interface PackReaders {
  readonly packs: PackSource;
  readonly templates: Pick<DataTemplates, "parse">;
}

export interface PackWorkshop {
  readonly pack: string;
  readonly version: string;
  readonly workshop: Workshop;
  // Every data file an install with a client's own data asks for: its demo modules load none.
  readonly files: readonly DataFile[];
}

// A pack's workshop, checked against the pack itself.
export async function readWorkshop(readers: PackReaders, pack: string): Promise<PackWorkshop> {
  const manifest = await manifestOf(readers.packs, pack);
  const files = await readers.packs.files(pack);
  const text = files.get(WORKSHOP_FILE);
  if (text === undefined) throw new NoWorkshopError(pack);
  const { workshop, problems } = parseWorkshop(readers.packs.parse(text));
  const all = problems.length > 0 ? problems : workshopProblems(workshop, manifest);
  if (all.length > 0) throw new InvalidWorkshopError(pack, all);
  const ownRows = (entity: DataEntity & { readonly module: string }) => {
    const demo = entity.defaults ? files.get(demoPath(entity.module, entity.file)) : undefined;
    return demo === undefined ? null : readers.templates.parse(demo);
  };
  const modules = manifest.capabilities.filter((c) => c.demo !== true).map((c) => c.id);
  const data = dataOrder(manifest, modules).map((entity) => dataFile(entity, ownRows(entity)));
  return { pack: manifest.id, version: manifest.version, workshop, files: data };
}
