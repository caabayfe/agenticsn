import type { WorkshopTools } from "../../registry/workshop-tools";
import { binaryFiles } from "../fs/binary-files";
import { readXlsx } from "../xlsx/read-xlsx";
import { writeXlsx } from "../xlsx/write-xlsx";
import { clientFolders } from "./client-folders";
import { copiedCells } from "./csv-data-templates";

// What the workshop commands need of the computer (ADR-0091, ADR-0092).
export const workshopTools: WorkshopTools = {
  clients: clientFolders,
  copiedCells,
  workbooks: { read: readXlsx, write: writeXlsx },
  binary: binaryFiles,
};
