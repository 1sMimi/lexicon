import { useEffect, useId, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Word } from './db';
import { changeMeaningSelection, dictionaryMeanings, excludedMeanings, excludedMeaningsKey, type MeaningItem } from './study-meaning';

export default function MeaningSelection({word, onMessage}: {word: Word; onMessage: (message: string)=>void}) {
  const key = excludedMeaningsKey(word.id);
  const setting = useLiveQuery(() => db.settings.get(key), [key]);
  const items = dictionaryMeanings(word.translation, word.definition);
  const hidden = excludedMeanings(setting?.value);
  const language = word.translation ? 'zh' : 'en';
  const groups = new Map<string, MeaningItem[]>();
  for (const item of items) {
    const group = groups.get(item.prefix);
    if (group) group.push(item);
    else groups.set(item.prefix, [item]);
  }
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const taps = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const listId = useId();

  useEffect(() => {
    const pending = taps.current;
    return () => { pending.forEach(clearTimeout); pending.clear(); };
  }, [key]);

  async function toggle(ids: string[]) {
    try {
      const saved = await db.transaction('rw', db.settings, async () => {
        const current = excludedMeanings((await db.settings.get(key))?.value);
        const next = changeMeaningSelection(items, current, ids, !ids.every(id => current.has(id)));
        if (!next) return false;
        await db.settings.put({id: key, value: JSON.stringify([...next])});
        return true;
      });
      onMessage(saved ? '' : 'Keep at least one meaning in study.');
    } catch {
      onMessage('Could not save the study selection.');
    }
  }

  function expand(prefix: string) {
    const timer = taps.current.get(prefix);
    if (timer !== undefined) clearTimeout(timer);
    taps.current.delete(prefix);
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(prefix)) next.delete(prefix); else next.add(prefix);
      return next;
    });
  }

  function tapGroup(prefix: string, group: MeaningItem[], keyboard: boolean) {
    const ids = group.map(item => item.id);
    if (group.length === 1 || keyboard) { void toggle(ids); return; }
    if (taps.current.has(prefix)) { expand(prefix); return; }
    // Defer the write so a second tap only opens the details.
    taps.current.set(prefix, setTimeout(() => {
      taps.current.delete(prefix);
      void toggle(ids);
    }, 320));
  }

  if (items.length < 2) return <p className="definition" lang={language}>{items[0] ? [items[0].prefix, items[0].text].filter(Boolean).join(' ') : 'Definition unavailable.'}</p>;
  return <section className="meaning-selection" aria-label="Dictionary meanings">
    <ul className="meaning-items" lang={language}>
      {[...groups].map(([prefix, group], index) => {
        const allExcluded = group.every(item => hidden.has(item.id));
        const open = expanded.has(prefix);
        const canExpand = group.length > 1;
        const detailsId = `${listId}-${index}`;
        const label = canExpand ? prefix || 'Ungrouped meanings' : [prefix, group[0].text].filter(Boolean).join(' ');
        return <li key={prefix}>
          <div className="meaning-item">
            <button type="button" className="meaning-toggle" aria-label={`${allExcluded ? 'Restore' : 'Exclude'} ${label}`}
              onClick={event => tapGroup(prefix, group, event.detail === 0)}>{allExcluded ? '↶' : '•'}</button>
            <span className="meaning-text meaning-summary">
              {prefix && <small>{prefix} </small>}
              {group.map((item, position) => <span key={item.id}>{position > 0 && '；'}<span className={hidden.has(item.id) ? 'excluded' : undefined}>{item.text}</span></span>)}
            </span>
            {canExpand && <button type="button" className="meaning-toggle meaning-expand" aria-controls={detailsId} aria-expanded={open}
              aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} onClick={() => expand(prefix)}>{open ? '⌄' : '›'}</button>}
          </div>
          {canExpand && <ul id={detailsId} className="meaning-items meaning-details" hidden={!open}>
            {open && group.map(item => {
              const excluded = hidden.has(item.id);
              return <li key={item.id} className="meaning-item">
                <button type="button" className="meaning-toggle" aria-label={`${excluded ? 'Restore' : 'Exclude'} ${item.text}`}
                  onClick={() => void toggle([item.id])}>{excluded ? '↶' : '•'}</button>
                <span className={excluded ? 'meaning-text excluded' : 'meaning-text'}>{item.text}</span>
              </li>;
            })}
          </ul>}
        </li>;
      })}
    </ul>
    <p className="muted">Tap the dot to exclude a group. Double-tap or open the arrow to choose individual meanings.</p>
  </section>;
}
