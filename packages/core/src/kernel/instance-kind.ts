export const INSTANCE_KINDS = ["development", "test", "production"] as const;
export type InstanceKind = (typeof INSTANCE_KINDS)[number];
