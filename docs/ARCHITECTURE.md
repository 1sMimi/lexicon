# Architecture and acceptance
React + TypeScript + Vite, Dexie IndexedDB, ts-fsrs. Hash routing for static hosting. Static ECDICT dictionary resources separate from private user tables. Word identity is normalized exact spelling, not heuristic stemming; senses and morphology remain source fields. Wordbook membership references global word IDs.

Modules: db.ts (schema and operations), Library.tsx/Study.tsx (P0), Reader.tsx (documents), Insights.tsx (analytics/journal), App.tsx (shell/settings). Local writes are atomic; review event IDs are unique. Backup merge must validate before transaction and never overwrite existing user records silently.

Contracts: Word {id,word,phonetic,translation,definition,pos,exchange,frequency,tags}; Wordbook {id,name,wordIds,source}; UserState {id,status,bookmarked,updatedAt}; Note {id,text,updatedAt}; statuses unassessed/known/unknown/learning/reviewing/mastered. Tables exposed via db. All modules use useLiveQuery.

Acceptance: real source data in four books; cross-book state sharing; persisted notes; spelling and real FSRS due dates; reader import/query/progress; true statistics and editable journal; validated non-destructive backup; production offline navigation; responsive browser QA. Cloud sync and deployment require actual provider configuration and must never be represented as active without it.

## V4 incremental study session
A browser-local draft per study scope stores the event counter, pending recall IDs, first-answer evidence and completed IDs. An eligible recall takes priority over another introduction; an exhausted introduction queue drains pending recall. Only the final rating commits to the existing long-term scheduler. Old FSRS records retain their IDs. Cross-device session restore requires a separate sync extension.

## V4 local workflow additions
Quick Assessment reads unassessed entries from the chosen installed wordbook, writes the existing shared state, and never creates cards or review events. A saved assessment scope and cursor can resume at any time. Reader search and bookmarks use chapter IDs and UTF-16 offsets into immutable imported text; scroll pixels are derived on navigation and not used as bookmark identity. Reader bookmarks remain device-local but are included in JSON backup through settings. Keyboard shortcuts are scoped to the visible Study stage and ignore editable controls, dialogs, and modified keys. Acceptance checks cover persistence, no new FSRS event on assessment, and restoration after viewport/font changes.

## Daily reminder
Use one local IndexedDB preference for the enabled flag, local time and selected weekdays. Today shows the reminder at or after the configured time and remembers same-day dismissal across reloads. No platform notification permission or background scheduling is required. Test disabled, weekday mismatch, before/after time, persistence and daily dismissal.

## Installed app updates
Workbox keeps the active version until a new precache is ready. The app checks for updates on foreground and reconnect and shows an explicit reload button for a waiting worker. Applying an update swaps the cached app shell without modifying IndexedDB. Verify the published wordbook order in a fresh browser and verify the update prompt in an already-controlled tab. Users on the older build without a prompt can close all Lexicon tabs and app windows once, then reopen.

## Hosted Firebase sync
Firebase Auth owns login and UID. The existing SyncProvider contract remains the data boundary, with Firestore documents under `/users/{uid}/lexiconRecords/{id}`. Server timestamps order incremental pulls and Firestore transactions check the acknowledged record version before writes. Rules enforce UID ownership, version progression, immutable review history, and deny deletion. Browser-local data is bound to the first cloud identity; a different account must use a separate browser profile. No app secrets are embedded. The host can supply the Firebase public Web App configuration at build time. Acceptance requires Firebase rules deployed in a user-owned project, actual email/GitHub sign-ins and two-device replication before activation is claimed.

Study keeps the previous displayed word within the current session. Its reference view preserves the active question and records no review event. Verify that returning from the reference view restores a typed answer and that the last word remains accessible after the queue ends. Library rows preserve dictionary line breaks and grow with the definition in both selection modes.

A manual mastery decision in Study can be undone from the previous-word view during the same session. Restore the prior status through the shared word-state write path and remove that word from the session's completed list. The undo does not change FSRS cards or review logs.

Netlify serves a script policy that allows the app's own code, WebAssembly, and local or blob-backed workers. Inline scripts are blocked, including the injected Netlify badge, which can cover mobile navigation. Validate the public page and navigation after deployment.

Dictionary details and the new-word recognition card share the meaning selector. A separate tap target before each gloss toggles its exclusion. The saved selection flows into the existing spelling and review prompts, and the final retained gloss cannot be excluded.

Study routes resolve to a per-wordbook learning queue or a separate due-review queue. A bare Study route resumes the last opened queue. The draft preserves the current introduction, shuffle order and reinforcement card on the device. Shuffling applies only to new words, after the current card. Inline notes use the existing per-word notes table and sync path. Reinforcement uses dictionary pronunciation and forms, plus sentences already saved from the reader when available.
