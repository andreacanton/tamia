/** @jsxImportSource preact */
import { addInterval, DomainError, MAX_STOCK, piecesLeft, type PutAwayRow } from "@tamia/domain";
import { dueTag, formatAgo, localDay, stockLabel } from "../format.ts";
import { cardForm, durationChoices, newLot, typedPieces, type CardDraft, type LotDraft, type PutAwayActions } from "../put-away.ts";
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

export interface PutAwayCardProps {
  row: PutAwayRow;
  today: string;
  actions: Pick<PutAwayActions, "skip" | "stop">;
  onOpen(itemId: string): void;
  draft: CardDraft;
  onDraft(change: Partial<CardDraft>): void;
}

interface LotChoiceProps {
  lot: LotDraft;
  form: ReturnType<typeof cardForm>;
  today: string;
  /** The item, with the number of the date after the first. */
  label: string;
  suggestedDays: number | null;
  optionalDate: boolean;
  onLot(change: Partial<LotDraft>): void;
}

/** How many pieces and how long they last: the whole of a card, or one of its dates. */
function LotChoice({ lot, form, today, label, suggestedDays, optionalDate, onLot }: LotChoiceProps) {
  const typed = typedPieces(lot.pieces);
  const valid = typed >= 1 && typed <= MAX_STOCK;
  const step = (delta: 1 | -1) => onLot({ pieces: String(valid ? typed + delta : 1) });
  /** A tap on the chosen duration takes it back: the card is then left out. */
  const choose = (days: number) => onLot({ days: lot.days === days && !lot.dateOpen ? null : days, dateOpen: false, date: "" });
  return (
    <>
      {form.pieces ? (
        <div class="putaway-pieces">
          <span class="putaway-label">Quanti</span>
          <div class="putaway-stepper">
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${label}`} disabled={!(typed > 1)} onClick={() => step(-1)}>
              −
            </button>
            <input
              class="qty-field-input putaway-pieces-input"
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              aria-label={`Quanti di ${label}`}
              value={lot.pieces}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => onLot({ pieces: e.currentTarget.value })}
            />
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${label}`} disabled={typed >= MAX_STOCK} onClick={() => step(1)}>
              +
            </button>
          </div>
        </div>
      ) : null}

      {form.dates ? (
        <div class="putaway-durations" role="group" aria-label={`Scadenza di ${label}`}>
          <span class="putaway-label">{optionalDate ? "Scade tra (facoltativo)" : "Scade tra"}</span>
          {durationChoices(suggestedDays).map(({ days, label: duration, proposed }) => {
            const chosen = lot.days === days && !lot.dateOpen;
            return (
              <button
                key={days}
                type="button"
                aria-pressed={chosen}
                class={["putaway-duration", proposed ? "is-proposed" : "", chosen ? "is-selected" : ""].filter(Boolean).join(" ")}
                onClick={() => choose(days)}
              >
                <span>{duration}</span>
                {proposed ? (
                  <span class="putaway-proposal">
                    {dueTag(addInterval(today, days, "day"), today).text.toLowerCase()}, come l'ultima volta
                  </span>
                ) : null}
              </button>
            );
          })}
          <button
            type="button"
            class={lot.dateOpen ? "putaway-duration is-selected" : "putaway-duration"}
            aria-expanded={lot.dateOpen}
            onClick={() => onLot({ dateOpen: !lot.dateOpen })}
          >
            Data…
          </button>
          {lot.dateOpen ? (
            <div class="putaway-date">
              <input type="date" aria-label={`Data di scadenza di ${label}`} value={lot.date} onInput={(e) => onLot({ date: e.currentTarget.value })} />
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * One purchase: it chooses how long it lasts or how many pieces, also for packs with different dates; the button at the
 * bottom writes every ready card at once.
 */
export function PutAwayCard({ row, today, actions, onOpen, draft, onDraft }: PutAwayCardProps) {
  const { item, boughtAt, suggestedDays } = row;
  const form = cardForm(item.track, draft.counting);
  const left = piecesLeft(item);

  const act = (action: () => void) => {
    try {
      action();
      onDraft({ error: null });
    } catch (err) {
      onDraft({ error: err instanceof DomainError ? err.message : "Operazione non riuscita." });
    }
  };
  const setLots = (lots: readonly LotDraft[]) => onDraft({ lots, error: null });
  const onLot = (index: number) => (change: Partial<LotDraft>) => setLots(draft.lots.map((lot, i) => (i === index ? { ...lot, ...change } : lot)));
  const [first, ...others] = draft.lots;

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
          {left !== null ? ` · ${stockLabel(left)}` : ""}
        </span>
      </div>

      <LotChoice lot={first!} form={form} today={today} label={item.name} suggestedDays={suggestedDays} optionalDate={form.optionalDate} onLot={onLot(0)} />
      {others.map((lot, i) => (
        <div key={i} class="putaway-lot">
          <LotChoice lot={lot} form={form} today={today} label={`${item.name}, scadenza ${i + 2}`} suggestedDays={null} optionalDate={false} onLot={onLot(i + 1)} />
          <button
            type="button"
            class="putaway-quiet"
            aria-label={`Togli la scadenza ${i + 2} di ${item.name}`}
            onClick={() => setLots(draft.lots.filter((_, at) => at !== i + 1))}
          >
            Togli
          </button>
        </div>
      ))}

      {draft.error ? (
        <p role="alert" class="error putaway-error">
          {draft.error}
        </p>
      ) : null}

      <div class="putaway-other">
        {form.dates ? (
          <button type="button" class="putaway-quiet" aria-label={`Altra scadenza di ${item.name}`} onClick={() => setLots([...draft.lots, newLot()])}>
            + Altra scadenza
          </button>
        ) : null}
        {form.choosing ? (
          <button type="button" class="putaway-quiet" onClick={() => onDraft({ counting: !draft.counting, error: null })}>
            {draft.counting ? "Non contare i pezzi" : "Conta i pezzi"}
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

/** The bar at the bottom: how many cards are ready, and the one button that puts them away. */
export function PutAwayBar({ ready, onConfirm }: { ready: number; onConfirm(): void }) {
  return (
    <div class="putaway-bar">
      <button type="button" class="consume-confirm" disabled={ready === 0} onClick={onConfirm}>
        {ready === 0 ? "Scegli le scadenze" : `Metti ${ready} in dispensa`}
      </button>
    </div>
  );
}
