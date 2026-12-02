import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Word } from './db';
import { pronounce } from './WordDetail';

function sound(phonetic: string) {
  return phonetic.trim().normalize('NFC').replace(/^[/\[]|[/\]]$/g, '').replace(/\s+/g, ' ');
}

function oneSoundApart(left: string, right: string) {
  if (left.length < 3 || right.length < 3 || Math.abs(left.length - right.length) > 1) return false;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  let index = 0;
  while (index < short.length && short[index] === long[index]) index++;
  return short.slice(index + Number(short.length === long.length)) === long.slice(index + 1);
}

export default function StudyReinforcement({word, words, onContinue}: {word: Word; words: Word[]; onContinue: () => void}) {
  const occurrences = useLiveQuery(() => db.word_occurrences.where('wordId').equals(word.id).limit(20).toArray(), [word.id]);
  const target = sound(word.phonetic);
  const same: string[] = [];
  const similar: string[] = [];
  if (target) {
    for (const candidate of words) {
      if (candidate.id === word.id || !candidate.phonetic) continue;
      const phonetic = sound(candidate.phonetic);
      if (phonetic === target && same.length < 5) same.push(candidate.word);
      else if (phonetic !== target && similar.length < 5 && oneSoundApart(target, phonetic)) similar.push(candidate.word);
      if (same.length === 5 && similar.length === 5) break;
    }
  }
  const forms = [...new Set(word.exchange.split('/').flatMap(field => /^[pdis3rts]:.+/.test(field) ? [field.slice(2)] : []))];
  const examples = [...new Set(occurrences?.map(item => item.sentence.trim()).filter(Boolean))].slice(0, 3);

  return <div>
    <h2 className="word-title">{word.word}</h2>
    <p className="muted">{word.phonetic}</p>
    <button type="button" className="button" onClick={() => pronounce(word.word)}>Listen</button>
    {same.length > 0 && <p><strong>Same pronunciation</strong><br/>{same.join(' · ')}</p>}
    {similar.length > 0 && <p><strong>Similar pronunciation</strong><br/>{similar.join(' · ')}</p>}
    {forms.length > 0 && <p><strong>Word forms</strong><br/>{forms.join(' · ')}</p>}
    {examples.length > 0 && <><h3>Examples from your reading</h3><ul>{examples.map(example => <li key={example}>{example}</li>)}</ul></>}
    <p><a href={`https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(word.word)}`} target="_blank" rel="noreferrer">Examples in Cambridge ↗</a></p>
    <button type="button" className="button primary" onClick={onContinue}>Continue</button>
  </div>;
}
