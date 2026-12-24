// A record a pull changed, as the mirror holds it: its update name and its stamp.
export interface PulledRecord {
  readonly updateName: string;
  readonly modCount: string;
  readonly updatedOn: string;
}
