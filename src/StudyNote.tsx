import { useState } from 'react';
import { saveNote } from './db';

export default function StudyNote({wordId, note}: {wordId: string; note?: string}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  return <div className="study-note-editor">
    {editing ? <form onSubmit={async event => {
      event.preventDefault();
      setSaving(true);
      try {
        await saveNote(wordId, text);
        setEditing(false);
        setMessage('Note saved.');
      } catch {
        setMessage('Could not save the note. Try again.');
      } finally { setSaving(false); }
    }}>
      <label className="field">Personal note<textarea lang="zh" rows={3} autoFocus value={text} onChange={event => setText(event.target.value)}/></label>
      <div className="row wrap">
        <button className="button primary" disabled={saving}>Save note</button>
        <button type="button" className="button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form> : <button type="button" className="button" onClick={() => {setText(note ?? ''); setMessage(''); setEditing(true);}}>{note ? 'Edit note' : 'Add note'}</button>}
    {message && <p role="status">{message}</p>}
  </div>;
}
