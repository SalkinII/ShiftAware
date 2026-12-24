export type GrantRole = "member" | "envAdmin" | "festivalAdmin" | "global";

export type Grant = { role: GrantRole; scopeId: string | null; v: number };
