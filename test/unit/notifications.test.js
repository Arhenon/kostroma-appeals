import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ModerationService } from '../../core/ModerationService.js';
import { AppealService } from '../../core/AppealService.js';
import { ExecutorService } from '../../core/ExecutorService.js';
import { AnswerService } from '../../core/AnswerService.js';
import { AdminService } from '../../core/AdminService.js';
import {
  makeRepo, makeNotifier, makeAudit, baseAppeal, citizen, moderator, executor, admin,
} from './helpers.js';

describe('US7-AC1: смена статуса уведомляет гражданина', () => {
  it('отклонение и одобрение создают status_changed', async () => {
    const notifier = makeNotifier();
    const repo = makeRepo({ appealById: async () => baseAppeal({ status: 'new' }) });
    const service = new ModerationService({
      repo, router: { pick: async () => null }, notifier, audit: makeAudit(),
    });
    await service.reject(moderator(), 10, 'не по теме');
    await service.approve(moderator(), 10);
    const changes = notifier.calls.filter((c) => c.kind === 'status_changed');
    assert.deepEqual(changes.map((c) => c.payload.status), ['rejected', 'in_work']);
    assert.ok(changes.every((c) => c.recipientUserId === 1));
  });
});

describe('US7-AC2: модераторам приходят new_appeal и answer_to_approve', () => {
  it('создание обращения уведомляет модераторов', async () => {
    const notifier = makeNotifier();
    const repo = makeRepo({ userById: async () => citizen() });
    const service = new AppealService({ repo, notifier, audit: makeAudit(), now: () => new Date('2026-01-01T00:00:00Z') });
    await service.create(citizen(), { description: 'текст', subcategoryId: 2 });
    assert.ok(notifier.calls.some((c) => c.kind === 'new_appeal' && c.role === 'moderator'));
  });

  it('ответ исполнителя уведомляет модераторов', async () => {
    const notifier = makeNotifier();
    const repo = makeRepo({ appealById: async () => baseAppeal({ status: 'in_work', executor_id: 3 }) });
    const service = new ExecutorService({ repo, notifier, audit: makeAudit() });
    await service.prepareAnswer(executor(), { appealId: 10, text: 'готово' });
    assert.ok(notifier.calls.some((c) => c.kind === 'answer_to_approve' && c.role === 'moderator'));
  });
});

describe('US7-AC3: исполнителю приходят assigned и answer_returned', () => {
  it('назначение уведомляет исполнителя', async () => {
    const notifier = makeNotifier();
    const repo = makeRepo({
      appealById: async () => baseAppeal({ status: 'in_work', executor_id: null }),
      userById: async () => ({ id: 5, role: 'executor', is_blocked: false, name: 'Исполнитель' }),
    });
    const service = new AdminService({ repo, notifier, audit: makeAudit() });
    await service.assignExecutor(admin(), { appealId: 10, executorId: 5 });
    assert.ok(notifier.calls.some((c) => c.kind === 'assigned' && c.recipientUserId === 5));
  });

  it('возврат ответа уведомляет исполнителя', async () => {
    const notifier = makeNotifier();
    const repo = makeRepo({ appealById: async () => baseAppeal({ status: 'answer_preparing', executor_id: 3 }) });
    const service = new AnswerService({ repo, notifier, audit: makeAudit() });
    await service.returnForRevision(moderator(), 10, 'доработайте');
    assert.ok(notifier.calls.some((c) => c.kind === 'answer_returned' && c.recipientUserId === 3));
  });
});
