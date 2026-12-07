import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokens, colorRows } from './syntax.js';

test('colors TypeScript keywords, types, calls, numbers, strings and booleans', () => {
  const source = 'const count: RefObject = useState(42, "hello", true);';
  const { spans } = tokens(source);
  assert.equal(spans.map(s => s.text).join(''), source);
  for (const [text, kind] of [['const','keyword'], ['RefObject','type'], ['useState','function'], ['42','number'], ['"hello"','string'], ['true','constant']]) {
    assert.ok(spans.some(s => s.text === text && s.kind === kind), `${text}: ${kind}`);
  }
});

test('comments and escaped strings are not recolored as keywords', () => {
  const source = '"say \\"return\\"" // return 42';
  const result = tokens(source);
  assert.equal(result.spans.map(s => s.text).join(''), source);
  assert.equal(result.spans.at(-1).kind, 'comment');
  assert.equal(result.spans.some(s => s.kind === 'keyword'), false);
});

test('multiline state is separate for old and new diff sides and resets at a hunk', () => {
  const rows = colorRows([
    { kind: '-', text: '/* old comment' }, { kind: '+', text: 'const live = 42;' },
    { kind: '-', text: 'return ignored */' }, { kind: '@', text: '@@ -10 +10 @@' },
    { kind: ' ', text: 'return true;' },
  ]);
  assert.ok(rows[1].spans.some(s => s.kind === 'keyword'));
  assert.ok(rows[2].spans.every(s => s.kind === 'comment'));
  assert.equal(rows[3].spans, undefined);
  assert.ok(rows[4].spans.some(s => s.text === 'return' && s.kind === 'keyword'));
});

test('preserves unicode, HTML-looking text, whitespace and unclosed template strings', () => {
  for (const source of ['  <script>alert("x")</script>', 'const 日本 = "世界";', '`multiline', '', '/* unfinished']) {
    assert.equal(tokens(source).spans.map(s => s.text).join(''), source);
  }
  assert.equal(tokens('`multiline').state, '`');
  assert.equal(tokens('text`;', '`').state, '');
});
