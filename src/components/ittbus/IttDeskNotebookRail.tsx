/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pinned Notebook.text rail for the T-Desk Dispatch Board.
 * Reads and writes the same local notebook storage as the Notebook tool.
 */
import { useRef, useState } from 'react';
import {
  getCurrentGstStamp,
  insertTextAtRange,
  loadNotebookStorage,
  saveNotebookStorage,
  type NotebookTextStorage,
} from '../../services/notebookTextService';

function noteLabel(filename: string): string {
  const base = String(filename || '').replace(/\.txt$/i, '');
  return `/note-${base}.txt`;
}

export default function IttDeskNotebookRail() {
  const [storage, setStorage] = useState<NotebookTextStorage>(() => loadNotebookStorage());
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const notes = storage.notes || [];
  const activeNote = notes.find((n) => n.id === storage.activeNoteId) || notes[0] || null;

  const persist = (next: NotebookTextStorage) => {
    setStorage(next);
    saveNotebookStorage(next);
  };

  const selectNote = (id: string) => {
    persist({ ...storage, activeNoteId: id });
  };

  const updateContent = (content: string) => {
    if (!activeNote) return;
    const next: NotebookTextStorage = {
      ...storage,
      notes: notes.map((n) => (n.id === activeNote.id ? { ...n, content, updatedAt: Date.now() } : n)),
    };
    persist(next);
  };

  const stampNow = () => {
    if (!activeNote) return;
    const el = textareaRef.current;
    const content = activeNote.content || '';
    const start = el ? el.selectionStart ?? content.length : content.length;
    const end = el ? el.selectionEnd ?? content.length : content.length;
    const inserted = insertTextAtRange(content, start, end, getCurrentGstStamp() + ' ');
    const next: NotebookTextStorage = {
      ...storage,
      notes: notes.map((n) => (n.id === activeNote.id ? { ...n, content: inserted.text, updatedAt: Date.now() } : n)),
    };
    persist(next);
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(inserted.cursor, inserted.cursor);
      });
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 w-full rounded-lg border border-amber-500/40 bg-amber-500/10 text-[var(--theme-text)]">
      <div className="shrink-0 flex items-center justify-between gap-1.5 px-2 py-1.5 border-b border-amber-500/30">
        <span className="text-[11px] font-bold tracking-wide whitespace-nowrap">Notebook.text</span>
        {activeNote ? (
          <select
            aria-label="Notebook file"
            value={activeNote.id}
            onChange={(e) => selectNote(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[10px] text-[var(--theme-text-secondary)] border border-amber-500/30 rounded px-1 py-0.5"
          >
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                {noteLabel(n.filename)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[10px] text-[var(--theme-text-secondary)]">No notes</span>
        )}
      </div>

      {activeNote ? (
        <>
          <div className="shrink-0 px-2 pt-1 text-[10px] text-[var(--theme-text-secondary)] truncate">
            {noteLabel(activeNote.filename)}
          </div>
          <textarea
            ref={textareaRef}
            aria-label="Notebook note text"
            value={activeNote.content}
            onChange={(e) => updateContent(e.target.value)}
            spellCheck={false}
            className="flex-1 min-h-0 w-full resize-none bg-transparent px-2 py-1.5 text-[11px] leading-relaxed outline-none font-mono"
          />
        </>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
          <span className="text-[11px] text-[var(--theme-text-secondary)]">No notes</span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('dxb:open-notebook'))}
            className="px-2.5 py-1 rounded-md border border-amber-500/50 text-[11px] font-medium hover:bg-[var(--theme-hover)]"
          >
            Open Notebook
          </button>
        </div>
      )}

      <div className="shrink-0 flex items-center justify-between gap-2 px-2 py-1.5 border-t border-amber-500/30">
        <button
          type="button"
          onClick={stampNow}
          disabled={!activeNote}
          className="px-2 py-0.5 rounded-md border border-amber-500/50 text-[10px] font-semibold hover:bg-[var(--theme-hover)] disabled:opacity-50"
        >
          +GST Stamp
        </button>
        <span className="text-[10px] text-[var(--theme-text-secondary)] whitespace-nowrap">UTF-8 · Auto-ready</span>
      </div>
    </div>
  );
}
