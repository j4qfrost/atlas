// CodeMirror wiring for the studio, kept in one client-only module so CodeEditor.svelte can
// import() it lazily (CodeMirror touches `document` at import time in places).

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleComment
} from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from '@codemirror/language';
import {
  type Diagnostic as CmDiagnostic,
  lintGutter,
  lintKeymap,
  setDiagnostics
} from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorSelection, EditorState } from '@codemirror/state';
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection
} from '@codemirror/view';
import type { Diagnostic } from './types';
import { d2Completions, d2Highlight, d2Language } from './d2lang';

export { EditorView };

const theme = EditorView.theme(
  {
    '&': { backgroundColor: '#10141f', color: '#e6e9f2', fontSize: '13px' },
    '.cm-content': {
      fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace",
      caretColor: '#6ea8fe'
    },
    '.cm-scroller': { lineHeight: '1.55' },
    '.cm-gutters': {
      backgroundColor: '#0b0e16',
      color: '#5a6280',
      border: 'none',
      borderRight: '1px solid #232a3d'
    },
    '.cm-activeLine': { backgroundColor: '#161b2980' },
    '.cm-activeLineGutter': { backgroundColor: '#161b29', color: '#98a0b8' },
    '&.cm-focused .cm-cursor': { borderLeftColor: '#6ea8fe' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: '#2b3a5c !important'
    },
    '.cm-matchingBracket': { backgroundColor: '#2b3a5c', outline: '1px solid #6ea8fe60' },
    '.cm-searchMatch': { backgroundColor: '#fbbf2433' },
    '.cm-tooltip': { backgroundColor: '#161b29', border: '1px solid #232a3d', color: '#e6e9f2' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: '#2b3a5c',
      color: '#e6e9f2'
    },
    '.cm-panels': { backgroundColor: '#161b29', color: '#e6e9f2' },
    '.cm-panel input, .cm-panel button': { color: 'inherit' },
    '.cm-flash-line': { backgroundColor: '#6ea8fe33', transition: 'background-color 0.6s' }
  },
  { dark: true }
);

export interface Hooks {
  projects: () => string[];
  onDoc: (doc: string) => void;
  onCursor: (line: number) => void;
  onSave: () => void;
}

export function createState(doc: string, hooks: Hooks): EditorState {
  let lastLine = -1;
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      lintGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentUnit.of('  '),
      EditorState.tabSize.of(2),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ override: [d2Completions(hooks.projects)] }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      d2Language,
      syntaxHighlighting(d2Highlight),
      theme,
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            hooks.onSave();
            return true;
          }
        },
        { key: 'Mod-/', run: toggleComment },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) hooks.onDoc(u.state.doc.toString());
        if (u.selectionSet || u.docChanged) {
          const line = u.state.doc.lineAt(u.state.selection.main.head).number;
          if (line !== lastLine) {
            lastLine = line;
            hooks.onCursor(line);
          }
        }
      })
    ]
  });
}

export function gotoLine(view: EditorView, line: number) {
  const doc = view.state.doc;
  const l = doc.line(Math.max(1, Math.min(doc.lines, line)));
  const indent = /^\s*/.exec(l.text)?.[0].length ?? 0;
  view.dispatch({
    selection: EditorSelection.cursor(l.from + indent),
    effects: EditorView.scrollIntoView(l.from, { y: 'center' })
  });
  view.focus();
}

export function showDiagnostics(view: EditorView, diags: Diagnostic[]) {
  const doc = view.state.doc;
  const out: CmDiagnostic[] = diags.map((d) => {
    if (!d.line || d.line > doc.lines)
      return {
        from: 0,
        to: Math.min(doc.length, doc.line(1).to),
        severity: 'error',
        message: d.message
      };
    const l = doc.line(d.line);
    const from = Math.min(l.to, l.from + Math.max(0, d.col - 1));
    return { from, to: Math.max(from, l.to), severity: 'error', message: d.message };
  });
  view.dispatch(setDiagnostics(view.state, out));
}

export function insertAtCursor(view: EditorView, text: string) {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  // insert as new line(s) after the current line, matching its indentation
  const indent = /^\s*/.exec(line.text)?.[0] ?? '';
  const body = text
    .split('\n')
    .map((t) => indent + t)
    .join('\n');
  const at = line.to;
  view.dispatch({
    changes: { from: at, insert: `${line.text.trim() ? '\n' : ''}${body}` },
    selection: EditorSelection.cursor(at + (line.text.trim() ? 1 : 0) + body.length)
  });
  view.focus();
}
