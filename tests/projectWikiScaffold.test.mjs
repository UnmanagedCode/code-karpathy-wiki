// Pins what the project-wiki scaffold makes its setup worker do: ask where the
// wiki lives, and for out-of-tree delegate linking to the worktree-hooks skill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'conductor.plugin.json'), 'utf8'));
const entry = manifest.conventions.find((c) => c.slug === 'project-wiki');
const scaffold = readFileSync(path.join(ROOT, entry.scaffold.file), 'utf8');

test('asks the user to choose in-tree or out-of-tree', () => {
  assert.ok(scaffold.includes('AskUserQuestion'));
  assert.match(scaffold, /In-tree/);
  assert.match(scaffold, /Out-of-tree/);
  assert.doesNotMatch(scaffold, /relayed/);
});

test('out-of-tree: shared exclude file, append-only hooks, no architecture seed', () => {
  assert.ok(scaffold.includes('git rev-parse --git-path info/exclude'));
  assert.ok(scaffold.includes('never overwrite'));
  assert.doesNotMatch(scaffold, /architecture\//);
});

test('out-of-tree: links .wiki through the worktree-hooks skill\'s named samples', () => {
  // Invariant: out-of-tree setup delegates linking to the skill, by stable
  // label, and installs the delete hook.
  for (const needle of [
    'code-conductor:worktree-hooks',
    'create-link-from-parent',
    'delete-unlink-links',
    'post-worktree-create.sh',
    'pre-worktree-delete.sh',
    'LINKS=".wiki"',
    'Windows',
  ]) {
    assert.ok(scaffold.includes(needle), `scaffold names ${needle}`);
  }
});

test('carries no link logic of its own', () => {
  // Invariant: the skill is the single home of link and junction logic.
  assert.ok(!scaffold.includes('```'), 'no code fence');
  for (const re of [/\bln -s\b/, /mklink/, /cygpath/, /cc-linked-paths/, /recipe \d/i]) {
    assert.doesNotMatch(scaffold, re);
  }
});
