/** Something chosen from a list, with how it looks if that differs from the entity. */
export interface DraftItem {
  readonly entity: string;
  readonly name?: string;
  readonly icon?: string;
  readonly color?: readonly [red: number, green: number, blue: number];
}

export interface DraftDoorbell extends DraftItem {
  /** Without it, the one of the same device. */
  readonly camera?: string;
}
