// D2 for CodeMirror 6: a stream tokenizer (highlighting), keyword + project-link completion, and
// the atlas dark highlight style. Client-only — imported dynamically by the studio so SSR never
// loads CodeMirror.

import {
  type CompletionContext,
  type CompletionResult,
  snippetCompletion
} from '@codemirror/autocomplete';
import { HighlightStyle, StreamLanguage, type StreamParser } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

export const RESERVED = [
  'label',
  'shape',
  'style',
  'link',
  'icon',
  'tooltip',
  'near',
  'width',
  'height',
  'direction',
  'constraint',
  'grid-rows',
  'grid-columns',
  'grid-gap',
  'vertical-gap',
  'horizontal-gap',
  'class',
  'classes',
  'vars',
  'layers',
  'scenarios',
  'steps',
  'top',
  'left',
  'source-arrowhead',
  'target-arrowhead'
];

export const STYLE_KEYS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dash',
  'border-radius',
  'opacity',
  'shadow',
  '3d',
  'multiple',
  'double-border',
  'font',
  'font-size',
  'font-color',
  'bold',
  'italic',
  'underline',
  'text-transform',
  'animated',
  'fill-pattern'
];

export const SHAPES = [
  'rectangle',
  'square',
  'page',
  'parallelogram',
  'document',
  'cylinder',
  'queue',
  'package',
  'step',
  'callout',
  'stored_data',
  'person',
  'diamond',
  'oval',
  'circle',
  'hexagon',
  'cloud',
  'text',
  'code',
  'class',
  'sql_table',
  'image',
  'sequence_diagram',
  'c4-person'
];

const DIRECTIONS = ['up', 'down', 'left', 'right'];
const RESERVED_SET = new Set([...RESERVED, ...STYLE_KEYS]);

interface State {
  /** inside a `|lang ... |` block string */
  block: string | null;
  /** past the statement's `:` — words here are a label/value, not a key */
  value: boolean;
}

const parser: StreamParser<State> = {
  name: 'd2',
  startState: () => ({ block: null, value: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (state.block) {
      if (stream.match(state.block)) {
        state.block = null;
        return 'string';
      }
      stream.next();
      return 'string';
    }
    if (stream.sol()) state.value = false;
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === '#') {
      stream.skipToEnd();
      // `# title:` / `# caption:` are atlas metadata — highlight distinctly
      return /^#\s*(title|caption)\s*:/.test(stream.current()) ? 'meta' : 'comment';
    }
    if (ch === '"' || ch === "'") {
      stream.next();
      let esc = false;
      for (;;) {
        const c = stream.next();
        if (c == null || (c === ch && !esc)) break;
        esc = !esc && c === '\\';
      }
      return 'string';
    }
    // block strings: |md ... |, ||ts ... ||, |`md ... `|
    if (ch === '|') {
      const open = stream.match(/^\|+`?/) as RegExpMatchArray;
      stream.match(/^[a-z0-9]*/i);
      state.block = open[0].split('').reverse().join('');
      return 'string';
    }
    if (stream.match(/^(<->|->|<-|--)/)) return 'operator';
    if (stream.match(/^[{}]/)) {
      state.value = false; // a map opens/closes → next word starts a new statement
      return 'brace';
    }
    if (stream.match(/^;/)) {
      state.value = false;
      return 'punctuation';
    }
    if (stream.match(/^:/)) {
      state.value = true;
      return 'punctuation';
    }
    if (stream.match(/^\./)) return 'punctuation';
    if (stream.match(/^(repo|forgejo|github|project):[a-z0-9_-]+/)) return 'link';
    if (stream.match(/^https?:\/\/[^\s"'}]+/)) return 'link';
    if (stream.match(/^-?\d+(\.\d+)?\b/)) return 'number';
    if (stream.match(/^#[0-9a-f]{3,8}\b/i)) return 'number';
    if (stream.match(/^(true|false|null)\b/)) return 'atom';
    const word = stream.match(
      /^[^\s:;{}.#"'|<>-]+(-[^\s:;{}.#"'|<>]+)*/
    ) as RegExpMatchArray | null;
    if (word) {
      const w = word[0];
      // key position = followed by `:`/`{`/`.`; reserved keys get the keyword color
      const isKey =
        !state.value && /^\s*[:{.;]|^\s*(<->|->|<-|--)|^\s*$/.test(stream.string.slice(stream.pos));
      if (RESERVED_SET.has(w) && isKey) return 'keyword';
      if (SHAPES.includes(w) || DIRECTIONS.includes(w)) return 'atom';
      return isKey ? 'variableName' : 'content';
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '#' }, closeBrackets: { brackets: ['{', '"', "'"] } },
  tokenTable: {
    meta: t.meta,
    link: t.link,
    brace: t.brace,
    content: t.content
  }
};

export const d2Language = StreamLanguage.define(parser);

/** atlas palette (app.css tokens resolved — CodeMirror needs concrete colors). */
export const d2Highlight = HighlightStyle.define([
  { tag: t.comment, color: '#6b7390', fontStyle: 'italic' },
  { tag: t.meta, color: '#c4a7ff' },
  { tag: t.keyword, color: '#6ea8fe' },
  { tag: t.variableName, color: '#e6e9f2', fontWeight: '600' },
  { tag: t.content, color: '#c8cede' },
  { tag: t.string, color: '#a5e3b0' },
  { tag: t.number, color: '#fbbf24' },
  { tag: t.atom, color: '#f0a3c8' },
  { tag: t.operator, color: '#f87171', fontWeight: '600' },
  { tag: t.link, color: '#7dd3fc', textDecoration: 'underline' },
  { tag: t.brace, color: '#98a0b8' },
  { tag: t.punctuation, color: '#98a0b8' }
]);

const SNIPPETS = [
  snippetCompletion('${name}: ${label} {\n\tshape: ${rectangle}\n}', {
    label: 'node',
    detail: 'shape block',
    type: 'text'
  }),
  snippetCompletion('${a} -> ${b}: ${label}', { label: 'edge', detail: 'a -> b', type: 'text' }),
  snippetCompletion('${name}: ${Label} {\n\t${}\n}', {
    label: 'container',
    detail: 'group',
    type: 'text'
  }),
  snippetCompletion('style.stroke-dash: 3', {
    label: 'planned',
    detail: 'dashed (not built yet)',
    type: 'text'
  }),
  snippetCompletion('vars: {\n\td2-config: {\n\t\tlayout-engine: ${elk}\n\t}\n}', {
    label: 'layout-engine',
    detail: 'dagre | elk',
    type: 'text'
  }),
  snippetCompletion('# title: ${title}\n# caption: ${caption}', {
    label: 'meta',
    detail: '# title / # caption',
    type: 'text'
  })
];

/** Completion source; `projects` = slugs for `link: repo:<project>`. */
export function d2Completions(projects: () => string[]) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);

    const link = /\blink\s*:\s*(repo|forgejo|github|project):([a-z0-9_-]*)$/.exec(before);
    if (link) {
      return {
        from: ctx.pos - link[2].length,
        options: projects().map((p) => ({ label: p, type: 'variable', detail: link[1] })),
        validFor: /^[a-z0-9_-]*$/
      };
    }
    const linkKind = /\blink\s*:\s*([a-z]*)$/.exec(before);
    if (linkKind) {
      return {
        from: ctx.pos - linkKind[1].length,
        options: ['repo:', 'forgejo:', 'github:', 'project:'].map((k) => ({
          label: k,
          type: 'keyword',
          detail: k === 'repo:' ? 'GitHub if present, else Forgejo' : undefined
        }))
      };
    }
    const shape = /\bshape\s*:\s*([a-z_0-9-]*)$/.exec(before);
    if (shape)
      return {
        from: ctx.pos - shape[1].length,
        options: SHAPES.map((s) => ({ label: s, type: 'enum' }))
      };
    const dir = /\bdirection\s*:\s*([a-z]*)$/.exec(before);
    if (dir)
      return {
        from: ctx.pos - dir[1].length,
        options: DIRECTIONS.map((s) => ({ label: s, type: 'enum' }))
      };
    const style = /\bstyle\.([a-z0-9-]*)$/.exec(before);
    if (style)
      return {
        from: ctx.pos - style[1].length,
        options: STYLE_KEYS.map((s) => ({ label: s, type: 'property' }))
      };

    const word = ctx.matchBefore(/[a-z][a-z0-9-]*/);
    if (!word && !ctx.explicit) return null;
    // only offer keys at the start of a statement (or after `{` / `;`)
    const head = before.slice(0, word ? word.from - line.from : before.length);
    if (!/(^|[{;])\s*$/.test(head) && !ctx.explicit) return null;
    return {
      from: word ? word.from : ctx.pos,
      options: [
        ...RESERVED.map((k) => ({ label: k, type: 'keyword', apply: `${k}: ` })),
        ...SNIPPETS
      ],
      validFor: /^[a-z0-9-]*$/
    };
  };
}
