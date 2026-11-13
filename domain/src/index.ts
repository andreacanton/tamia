export const ITEM_STATES = ["needed", "watchlist", "reminder", "catalog"] as const;

export type ItemState = (typeof ITEM_STATES)[number];
