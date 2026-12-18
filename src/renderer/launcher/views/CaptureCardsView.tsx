// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards' page: a card for each capture just taken, the newest
// by the corner. A card drags out as the capture's file, into any app; its
// buttons copy it, save it, open it in Mark Up Image or pin it over other
// windows, and its menu has the rest. Once the person clicks a card the
// window has the keys: Tab and ⇧Tab move between cards, and each card's
// keys are the core's (⌘C, ⌘S, ⌘E, Esc and the rest). Which card the keys
// reach, and what every key and button does, is decided by the core; this
// only shows the cards and says what was done to them. A card sent to a
// tool or a recipe stays, and says where it went in place of its buttons
// while nothing is on it.
import { useEffect, useRef, useState } from 'react';

import { CARD_KEYS } from 'offlane-core/shared/capture/card';
import {
  ACTION_TITLES,
  CARD_BUTTONS,
  type CardView,
  type CardsView,
  cardName,
  keyNameOf,
} from '../../../shared/capture/cardScreen';
import { Ellipsis, X } from '../../components/icons';
import { ActionButton, Note, keysOf, menuAct } from './captureParts';

function Card({
  card,
  windowKeys,
  cardRef,
}: {
  card: CardView;
  /** Whether the cards' window has the keys. */
  windowKeys: boolean;
  /** Given the card's element, and null as it goes. */
  cardRef: (element: HTMLDivElement | null) => void;
}) {
  const act = window.launcher.captureAct;
  const pointer = (on: boolean) => {
    act({ do: 'over', on });
    act({ do: 'hold', id: card.id, on, by: 'pointer' });
  };
  return (
    <div
      ref={cardRef}
      role="group"
      aria-label={cardName(card)}
      aria-current={card.keys || undefined}
      // VoiceOver can move the focus onto a card, or into it, as it reads:
      // while the focus is there, the card stays, as for the pointer. But
      // while the window has the keys, only the card they are on is held by
      // the focus: the core keeps the keys where Tab put them, so a card
      // clicked then would be held by a focus the keys never reach, for as
      // long as the window has them. The pointer's hold covers the click.
      tabIndex={-1}
      onFocus={() => {
        if (windowKeys && !card.keys) return;
        act({ do: 'hold', id: card.id, on: true, by: 'focus' });
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        act({ do: 'hold', id: card.id, on: false, by: 'focus' });
      }}
      draggable
      onDragStart={(event) => {
        // A drag of the file itself, which main begins.
        event.preventDefault();
        act({ do: 'drag', id: card.id });
      }}
      onMouseEnter={() => pointer(true)}
      onMouseLeave={() => pointer(false)}
      onContextMenu={(event) => {
        event.preventDefault();
        act({ do: 'menu', id: card.id });
      }}
      className={`group relative outline-none h-launcher-capture-card-tall w-launcher-capture-card shrink-0 overflow-hidden rounded-launcher-capture-css squircle bg-launcher-tint shadow-launcher-capture motion-safe:animate-fade-in ${card.keys ? 'ring-2 ring-launcher-focus' : ''}`}
    >
      {card.picture && (
        <img
          src={card.picture}
          alt=""
          draggable={false}
          className="size-full object-contain"
        />
      )}
      <ActionButton
        title={ACTION_TITLES.close}
        label={`${ACTION_TITLES.close} ${card.label}`}
        keys={keysOf(CARD_KEYS, 'close')}
        onPress={() => act({ do: 'act', id: card.id, action: 'close' })}
        className={`absolute top-1 right-1 ${card.held || card.keys ? '' : 'opacity-0'} group-hover:opacity-100 focus-visible:opacity-100`}
      >
        <X aria-hidden size={12} />
      </ActionButton>
      {card.sent.length > 0 && (
        // Read as part of the card's name, so not again on its own.
        <div
          aria-hidden
          className={`absolute inset-x-0 bottom-0 flex flex-col bg-launcher-tint px-2 py-1 text-center text-launcher-caption text-launcher-ink ${card.held || card.keys ? 'opacity-0' : ''} group-focus-within:opacity-0 group-hover:opacity-0`}
        >
          {card.sent.map((line) => (
            <span key={line} className="truncate">
              {line}
            </span>
          ))}
        </div>
      )}
      <div
        className={`absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 ${card.held || card.keys ? '' : 'opacity-0'} group-hover:opacity-100 focus-within:opacity-100`}
      >
        {CARD_BUTTONS.map((action) => (
          <ActionButton
            key={action}
            title={ACTION_TITLES[action]}
            label={ACTION_TITLES[action]}
            keys={keysOf(CARD_KEYS, action)}
            onPress={() => act({ do: 'act', id: card.id, action })}
            action={action}
          />
        ))}
        <ActionButton
          title="More"
          label={`More for ${card.label}`}
          onPress={(event) => act(menuAct(card.id, event))}
        >
          <Ellipsis aria-hidden size={14} />
        </ActionButton>
      </div>
      {card.note && <Note note={card.note} />}
    </div>
  );
}

export function CaptureCardsView() {
  const [view, setView] = useState<CardsView | null>(null);

  useEffect(() => window.launcher.onCaptureCards(setView), []);

  // With the keys, Tab moves between cards and each key goes to the card
  // they reach, as the core decides.
  const keysCard = view?.cards.find((card) => card.keys) ?? null;
  useEffect(() => {
    if (!view?.focused) return;
    const onKey = (event: KeyboardEvent) => {
      const act = window.launcher.captureAct;
      if (event.key === 'Tab') {
        event.preventDefault();
        act({ do: 'tab', back: event.shiftKey });
        return;
      }
      const key = keyNameOf(event);
      if (!key || !keysCard) return;
      event.preventDefault();
      act({ do: 'key', id: keysCard.id, key });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view?.focused, keysCard]);

  // The focus follows the keys from card to card, as Tab, ⇧Tab and the
  // arrows move them, so the focus's hold is always on the card the keys
  // are on: left where a click put it, it would hold that card for good.
  // As the keys leave the cards, the card with the focus lets go of it,
  // and its hold ends.
  const elements = useRef(new Map<string, HTMLDivElement>());
  const hadKeys = useRef(false);
  const focused = view?.focused === true;
  const keysId = keysCard?.id ?? null;
  useEffect(() => {
    const had = hadKeys.current;
    hadKeys.current = focused;
    const active = document.activeElement;
    const holding = [...elements.current.values()].find((element) =>
      element.contains(active),
    );
    if (focused && keysId !== null) {
      const element = elements.current.get(keysId);
      // Already in it, on one of its buttons: left there.
      if (element && element !== holding)
        element.focus({ preventScroll: true });
      return;
    }
    if (had && !focused && holding && active instanceof HTMLElement) {
      active.blur();
    }
  }, [focused, keysId]);
  const cardRef = (id: string) => (element: HTMLDivElement | null) => {
    if (element) elements.current.set(id, element);
    else elements.current.delete(id);
  };

  if (!view) return null;
  return (
    <div className="flex h-full flex-col items-center justify-end gap-launcher-capture-gap p-launcher-capture-pad">
      <div role="list" aria-label="Captures" className="contents">
        {view.cards.map((card) => (
          <div key={card.id} role="listitem" className="contents">
            <Card
              card={card}
              windowKeys={view.focused}
              cardRef={cardRef(card.id)}
            />
          </div>
        ))}
      </div>
      {view.note && (
        <div className="relative h-launcher-capture-note w-launcher-capture-card shrink-0 overflow-hidden rounded-launcher-capture-css squircle bg-launcher-tint shadow-launcher-capture">
          <Note note={view.note} />
        </div>
      )}
    </div>
  );
}
