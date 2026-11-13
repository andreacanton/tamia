/** An intent that cannot be turned into events. The message is Italian and fit for the UI. */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainError";
  }
}
