import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compose, goalBuilder, orchestrator, snippets, parseWorktrees } from './prompts.js';

test('goal builder preserves requirements and resolves impossible length constraints explicitly', () => {
  const result = compose('goal', 'Add $& and $` literally', 'Review with @luna; do not push.');
  assert.ok(result.includes('FEATURE REQUEST:\nAdd $& and $` literally'));
  assert.ok(result.endsWith('WORKFLOW:\nReview with @luna; do not push.'));
  for (const phrase of ['## Feature', '## Goal', '## Workflow', '4000', 'Do not execute', 'credentials', 'unrelated user changes', 'mocked/synthetic', 'in full', 'incompatibility']) {
    assert.ok(result.includes(phrase), phrase);
  }
  assert.equal(compose('goal'), goalBuilder);
});

test('orchestration uses installed roles, project checks, bounded risk lanes and approval gates', () => {
  const result = compose('orchestrator', 'Add task reminders');
  assert.ok(result.includes('Feature request:\nAdd task reminders'));
  for (const phrase of ['agentic-workflow', 'code-explorer', 'planner', 'implementer', 'quick-implementer',
    'code-reviewer', 'verifier', 'Small:', 'Normal:', 'High', 'human plan approval', '.opencode/agentic.json',
    'two repair rounds', 'Do not commit, merge, or push', 'screenshot', 'Idle does not mean']) assert.ok(result.includes(phrase), phrase);
  assert.equal(result.includes('@luna'), false);
  assert.ok(orchestrator.length < 3500, 'workflow leaves room for an actual goal');
});

test('priority/readability are preserved and design guidance supports necessary extensions', () => {
  assert.equal(compose('priority'), 'really concretely and simply, give me one outstanding item at a time in rough priority order.');
  assert.equal(compose('readable'), 'make sure code is clean and human readable and also give me use case scenarios this fixes');
  assert.ok(compose('design').includes('Reuse established components'));
  assert.equal(compose('design').includes('Never create create new elements.'), false);
  assert.equal(Object.keys(snippets).length, 3);
});

test('worktree parser handles spaces, detached heads, bare and stale checkouts', () => {
  const text = 'worktree /repo with spaces\nHEAD abc\nbranch refs/heads/main\n\nworktree /linked\nHEAD def\ndetached\n\nworktree /bare\nbare\n\nworktree /gone\nprunable gitdir missing\n';
  assert.deepEqual(parseWorktrees(text), [{ path: '/repo with spaces', branch: 'main' }, { path: '/linked', branch: 'detached HEAD' }]);
  assert.deepEqual(parseWorktrees(text.replaceAll('\n', '\r\n')), parseWorktrees(text));
  assert.deepEqual(parseWorktrees(''), []);
});
