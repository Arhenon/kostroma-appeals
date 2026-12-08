import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TicketWorkflow, EXEC_STATUSES, STATUS_LABEL, actorLabel,
} from '../core/TicketWorkflow.js';

// Подставной репозиторий: заявки лежат в Map, вызовы записываются.
// ticketById специально отдаёт тот же объект, который потом меняет setStatus:
// класс должен запомнить прежний статус до записи, а не читать его после
function makeRepo(tickets = []) {
  const byId = new Map(tickets.map(t => [t.id, { ...t }]));
  const calls = [];
  return {
    calls,
    async ticketById(id) {
      calls.push(['ticketById', id]);
      return byId.get(id) ?? null;
    },
    async setStatus(status, id) {
      calls.push(['setStatus', status, id]);
      byId.get(id).status = status;
    },
    async insJournal(...args) {
      calls.push(['insJournal', ...args]);
    },
  };
}

const writes = (repo) => repo.calls.filter(c => c[0] !== 'ticketById');
const tick = () => new Promise(resolve => setImmediate(resolve));

const ivan = { id: 7, max_id: '700', name: 'Иван' };
const oleg = { id: 9, max_id: '900', name: 'Олег' };

describe('TicketWorkflow: статусы', () => {
  it('исполнитель одной кнопкой не может вернуть заявку в «Новая» или отложить её', () => {
    assert.ok(!EXEC_STATUSES.includes('new'));
    assert.ok(!EXEC_STATUSES.includes('postponed'));
  });

  it('на клавиатуре смены статуса нет текущего статуса', () => {
    assert.deepEqual(TicketWorkflow.executorChoices('in_work'), ['reviewed', 'done', 'rejected']);
    assert.deepEqual(TicketWorkflow.executorChoices('new'), EXEC_STATUSES);
  });

  it('закрытыми считаются только «Выполнена» и «Отклонена»', () => {
    assert.equal(TicketWorkflow.isClosed('done'), true);
    assert.equal(TicketWorkflow.isClosed('rejected'), true);
    for (const s of ['new', 'reviewed', 'in_work', 'postponed']) {
      assert.equal(TicketWorkflow.isClosed(s), false, s);
    }
  });

  it('подпись статуса, а для неизвестного кода - сам код', () => {
    assert.equal(TicketWorkflow.label('in_work'), STATUS_LABEL.in_work);
    assert.equal(TicketWorkflow.label('archived'), 'archived');
  });
});

describe('TicketWorkflow: разбор кнопки exec_set_<статус>_<номер>', () => {
  it('статус с подчёркиванием внутри (in_work) не ломает разбор', () => {
    assert.deepEqual(TicketWorkflow.parseSetStatusPayload('exec_set_in_work_42'),
      { status: 'in_work', ticketId: 42 });
  });

  it('разбирает остальные кнопочные статусы', () => {
    assert.deepEqual(TicketWorkflow.parseSetStatusPayload('exec_set_done_7'),
      { status: 'done', ticketId: 7 });
    assert.deepEqual(TicketWorkflow.parseSetStatusPayload('exec_set_rejected_100'),
      { status: 'rejected', ticketId: 100 });
  });

  it('статусы, которых нет на кнопках, не пропускает', () => {
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_set_new_5'), null);
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_set_postponed_5'), null);
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_set_hacked_5'), null);
  });

  it('без номера заявки или с чужим префиксом - null', () => {
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_set_done_'), null);
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_set_done'), null);
    assert.equal(TicketWorkflow.parseSetStatusPayload('exec_take_5'), null);
    assert.equal(TicketWorkflow.parseSetStatusPayload(undefined), null);
  });
});

describe('TicketWorkflow: исполнитель меняет статус', () => {
  it('меняет статус своей заявки, пишет журнал «было -> стало» и уведомляет автора', async () => {
    const repo = makeRepo([{ id: 1, status: 'new', executor_id: 7 }]);
    const notified = [];
    const wf = new TicketWorkflow({ repo, notifyAuthor: (id) => notified.push(id) });

    const r = await wf.executorSetStatus(ivan, 1, 'in_work', 'Исполнитель взял в работу');
    await tick();

    assert.deepEqual({ ok: r.ok, from: r.from, to: r.to }, { ok: true, from: 'new', to: 'in_work' });
    assert.deepEqual(writes(repo), [
      ['setStatus', 'in_work', 1],
      ['insJournal', 1, 'executor', 'Иван', 'new', 'in_work', 'Исполнитель взял в работу'],
    ]);
    assert.deepEqual(notified, [1]);
  });

  it('чужую заявку не трогает', async () => {
    const repo = makeRepo([{ id: 1, status: 'new', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo }).executorSetStatus(oleg, 1, 'done', 'x');

    assert.deepEqual(r, { ok: false, error: 'not_yours' });
    assert.deepEqual(writes(repo), []);
  });

  it('заявку без исполнителя тоже не трогает', async () => {
    const repo = makeRepo([{ id: 1, status: 'new', executor_id: null }]);
    const r = await new TicketWorkflow({ repo }).executorSetStatus(ivan, 1, 'done', 'x');
    assert.equal(r.error, 'not_yours');
  });

  it('несуществующая заявка - not_yours', async () => {
    const repo = makeRepo([]);
    const r = await new TicketWorkflow({ repo }).executorSetStatus(ivan, 404, 'done', 'x');
    assert.equal(r.error, 'not_yours');
  });

  it('вернуть заявку в «Новая» может только панель, бот откажет', async () => {
    const repo = makeRepo([{ id: 1, status: 'in_work', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo }).executorSetStatus(ivan, 1, 'new', 'x');

    assert.deepEqual(r, { ok: false, error: 'bad_status' });
    assert.deepEqual(repo.calls, []);
  });

  it('отложить с причиной можно', async () => {
    const repo = makeRepo([{ id: 1, status: 'in_work', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo })
      .executorSetStatus(ivan, 1, 'postponed', 'Причина отложения: нет деталей');

    assert.equal(r.ok, true);
    assert.deepEqual(writes(repo)[1],
      ['insJournal', 1, 'executor', 'Иван', 'in_work', 'postponed', 'Причина отложения: нет деталей']);
  });

  it('с rejectSame тот же статус второй раз не ставит', async () => {
    const repo = makeRepo([{ id: 1, status: 'done', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo })
      .executorSetStatus(ivan, 1, 'done', 'x', { rejectSame: true });

    assert.equal(r.ok, false);
    assert.equal(r.error, 'same_status');
    assert.deepEqual(writes(repo), []);
  });

  it('без rejectSame повторная кнопка всё равно пишется в журнал', async () => {
    const repo = makeRepo([{ id: 1, status: 'in_work', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo }).executorSetStatus(ivan, 1, 'in_work', 'x');
    assert.equal(r.ok, true);
    assert.equal(writes(repo).length, 2);
  });

  it('если у исполнителя нет имени, в журнале его id в MAX', async () => {
    const repo = makeRepo([{ id: 1, status: 'new', executor_id: 7 }]);
    await new TicketWorkflow({ repo })
      .executorSetStatus({ id: 7, max_id: '700', name: '' }, 1, 'reviewed', 'x');
    assert.equal(writes(repo)[1][3], '700');
    assert.equal(actorLabel({ name: null, max_id: '5' }), '5');
  });

  it('упавшее уведомление автору не ломает смену статуса', async () => {
    const repo = makeRepo([{ id: 1, status: 'new', executor_id: 7 }]);
    const wf = new TicketWorkflow({
      repo, notifyAuthor: async () => { throw new Error('MAX недоступен'); },
    });
    const r = await wf.executorSetStatus(ivan, 1, 'done', 'x');
    await tick();
    assert.equal(r.ok, true);
  });
});

describe('TicketWorkflow: сообщение администратору', () => {
  it('пишет сообщение в журнал, статус не меняет', async () => {
    const repo = makeRepo([{ id: 1, status: 'in_work', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo }).executorMessage(ivan, 1, 'Нужна стремянка');

    assert.equal(r.ok, true);
    assert.equal(r.ticket.id, 1);
    assert.deepEqual(writes(repo), [
      ['insJournal', 1, 'executor', 'Иван', null, null, 'Сообщение исполнителя: Нужна стремянка'],
    ]);
  });

  it('по чужой заявке сообщение не принимает', async () => {
    const repo = makeRepo([{ id: 1, status: 'in_work', executor_id: 7 }]);
    const r = await new TicketWorkflow({ repo }).executorMessage(oleg, 1, 'привет');
    assert.deepEqual(r, { ok: false, error: 'not_yours' });
    assert.deepEqual(writes(repo), []);
  });
});
