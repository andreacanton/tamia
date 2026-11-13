const KEY = "tamia.clientId";

/** The id of this device: generated once, then kept in localStorage. */
export function loadClientId(
  storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
  newId: () => string = () => crypto.randomUUID(),
): string {
  try {
    const saved = storage.getItem(KEY);
    if (saved) return saved;
    const id = newId();
    storage.setItem(KEY, id);
    return id;
  } catch {
    // Storage blocked: the id lasts for this session only.
    return newId();
  }
}
