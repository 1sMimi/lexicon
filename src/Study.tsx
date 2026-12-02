import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams, Link } from 'react-router-dom';
import { db, reviewWord, setStatus, setBookmark, type WordStatus } from './db';
import { dictionaryMeanings, excludedMeanings, excludedMeaningsKey, readStudyMeaning, studyClue, studyMeaningKey } from './study-meaning';
import { pronounce } from './WordDetail';
import MeaningSelection from './MeaningSelection';
import StudyNote from './StudyNote';
import StudyReinforcement from './StudyReinforcement';
import { currentWordbook, currentWordbookKey } from './wordbook-order';
import { deferRecall, emptyDraft, finishTask, nextRecall, shuffledRank, type StudyDraft } from './study-session';

type StudyScope = {bookId: string | null; reviewOnly: boolean};
type StudyQuestion = {
  key: string; phase: 'recognize' | 'spell' | 'feedback'; answer: string; correct: boolean;
  firstCorrect: boolean | null; type: 'spelling' | 'meaning'; choices: string[];
};

function readLocal<T>(key: string): T | undefined {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined; }
  catch { return undefined; }
}

export default function Study() {
  const [params] = useSearchParams();
  const defaults = useLiveQuery(async () => {
    const [books, chosen] = await Promise.all([db.wordbooks.toArray(), db.settings.get(currentWordbookKey)]);
    return currentWordbook(books, chosen?.value)?.id ?? null;
  });
  const explicitBook = params.get('book');
  const explicitReview = params.get('mode') === 'review';
  const stored = readLocal<StudyScope>('lexicon-active-study');
  const scope = explicitBook || explicitReview
    ? {bookId: explicitBook, reviewOnly: explicitReview}
    : stored ?? {bookId: defaults ?? null, reviewOnly: false};
  const waiting = !stored && !explicitBook && !explicitReview && defaults === undefined;
  useEffect(() => {
    if (waiting) return;
    try { localStorage.setItem('lexicon-active-study', JSON.stringify(scope)); }
    catch { /* The explicit route still works when storage is unavailable. */ }
  }, [scope.bookId, scope.reviewOnly, waiting]);
  if (waiting) return <p className="empty">Opening your study queue…</p>;
  return <StudySession key={`${scope.reviewOnly}:${scope.bookId}`} {...scope} />;
}

function StudySession({bookId, reviewOnly}: {bookId: string | null; reviewOnly: boolean}) {
  const scope = `${reviewOnly ? 'review' : 'learn'}:${bookId ?? 'all'}`;
  const day = new Date().toLocaleDateString('en-CA');
  const storageKey = `lexicon-study:${scope}`;
  const [draft, setDraft] = useState<StudyDraft>(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null'); return saved?.draft ? {...saved.draft, completed: saved.day === day ? saved.draft.completed : []} : emptyDraft(); } catch { return emptyDraft(); }
  });
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify({draft, day})); } catch { setError('Session could not be saved on this device.'); } }, [draft, storageKey, day]);
  const questionStorage = `${storageKey}:question`;
  const savedQuestion = useRef<StudyQuestion | undefined>(undefined);
  const [questionKey, setQuestionKey] = useState('');
  useEffect(() => { savedQuestion.current = readLocal<StudyQuestion>(questionStorage); }, [questionStorage]);
  const data = useLiveQuery(async () => ({ words: await db.words.toArray(), books: await db.wordbooks.toArray(), cards: await db.fsrs_cards.toArray(), logs: await db.review_logs.toArray(), settings: await db.settings.toArray(), states: await db.user_word_states.toArray() }));
  const completed = draft.completed; const [phase, setPhase] = useState<'recognize' | 'spell' | 'feedback'>('recognize'); const [answer, setAnswer] = useState(''); const [correct, setCorrect] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const started = useRef(Date.now()); const firstAttempt = useRef<boolean | null>(null); const [questionType, setQuestionType] = useState<'spelling' | 'meaning'>('spelling'); const [choices, setChoices] = useState<string[]>([]);
  const members = bookId ? new Set(data?.books.find(book => book.id === bookId)?.wordIds ?? []) : null;
  const cards = new Map(data?.cards.map(card => [card.id, card])); const states = new Map(data?.states.map(state => [state.id, state]));
  const candidates = data?.words.filter(word => (!members || members.has(word.id)) && !completed.includes(word.id)) ?? [];
  const due = candidates.filter(word => { const card = cards.get(word.id); return card && states.get(word.id)?.masterySource !== 'manual' && new Date(card.card.dueAt).getTime() <= Date.now(); }).sort((a, b) => new Date(cards.get(a.id)!.card.dueAt).getTime() - new Date(cards.get(b.id)!.card.dueAt).getTime());
  const fresh = candidates.filter(word => !cards.has(word.id) && !['known', 'mastered'].includes(states.get(word.id)?.status ?? '') && Boolean(word.translation || word.definition) && !draft.pending.some(task => task.id === word.id));
  const today = new Date(); today.setHours(0, 0, 0, 0); const firstReviews = new Map<string, number>(); for (const log of data?.logs ?? []) firstReviews.set(log.wordId, Math.min(firstReviews.get(log.wordId) ?? Infinity, log.reviewedAt)); const learnedToday = [...firstReviews.values()].filter(time => time >= +today).length; const dailyLimit = Number(data?.settings.find(setting => setting.id === 'dailyNew')?.value ?? 30);
  const available = draft.pending.filter(task => !['known','mastered'].includes(states.get(task.id)?.status ?? '') && !cards.has(task.id) && candidates.some(word => word.id === task.id));
  const remaining = Math.max(0, dailyLimit - learnedToday - available.length);
  const shuffleSeed = draft.shuffleSeed;
  const introduction = !reviewOnly && remaining > 0
    ? fresh.find(item => item.id === draft.introductionId) ?? (shuffleSeed === undefined ? fresh[0] :
      fresh.reduce<(typeof fresh)[number] | undefined>((best, item) => !best || shuffledRank(item.id, shuffleSeed) < shuffledRank(best.id, shuffleSeed) ? item : best, undefined))
    : undefined;
  const recall = !reviewOnly && !due.length ? nextRecall({...draft, pending: available}, Boolean(introduction)) : undefined;
  const reinforcement = fresh.find(item => item.id === draft.reinforcementId);
  const word = reinforcement ?? due[0] ?? (recall ? candidates.find(item => item.id === recall.id) : introduction);
  useEffect(() => {
    if (word && word.id === introduction?.id && draft.introductionId !== word.id) {
      setDraft(previous => ({...previous, introductionId: word.id}));
    }
  }, [word?.id, introduction?.id, draft.introductionId]);

  function continueAfterLearning(id: string) {
    const delay = Math.max(1, interval + Math.floor(Math.random() * 3) - 1);
    setDraft(previous => deferRecall({...previous, reinforcementId: undefined, introductionId: undefined}, {id}, delay));
  }
  const lastDisplayedWordId = useRef<string | undefined>(undefined);
  const [previousWordId, setPreviousWordId] = useState<string>();
  const [masteryUndo, setMasteryUndo] = useState<{id: string; status: WordStatus}>();
  const [previewError, setPreviewError] = useState('');
  const [previewStartedAt, setPreviewStartedAt] = useState<number>();
  const previousWord = data?.words.find(item => item.id === previousWordId);
  const viewingPrevious = previewStartedAt !== undefined && Boolean(previousWord);
  const queueLoaded = Boolean(data);
  useEffect(() => {
    if (!queueLoaded || lastDisplayedWordId.current === word?.id) return;
    if (lastDisplayedWordId.current) setPreviousWordId(lastDisplayedWordId.current);
    lastDisplayedWordId.current = word?.id;
  }, [queueLoaded, word?.id]);
  function returnToQueue() {
    if (previewStartedAt !== undefined) started.current += Date.now() - Math.max(previewStartedAt, started.current);
    setPreviewStartedAt(undefined);
  }
  const isReview = Boolean(word && cards.has(word.id));
  const customStudyMeaning = word ? readStudyMeaning(data?.settings.find(setting => setting.id === studyMeaningKey(word.id))?.value) : '';
  const studyMeaning = word ? studyClue(dictionaryMeanings(word.translation, word.definition), excludedMeanings(data?.settings.find(setting=>setting.id===excludedMeaningsKey(word.id))?.value), customStudyMeaning) : '';
  const interval = Number(data?.settings.find(setting => setting.id === 'recallInterval')?.value ?? 4);
  const alwaysShowNotes = Boolean(data?.settings.find(setting => setting.id === 'alwaysShowNotes')?.value);
  const note = useLiveQuery(() => word ? db.notes.get(word.id) : undefined, [word?.id]);
  const previousNote = useLiveQuery(() => viewingPrevious && previousWordId ? db.notes.get(previousWordId) : undefined, [viewingPrevious, previousWordId]);
  const activeQuestionKey = word && !reinforcement ? JSON.stringify([word.id, isReview, recall?.due, studyMeaning]) : '';
  useEffect(() => {
    if (!activeQuestionKey) return;
    const saved = savedQuestion.current;
    savedQuestion.current = undefined;
    setQuestionKey(activeQuestionKey);
    started.current = Date.now();
    if (saved?.key === activeQuestionKey) {
      setPhase(saved.phase); setAnswer(saved.answer); setCorrect(saved.correct);
      firstAttempt.current = saved.firstCorrect;
      setQuestionType(saved.type); setChoices(saved.choices);
      return;
    }
    setPhase(isReview || recall ? 'spell' : 'recognize');
    setAnswer(''); setCorrect(false); setError('');
    firstAttempt.current = recall?.firstCorrect ?? null;
    if (word) { const history = data?.logs.filter(log => log.wordId === word.id) ?? []; const spellingErrors = history.filter(log => log.questionType === 'spelling' && !log.correct).length; const meaningErrors = history.filter(log => log.questionType === 'meaning' && !log.correct).length; const alternatives = [...new Set(data?.words.filter(item => item.id !== word.id && item.translation && item.translation !== word.translation).map(item => item.translation))].sort(() => Math.random() - 0.5).slice(0, 3); const type = isReview && !studyMeaning && word.translation && alternatives.length === 3 && Math.random() < (meaningErrors + 1) / (meaningErrors + spellingErrors + 2) ? 'meaning' : 'spelling'; setQuestionType(type); setChoices([...alternatives, word.translation].sort(() => Math.random() - 0.5)); }
  }, [activeQuestionKey]);
  useEffect(() => {
    if (!activeQuestionKey || questionKey !== activeQuestionKey) return;
    try {
      const question: StudyQuestion = {key: questionKey, phase, answer, correct, firstCorrect: firstAttempt.current, type: questionType, choices};
      localStorage.setItem(questionStorage, JSON.stringify(question));
    } catch { /* The active question can still be completed. */ }
  }, [activeQuestionKey, questionKey, questionStorage, phase, answer, correct, questionType, choices]);
  async function rate(rating: 1 | 2 | 3 | 4) { if (!word || busy) return; setBusy(true); try { await reviewWord(word.id, rating, questionType, firstAttempt.current ?? correct, (recall?.responseTime ?? 0) + Date.now() - started.current); setDraft(previous => finishTask(previous, word.id)); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save review.'); } finally { setBusy(false); } }
  async function skipWithStatus(status: 'known' | 'mastered') {
    if (!word || busy) return;
    const previousStatus = states.get(word.id)?.status ?? 'unassessed';
    setBusy(true);
    try {
      await setStatus(word.id, status);
      setMasteryUndo(status === 'mastered' ? {id: word.id, status: previousStatus} : undefined);
      setDraft(previous => finishTask(previous, word.id));
    } catch {
      setError('Could not save this word.');
    } finally { setBusy(false); }
  }

  async function undoMastery() {
    if (!masteryUndo || busy) return;
    setBusy(true);
    setPreviewError('');
    try {
      await setStatus(masteryUndo.id, masteryUndo.status);
      setDraft(previous => ({...previous, completed: previous.completed.filter(id => id !== masteryUndo.id)}));
      setMasteryUndo(undefined);
      returnToQueue();
    } catch {
      setPreviewError('Could not undo mastery. Please try again.');
    } finally { setBusy(false); }
  }
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (!word || busy || viewingPrevious || reinforcement || event.repeat || event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,button,a,[contenteditable]')) return;
      if (document.querySelector('[role=dialog]')) return;
      const key = event.key.toLowerCase();
      if (key === 'p') { event.preventDefault(); if (!pronounce(word.word)) setError('Speech unavailable on this device.'); }
      if (key === 'b') { event.preventDefault(); void setBookmark(word.id, !states.get(word.id)?.bookmarked).catch(failure => setError(String(failure))); }
      if (key === ' ' && phase === 'spell' && questionType === 'spelling') {
        event.preventDefault(); firstAttempt.current ??= false; setCorrect(false); setPhase('feedback');
      }
      if (phase === 'feedback' && (correct || !recall) && (key === '1' || key === '2' || key === '3' || key === '4')) {
        event.preventDefault(); void rate(Number(key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });
  if (!data) return <p className="empty">Opening your study queue…</p>;
  return <><div className="page-heading"><h1>A word at a time.</h1><p className="muted">{due.length} due · {Math.min(remaining, fresh.length)} new remaining · {available.length} pending recall · {completed.length} completed this session</p>{!reviewOnly && <label className="row"><input type="checkbox" checked={shuffleSeed !== undefined} onChange={event => {
    const seed = event.target.checked ? crypto.getRandomValues(new Uint32Array(1))[0] : undefined;
    setDraft(previous => ({...previous, shuffleSeed: seed}));
  }}/> Shuffle new words</label>}</div>
  {viewingPrevious && previousWord ? <section className="study-sheet">
    <span className="section-label">PREVIOUS WORD</span>
    <h2 className="word-title">{previousWord.word}</h2>
    <p className="definition" lang="zh">{previousWord.translation.replaceAll('\\n', '\n') || 'Chinese definition unavailable'}</p>
    {previousWord.definition && <p className="reading-text">{previousWord.definition.replaceAll('\\n', '\n')}</p>}
    {previousNote?.text && <div className="study-notes"><span className="section-label">YOUR NOTES</span><p lang="zh">{previousNote.text}</p></div>}
    <div className="row wrap">
      {masteryUndo?.id === previousWord.id && states.get(previousWord.id)?.masterySource === 'manual' &&
        <button className="button primary" disabled={busy} onClick={() => void undoMastery()}>Undo mastered</button>}
      <button className="button" disabled={busy} onClick={returnToQueue}>Back to study</button>
    </div>
    {previewError && <p role="alert">{previewError}</p>}
  </section> : <>{previousWord && <button className="button" disabled={busy} onClick={() => { setPreviewError(''); setPreviewStartedAt(Date.now()); }}>Previous word</button>}{!word ? <section className="empty"><h2>You’re up to date.</h2><p>{learnedToday >= dailyLimit ? 'Your daily new-word target is complete. Due reviews always remain available.' : 'No eligible words in this queue. Download or select a wordbook to continue.'}</p><Link className="button" to="/library">Explore your library</Link></section> : <section className="study-sheet"><div className="row"><span className="section-label">{reinforcement ? 'REINFORCEMENT' : isReview ? 'REVIEW' : recall ? 'DELAYED RECALL' : 'NEW WORD'}{!reinforcement && ` / ${phase === 'recognize' ? 'RECOGNITION' : questionType.toUpperCase()}`}</span><span className="muted">{data.books.find(book => book.id === bookId)?.name ?? 'Your vocabulary'}</span></div>
    <StudyNote key={word.id} wordId={word.id} note={note?.text}/>
    {reinforcement ? <StudyReinforcement word={reinforcement} words={data.words} onContinue={() => continueAfterLearning(reinforcement.id)}/> : phase === 'recognize' ? <><h2 className="word-title">{word.word}</h2><div className="row wrap"><span className="muted">{word.phonetic || 'Phonetic unavailable'} · {word.pos || 'POS unavailable'}</span><button className="button" onClick={() => { if (!pronounce(word.word)) setError('Speech unavailable on this device.'); }}>Listen</button></div><MeaningSelection key={word.id} word={word} onMessage={setError}/>{customStudyMeaning && studyMeaning === customStudyMeaning && <p className="definition" lang="zh">{customStudyMeaning}</p>}{word.translation && !studyMeaning && <p className="reading-text">{word.definition?.replaceAll('\\n', '\n') || 'English definition unavailable'}</p>}{note?.text && <div className="study-notes"><span className="section-label">YOUR NOTES</span><p lang="zh">{note.text}</p></div>}<div className="row wrap"><button className="button" disabled={busy} onClick={() => void skipWithStatus('known')}>I know this word</button><button className="button" disabled={busy} onClick={() => void skipWithStatus('mastered')}>Mark as mastered</button><button className="button primary" onClick={() => setDraft(previous => ({...previous, reinforcementId: word.id}))}>I learned this</button></div></> : <><h2>{questionType === 'meaning' ? word.word : 'Recall the word.'}</h2>{questionType === 'meaning' ? <div className="meaning-options">{choices.map(choice => <button key={choice} className="button" lang="zh" disabled={phase === 'feedback'} onClick={() => { firstAttempt.current ??= choice === word.translation; setCorrect(choice === word.translation); setPhase('feedback'); }}>{choice.replaceAll('\\n', '\n')}</button>)}</div> : <p className="definition" lang="zh">{studyMeaning || word.translation?.replaceAll('\\n', '\n') || word.definition}</p>}{alwaysShowNotes && phase === 'spell' && note?.text && <div className="study-notes"><span className="section-label">YOUR NOTES</span><p lang="zh">{note.text}</p></div>}{questionType === 'spelling' && <form onSubmit={event => { event.preventDefault(); if (phase !== 'spell') return; firstAttempt.current ??= answer.trim().toLowerCase() === word.word.toLowerCase(); setCorrect(answer.trim().toLowerCase() === word.word.toLowerCase()); setPhase('feedback'); }}><label className="field">Your answer<input autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} value={answer} disabled={phase === 'feedback'} onChange={event => setAnswer(event.target.value)} placeholder="Type the English word" /></label>{phase === 'spell' && <div className="row wrap"><button className="button primary" disabled={!answer.trim()}>Check answer</button><button type="button" className="button" onClick={() => { firstAttempt.current ??= false; setCorrect(false); setPhase('feedback'); }}>Show answer</button></div>}</form>}{phase === 'feedback' && <div aria-live="polite"><p>{correct ? 'Correct.' : 'Keep practicing — the answer is:'}</p><h2 className="word-title">{word.word}</h2>{questionType === 'meaning' && <p className="definition" lang="zh">{word.translation.replaceAll('\\n', '\n')}</p>}{note?.text && <div className="study-notes"><span className="section-label">YOUR NOTES</span><p lang="zh">{note.text}</p></div>}{!correct && recall && <><p className="definition" lang="zh">{studyMeaning || word.translation || word.definition}</p><button className="button primary" onClick={() => setDraft(previous => deferRecall(previous, {id: word.id, firstCorrect: false, responseTime: (recall.responseTime ?? 0) + Date.now() - started.current}, Math.max(1, interval - 1)))}>Recall again later</button></>}{(correct || !recall) && <><p className="muted">How well did you remember? Your rating schedules the next review.</p><div className="rating-actions">{(['Again', 'Hard', 'Good', 'Easy'] as const).map((label, index) => <button key={label} className={`button ${index === 2 ? 'primary' : ''}`} disabled={busy} onClick={() => void rate((index + 1) as 1 | 2 | 3 | 4)}>{label}</button>)}</div></>}</div>}</>}
  <p role="alert">{error}</p></section>}</>}</>;
}
