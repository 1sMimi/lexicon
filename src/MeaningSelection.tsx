import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Word } from './db';
import { changeMeaningSelection, dictionaryMeanings, excludedMeanings, excludedMeaningsKey } from './study-meaning';

export default function MeaningSelection({word, onMessage}: {word: Word; onMessage: (message: string)=>void}) {
  const key = excludedMeaningsKey(word.id);
  const setting = useLiveQuery(() => db.settings.get(key), [key]);
  const items = dictionaryMeanings(word.translation, word.definition);
  const hidden = excludedMeanings(setting?.value);
  const language = word.translation ? 'zh' : 'en';

  async function toggle(id: string, exclude: boolean) {
    try {
      const saved = await db.transaction('rw', db.settings, async () => {
        const current = excludedMeanings((await db.settings.get(key))?.value);
        const next = changeMeaningSelection(items, current, id, exclude);
        if (!next) return false;
        await db.settings.put({id: key, value: JSON.stringify([...next])});
        return true;
      });
      onMessage(saved ? '' : 'Keep at least one meaning in study.');
    } catch {
      onMessage('Could not save the study selection.');
    }
  }

  if (items.length < 2) return <p className="definition" lang={language}>{items[0] ? [items[0].prefix, items[0].text].filter(Boolean).join(' ') : 'Definition unavailable.'}</p>;
  return <section className="meaning-selection" aria-label="Dictionary meanings">
    <ul className="meaning-items" lang={language}>
      {items.map(item => {
        const excluded = hidden.has(item.id);
        const text = [item.prefix, item.text].filter(Boolean).join(' ');
        return <li key={item.id} className="meaning-item">
          <button type="button" className="meaning-toggle" aria-label={`${excluded ? 'Restore' : 'Exclude'} ${text}`}
            onClick={() => void toggle(item.id, !excluded)}><span aria-hidden="true">{excluded ? '↶' : '•'}</span></button>
          <span className={excluded ? 'meaning-text excluded' : 'meaning-text'}>{text}</span>
        </li>;
      })}
    </ul>
    <p className="muted">Tap the dot to exclude a meaning. Tap the arrow to restore it.</p>
  </section>;
}
