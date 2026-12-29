import { SnagenticError } from "../../../kernel/errors";

export class WorkbookUnreadableError extends SnagenticError {
  constructor(why: string) {
    super(
      "workbook-unreadable",
      "usage",
      `the Excel file cannot be read: ${why}`,
      "save it again in Excel as an .xlsx workbook without a password, or paste the rows instead",
    );
  }
}
