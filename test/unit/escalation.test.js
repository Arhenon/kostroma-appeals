import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EscalationService } from '../../core/EscalationService.js';
import { makeRepo, makeNotifier, makeAudit, baseAppeal } from './helpers.js';

const NOW = new Date('2026-02-05T12:00:00Z');
const day = 24 * 60 * 60 * 1000;

function setup({ active = [], answered = [], settings = {}, noExecutor = false } = {}) {
  const marked = new Set();
  const warned = new Set();
  const closed = new Set();
  const repo = makeRepo({
    settingsMap: async () => ({
      response_days: 30, first_reaction_hours: 24, deadline_warn_days: 3, rating_timeout_days: 7, ...settings,
    }),
    activeDeadlineAppeals: async () => active.map((a) => ({ ...a })),
    answeredAppeals: async () => answered.map((a) => ({ ...a })),
    markEscalated: async (id) => {
      if (marked.has(id)) return 0;
      marked.add(id);
      return 1;
    },
    markDeadlineWarned: async (id) => {
      if (warned.has(id)) return 0;
      warned.add(id);
      return 1;
    },
    closeAnswered: async (id) => {
      if (closed.has(id)) return 0;
      closed.add(id);
      return 1;
    },
  });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const service = new EscalationService({ repo, notifier, audit, now: () => NOW });
  return { repo, notifier, audit, service, marked, warned, closed };
}

describe('US7-AC5: просрочка, предупреждение и автозакрытие', () => {
  it('просроченное обращение эскалируется один раз с записями и уведомлениями', async () => {
    const overdueAppeal = baseAppeal({
      id: 10, deadline_at: new Date(NOW.getTime() - day), executor_id: 3, status: 'in_work',
    });
    const { repo, notifier, audit, service } = setup({ active: [overdueAppeal] });

    const result = await service.run(NOW);
    assert.deepEqual(result, { escalated: 1, warned: 0, closed: 0 });
    assert.ok(repo.calls.some((c) => c[0] === 'insertEscalation' && c[1].level === 'executor'));
    assert.ok(repo.calls.some((c) => c[0] === 'insertEscalation' && c[1].level === 'admin'));
    assert.ok(notifier.calls.some((c) => c.kind === 'escalation' && c.recipientUserId === 3));
    assert.ok(notifier.calls.some((c) => c.kind === 'escalation' && c.role === 'admin'));
    assert.ok(audit.calls.some((e) => e.action === 'appeal.escalated'));

    const second = await service.run(NOW);
    assert.deepEqual(second, { escalated: 0, warned: 0, closed: 0 });
  });

  it('US4-AC7: за deadline_warn_days до срока исполнителю уходит deadline_soon', async () => {
    const soon = baseAppeal({
      id: 11, deadline_at: new Date(NOW.getTime() + 2 * day), executor_id: 3,
      status: 'in_work', deadline_warned_at: null,
    });
    const { notifier, service } = setup({ active: [soon] });
    const result = await service.run(NOW);
    assert.equal(result.warned, 1);
    const notify = notifier.calls.find((c) => c.kind === 'deadline_soon');
    assert.equal(notify.recipientUserId, 3);

    const again = await service.run(NOW);
    assert.equal(again.warned, 0);
  });

  it('без назначенного исполнителя предупреждение не ставится', async () => {
    const soon = baseAppeal({
      id: 12, deadline_at: new Date(NOW.getTime() + day), executor_id: null,
      status: 'new', deadline_warned_at: null,
    });
    const { notifier, service } = setup({ active: [soon] });
    await service.run(NOW);
    assert.equal(notifier.calls.filter((c) => c.kind === 'deadline_soon').length, 0);
  });

  it('answered старше таймаута оценки закрывается автоматически', async () => {
    const old = baseAppeal({
      id: 13, status: 'answered',
      answered_at: new Date(NOW.getTime() - 8 * day),
      created_at: new Date(NOW.getTime() - 20 * day),
    });
    const { audit, service, closed } = setup({ answered: [old] });
    const result = await service.run(NOW);
    assert.equal(result.closed, 1);
    assert.ok(closed.has(13));
    assert.ok(audit.calls.some((e) => e.from === 'answered' && e.to === 'closed'));
  });

  it('свежий answered не закрывается', async () => {
    const fresh = baseAppeal({
      id: 14, status: 'answered', answered_at: new Date(NOW.getTime() - 2 * day),
    });
    const { repo, service } = setup({ answered: [fresh] });
    const result = await service.run(NOW);
    assert.equal(result.closed, 0);
    assert.equal(repo.calls.filter((c) => c[0] === 'closeAnswered').length, 0);
  });
});

describe('US7-AC4: админ получает escalation, в том числе без исполнителя', () => {
  it('просрочка без исполнителя всё равно эскалируется админу', async () => {
    const overdue = baseAppeal({
      id: 15, deadline_at: new Date(NOW.getTime() - day), executor_id: null, status: 'forwarded',
    });
    const { repo, notifier, service } = setup({ active: [overdue] });
    await service.run(NOW);
    assert.ok(notifier.calls.some((c) => c.kind === 'escalation' && c.role === 'admin'));
    assert.ok(!repo.calls.some((c) => c[0] === 'insertEscalation' && c[1].level === 'executor'));
  });
});
