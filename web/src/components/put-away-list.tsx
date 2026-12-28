/** @jsxImportSource preact */
import { addInterval, DomainError, MAX_STOCK, type PutAwayRow } from "@tamia/domain";
import { useState } from "preact/hooks";
import { dueTag, formatAgo, localDay, stockLabel } from "../format.ts";
import { cardForm, durationChoices, typedPieces, type PutAwayActions } from "../put-away.ts";
import { ChevronRightIcon } from "./icons.tsx";

/** The count on the Home banner and under the title of the screen. */
export const putAwayCount = (n: number) => (n === 1 ? "1 articolo" : `${n} articoli`);

/** The way in from Home, there while something is to put away. */
export function PutAwayBanner({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <a href="#/metti-via" class="put-away-banner" data-motion="put-away-banner">
      <span class="put-away-banner-title">Metti via la spesa</span>
      <span class="put-away-banner-count">{putAwayCount(count)}</span>
      <ChevronRightIcon size={18} />
    </a>
  );
}

/** What is typed and opened on a card, not written anywhere. */
export interface CardDraft {
  counting: boolean;
  dateOpen: boolean;
  date: string;
  pieces: string;
  error: string | null;
}

export const EMPTY_DRAFT: CardDraft = { counting: false, dateOpen: false, date: "", pieces: "1", error: null };

export interface PutAwayCardProps {
  row: PutAwayRow;
  today: string;
  actions: PutAwayActions;
  onOpen(itemId: string): void;
}

export function PutAwayCardView({
  row,
  today,
  actions,
  onOpen,
  draft,
  onDraft,
}: PutAwayCardProps & { draft: CardDraft; onDraft(change: Partial<CardDraft>): void }) {
  const { item, boughtAt, suggestedDays } = row;
  const form = cardForm(item.track, draft.counting);
  const typed = typedPieces(draft.pieces);
  const pieces = form.pieces ? typed : undefined;
  const valid = typed >= 1 && typed <= MAX_STOCK;

  const act = (action: () => void) => {
    try {
      action();
      onDraft({ error: null });
    } catch (err) {
      onDraft({ error: err instanceof DomainError ? err.message : "Operazione non riuscita." });
    }
  };
  const step = (delta: 1 | -1) => onDraft({ pieces: String(valid ? typed + delta : 1), error: null });

  return (
    <li
      data-motion={`putaway:${item.id}`}
      class={["item-card pantry-card putaway-card", item.track === "count" ? "pantry-card--count" : ""].filter(Boolean).join(" ")}
    >
      <div class="item-body">
        <button type="button" class="item-main name" onClick={() => onOpen(item.id)}>
          {item.name}
        </button>
        <span class="item-meta">
          Comprato {formatAgo(localDay(new Date(boughtAt)), today)}
          {form.pieces && item.stock !== null ? ` · ${stockLabel(item.stock)}` : ""}
        </span>
      </div>

      {form.pieces ? (
        <div class="putaway-pieces">
          <span class="putaway-label">Quanti</span>
          <div class="putaway-stepper">
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${item.name}`} disabled={!(typed > 1)} onClick={() => step(-1)}>
              −
            </button>
            <input
              class="qty-field-input putaway-pieces-input"
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              aria-label={`Quanti di ${item.name}`}
              value={draft.pieces}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => onDraft({ pieces: e.currentTarget.value, error: null })}
            />
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${item.name}`} disabled={typed >= MAX_STOCK} onClick={() => step(1)}>
              +
            </button>
          </div>
          {form.dates ? null : (
            <button type="button" class="putaway-add" onClick={() => act(() => actions.putAway(item.id, { pieces }))}>
              {valid ? `Aggiungi ${typed}` : "Aggiungi"}
            </button>
          )}
        </div>
      ) : null}

      {form.dates ? (
        <div class="putaway-durations" role="group" aria-label={`Scadenza di ${item.name}`}>
          <span class="putaway-label">Scade tra</span>
          {durationChoices(suggestedDays).map(({ days, label, proposed }) => (
            <button
              key={days}
              type="button"
              class={proposed ? "putaway-duration is-proposed" : "putaway-duration"}
              onClick={() => act(() => actions.putAway(item.id, { days, pieces }))}
            >
              <span>{label}</span>
              {proposed ? (
                <span class="putaway-proposal">
                  {dueTag(addInterval(today, days, "day"), today).text.toLowerCase()}, come l'ultima volta
                </span>
              ) : null}
            </button>
          ))}
          <button type="button" class="putaway-duration" aria-expanded={draft.dateOpen} onClick={() => onDraft({ dateOpen: !draft.dateOpen, error: null })}>
            Data…
          </button>
          {draft.dateOpen ? (
            <div class="putaway-date">
              <input
                type="date"
                aria-label={`Data di scadenza di ${item.name}`}
                value={draft.date}
                onInput={(e) => onDraft({ date: e.currentTarget.value, error: null })}
              />
              <button type="button" class="putaway-add" onClick={() => act(() => actions.putAway(item.id, { expiresOn: draft.date, pieces }))}>
                Metti via
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {draft.error ? (
        <p role="alert" class="error putaway-error">
          {draft.error}
        </p>
      ) : null}

      <div class="putaway-other">
        {form.choosing ? (
          <button type="button" class="putaway-quiet" onClick={() => onDraft({ counting: !draft.counting, dateOpen: false, error: null })}>
            {draft.counting ? "Metti la scadenza" : "Conta i pezzi"}
          </button>
        ) : null}
        <button type="button" class="putaway-quiet" aria-label={`Salta ${item.name}`} onClick={() => act(() => actions.skip(item.id))}>
          Salta
        </button>
        {form.choosing ? (
          <button type="button" class="putaway-quiet" aria-label={`Non seguire ${item.name}`} onClick={() => act(() => actions.stop(item.id))}>
            Non seguire
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** One purchase. Keyed by item id, so what is typed stays with its item through a sync. */
export function PutAwayCard(props: PutAwayCardProps) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  return <PutAwayCardView {...props} draft={draft} onDraft={(change) => setDraft((d) => ({ ...d, ...change }))} />;
}
