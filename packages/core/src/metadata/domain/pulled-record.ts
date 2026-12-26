// A record a pull changed, as the mirror holds it: its update name and its stamp.
export interface PulledRecord {
  readonly updateName: string;
  readonly modCount: string;
  readonly updatedOn: string;
}

// A record the workspace delivered, as the mirror holds it now, with the names its file has.
export interface DeliveredRecord extends PulledRecord {
  readonly table: string;
  readonly name: string;
}
