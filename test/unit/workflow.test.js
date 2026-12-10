import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppealWorkflow, TRANSITIONS } from '../../core/AppealWorkflow.js';
import { STATUSES } from '../../core/constants.js';

const ACTORS = ['moderator', 'executor', 'admin', 'system'];

// Ожидаемая матрица — ровно то, что описано в постановлении (6.2).
const ALLOWED = new Set([
  'new>in_work>moderator',
  'new>rejected>moderator',
  'new>info_requested>moderator',
  'info_requested>new>system',
  'info_requested>in_work>system',
  'info_requested>forwarded>system',
  'in_work>info_requested>executor',
  'in_work>answer_preparing>executor',
  'in_work>forwarded>executor',
  'in_work>forwarded>admin',
  'in_work>forwarded>system',
  'forwarded>in_work>executor',
  'answer_preparing>in_work>moderator',
  'answer_preparing>approved>moderator',
  'answer_preparing>forwarded>system',
  'approved>answered>system',
  'answered>closed>system',
]);

describe('AppealWorkflow: полная матрица переходов 9×9', () => {
  it('все 324 комбинации «из × в × актор» совпадают с постановлением', () => {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        for (const actor of ACTORS) {
          const key = `${from}>${to}>${actor}`;
          assert.equal(AppealWorkflow.can(from, to, actor), ALLOWED.has(key), key);
        }
      }
    }
  });

  it('в матрице ровно 15 разрешённых пар переходов, каждый — из девяти статусов', () => {
    const pairs = AppealWorkflow.matrix();
    assert.equal(pairs.length, 15);
    for (const pair of pairs) {
      assert.ok(STATUSES.includes(pair.from));
      assert.ok(STATUSES.includes(pair.to));
      assert.ok(pair.actors.length > 0);
    }
  });

  it('неизвестные статусы не проходят', () => {
    assert.equal(AppealWorkflow.can('new', 'archived', 'moderator'), false);
    assert.equal(AppealWorkflow.can('archived', 'new', 'moderator'), false);
  });

  it('technical approved никогда не ставится пользователем', () => {
    for (const actor of ['moderator', 'executor', 'admin']) {
      assert.equal(AppealWorkflow.can('answer_preparing', 'approved', actor), Boolean(TRANSITIONS.answer_preparing?.approved?.includes(actor)));
    }
    assert.equal(AppealWorkflow.can('answer_preparing', 'approved', 'moderator'), true);
    assert.equal(AppealWorkflow.can('approved', 'answered', 'moderator'), false);
    assert.equal(AppealWorkflow.can('approved', 'answered', 'system'), true);
  });

  it('nextFor показывает роли только допустимые кнопки', () => {
    assert.deepEqual(AppealWorkflow.nextFor('new', 'moderator').map((x) => x.to),
      ['in_work', 'rejected', 'info_requested']);
    assert.deepEqual(AppealWorkflow.nextFor('in_work', 'admin').map((x) => x.to), ['forwarded']);
    assert.deepEqual(AppealWorkflow.nextFor('closed', 'moderator'), []);
  });
});
