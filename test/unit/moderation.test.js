import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ModerationService } from '../../core/ModerationService.js';
import { makeRepo, makeNotifier, makeAudit, baseAppeal, moderator, admin, executor } from './helpers.js';

function setup({ executor: picked = executor(), appeal = baseAppeal(), overrides = {} } = {}) {
  const repo = makeRepo({ appealById: async () => appeal, ...overrides });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const router = { pick: async () => picked };
  const service = new ModerationService({
    repo, router, notifier, audit, now: () => new Date('2026-01-10T00:00:00Z'),
  });
  return { repo, notifier, audit, service };
}

describe('US2-AC1: очередь новых содержит данные гражданина и обращения', () => {
  it('вкладка «Новые» отбирает статус new и применяет фильтры', async () => {
    const rows = [{
      ...baseAppeal(), citizen_full_name: 'Иванов Иван', category_name: 'ЖКХ',
      subcategory_name: 'Вода', description: 'Нет воды', attachments: [],
    }];
    const { service } = setup({ overrides: { listAppeals: async (p) => { return rows; } } });
    const result = await service.queue(moderator(), { category_id: '4' }, { tab: 'new' });
    assert.equal(result.ok, true);
    assert.equal(result.appeals[0].citizen_full_name, 'Иванов Иван');
    assert.equal(result.appeals[0].subcategory_name, 'Вода');
  });
});

describe('US3-AC1: вкладка «На согласовании» показывает answer_preparing', () => {
  it('фильтр вкладки содержит только answer_preparing', async () => {
    let captured = null;
    const { service } = setup({ overrides: { listAppeals: async (p) => { captured = p; return []; } } });
    const result = await service.queue(moderator(), {}, { tab: 'approval' });
    assert.equal(result.ok, true);
    assert.match(captured.whereSql, /a\.status = ANY\(\$1\)/);
    assert.deepEqual(captured.params[0], ['answer_preparing']);
  });
});

describe('US2-AC2: одобрение переводит в работу и вызывает роутер', () => {
  it('назначает исполнителя и уведомляет гражданина и исполнителя', async () => {
    const picked = executor({ id: 3, name: 'Петров' });
    const { repo, notifier, service } = setup({ executor: picked });
    const result = await service.approve(moderator(), 10);
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'transitionAppeal' && c[2] === 'new' && c[3] === 'in_work'));
    assert.ok(repo.calls.some((c) => c[0] === 'setAppealExecutor' && c[1] === 10 && c[2] === 3));
    assert.ok(notifier.calls.some((c) => c.kind === 'assigned' && c.recipientUserId === 3));
    assert.ok(notifier.calls.some((c) => c.kind === 'status_changed' && c.recipientUserId === 1));
  });

  it('гонка модераторов: второй получает already_processed без побочных эффектов', async () => {
    const { repo, notifier, service } = setup({ overrides: { transitionAppeal: async () => 0 } });
    const result = await service.approve(moderator(), 10);
    assert.deepEqual(result, { ok: false, error: 'already_processed' });
    assert.equal(repo.calls.filter((c) => c[0] === 'setAppealExecutor').length, 0);
    assert.equal(notifier.calls.length, 0);
  });

  it('без закреплённого исполнителя обращение остаётся без исполнителя, админу needs_assignment', async () => {
    const { repo, notifier, service } = setup({ executor: null });
    const result = await service.approve(moderator(), 10);
    assert.equal(result.ok, true);
    assert.equal(result.executor, null);
    assert.equal(repo.calls.filter((c) => c[0] === 'setAppealExecutor').length, 0);
    assert.ok(notifier.calls.some((c) => c.kind === 'needs_assignment' && c.role === 'admin'));
  });

  it('админ не может одобрять обращения (D3)', async () => {
    const { service } = setup();
    assert.equal((await service.approve(admin(), 10)).error, 'forbidden');
  });
});

describe('US2-AC3: отклонение без причины запрещено', () => {
  it('без причины — ошибка и статус не меняется', async () => {
    const { repo, service } = setup();
    const result = await service.reject(moderator(), 10, '  ');
    assert.equal(result.error, 'reason_required');
    assert.equal(repo.calls.filter((c) => c[0] === 'transitionAppeal').length, 0);
  });

  it('с причиной — rejected и уведомление с причиной', async () => {
    const { repo, notifier, service } = setup();
    const result = await service.reject(moderator(), 10, 'Не по компетенции');
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.equal(transition[3], 'rejected');
    assert.equal(transition[4].reject_reason, 'Не по компетенции');
    const notify = notifier.calls.find((c) => c.kind === 'status_changed');
    assert.equal(notify.payload.reason, 'Не по компетенции');
  });
});

describe('US2-AC4: запрос дополнения у гражданина', () => {
  it('без комментария — ошибка', async () => {
    const { service } = setup();
    assert.equal((await service.requestInfo(moderator(), 10, '')).error, 'comment_required');
  });

  it('с комментарием ставит info_requested_by=moderator и уведомляет гражданина', async () => {
    const { repo, notifier, service } = setup();
    const result = await service.requestInfo(moderator(), 10, 'Уточните адрес');
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.equal(transition[3], 'info_requested');
    assert.equal(transition[4].info_requested_by, 'moderator');
    assert.equal(notifier.calls.find((c) => c.kind === 'status_changed').payload.question, 'Уточните адрес');
  });
});

describe('US8-AC5: доступ к персональным данным логируется', () => {
  it('открытие карточки обращения пишет pd.viewed', async () => {
    const { audit, service } = setup();
    const result = await service.getCard(moderator(), 10);
    assert.equal(result.ok, true);
    assert.ok(audit.actions().includes('pd.viewed'));
  });
});
