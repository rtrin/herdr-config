// Bounded lexical coloring, not a parser: never executes source or interprets HTML.
const KEYWORDS = new Set('as async await break case catch class const continue debugger default defer delete do else enum export extends finally for from func function go if implements import in instanceof interface let map new of package private protected public range readonly return select static struct super switch throw try type typeof var void while yield'.split(' '));
const CONSTANTS = new Set(['true', 'false', 'null', 'undefined', 'nil', 'NaN', 'Infinity']);

export function tokens(text, initial = '') {
  const spans = [];
  let at = 0, state = initial;
  const push = (end, kind) => { spans.push({ text: text.slice(at, end), kind }); at = end; };
  while (at < text.length) {
    if (state === 'comment') {
      const end = text.indexOf('*/', at);
      push(end < 0 ? text.length : end + 2, 'comment');
      if (end >= 0) state = '';
      continue;
    }
    if (state === '`') {
      let end = at;
      while (end < text.length && text[end] !== '`') { if (text[end] === '\\') end++; end++; }
      const closed = end < text.length;
      push(Math.min(text.length, end + Number(closed)), 'string');
      if (closed) state = '';
      continue;
    }
    const rest = text.slice(at);
    if (rest.startsWith('//') || rest.startsWith('#')) { push(text.length, 'comment'); continue; }
    if (rest.startsWith('/*')) { push(at + 2, 'comment'); state = 'comment'; continue; }
    if (/^["'`]/.test(rest)) {
      const quote = rest[0];
      let end = at + 1;
      while (end < text.length && text[end] !== quote) { if (text[end] === '\\') end++; end++; }
      const closed = end < text.length;
      push(Math.min(text.length, end + Number(closed)), 'string');
      if (!closed && quote === '`') state = '`';
      continue;
    }
    const number = /^(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(rest);
    if (number) { push(at + number[0].length, 'number'); continue; }
    const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(rest)?.[0];
    if (word) {
      const tail = rest.slice(word.length);
      const kind = KEYWORDS.has(word) ? 'keyword' : CONSTANTS.has(word) ? 'constant' : /^[A-Z]/.test(word) ? 'type' : /^\s*\(/.test(tail) ? 'function' : '';
      push(at + word.length, kind);
      continue;
    }
    const plain = /^(?:\s+|[^\s\p{L}\p{N}_$"'`/#]+)/u.exec(rest)?.[0] ?? rest[0];
    push(at + plain.length, '');
  }
  return { spans, state };
}

export function colorRows(rows) {
  let old = '', next = '';
  return rows.map(row => {
    if (row.kind === '@') { old = next = ''; return row; }
    if (!['+', '-', ' '].includes(row.kind)) return row;
    const result = tokens(row.text, row.kind === '-' ? old : next);
    if (row.kind !== '+') old = result.state;
    if (row.kind !== '-') next = result.state;
    return { ...row, spans: result.spans };
  });
}
