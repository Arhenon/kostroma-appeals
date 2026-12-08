import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutorAssigner } from '../core/ExecutorAssigner.js';

// Подставной репозиторий вместо PostgreSQL: отдаёт заданных исполнителей
// и запоминает все вызовы, чтобы проверить, что и в каком порядке записано
function makeRepo({ typeExecutor = null, groupExecutors = [] } = {}) {
  const calls = [];
  return {
    calls,
    async executorForType(typeId) {
      calls.push(['executorForType', typeId]);
      return typeExecutor;
    },
    async executorsForGroup(groupId) {
      calls.push(['executorsForGroup', groupId]);
      return groupExecutors;
    },
    async setExecutor(executorId, ticketId) {
      calls.push(['setExecutor', executorId, ticketId]);
    },
    async insJournal(...args) {
      calls.push(['insJournal', ...args]);
    },
  };
}

const callNames = (repo) => repo.calls.map(c => c[0]);
// Уведомление уходит без ожидания, даём ему выполниться
const tick = () => new Promise(resolve => setImmediate(resolve));

const electrician = { id: 7, max_id: '700', name: 'Иван Электрик', role: 'executor' };
const plumber     = { id: 8, max_id: '800', name: 'Пётр Сантехник', role: 'executor', active_cnt: 0 };
const busyPlumber = { id: 9, max_id: '900', name: 'Олег Сантехник', role: 'executor', active_cnt: 5 };

describe('ExecutorAssigner: выбор исполнителя', () => {
  it('берёт исполнителя вида неисправности, группу при этом не спрашивает', async () => {
    const repo = makeRepo({ typeExecutor: electrician, groupExecutors: [plumber] });
    const picked = await new ExecutorAssigner({ repo }).pick(2, 10);

    assert.deepEqual(picked, { executor: electrician, reason: 'по виду неисправности' });
    assert.deepEqual(callNames(repo), ['executorForType']);
  });

  it('если у вида исполнителя нет, берёт первого из группы (наименее загруженного)', async () => {
    const repo = makeRepo({ typeExecutor: null, groupExecutors: [plumber, busyPlumber] });
    const picked = await new ExecutorAssigner({ repo }).pick(2, 10);

    assert.deepEqual(picked, { executor: plumber, reason: 'по группе' });
    assert.deepEqual(repo.calls, [['executorForType', 10], ['executorsForGroup', 2]]);
  });

  it('без вида неисправности сразу идёт в группу', async () => {
    const repo = makeRepo({ groupExecutors: [plumber] });
    const picked = await new ExecutorAssigner({ repo }).pick(2, null);

    assert.equal(picked.executor, plumber);
    assert.deepEqual(callNames(repo), ['executorsForGroup']);
  });

  it('нет исполнителя ни у вида, ни у группы - возвращает null', async () => {
    const repo = makeRepo({ typeExecutor: null, groupExecutors: [] });
    assert.equal(await new ExecutorAssigner({ repo }).pick(2, 10), null);
  });

  it('без группы и без исполнителя вида группу не запрашивает', async () => {
    const repo = makeRepo({ typeExecutor: null });
    assert.equal(await new ExecutorAssigner({ repo }).pick(null, 10), null);
    assert.deepEqual(callNames(repo), ['executorForType']);
  });
});

describe('ExecutorAssigner: назначение на заявку', () => {
  it('закрепляет исполнителя за заявкой и пишет причину в журнал', async () => {
    const repo = makeRepo({ typeExecutor: electrician });
    const executor = await new ExecutorAssigner({ repo }).assign(55, 2, 10);

    assert.equal(executor, electrician);
    assert.deepEqual(repo.calls.slice(1), [
      ['setExecutor', 7, 55],
      ['insJournal', 55, 'system', 'автоназначение', null, null,
        'Исполнитель назначен по виду неисправности: Иван Электрик'],
    ]);
  });

  it('в журнале без имени исполнителя пишет его id в MAX', async () => {
    const repo = makeRepo({ groupExecutors: [{ id: 3, max_id: '300', name: null }] });
    await new ExecutorAssigner({ repo }).assign(56, 2, null);

    const journal = repo.calls.find(c => c[0] === 'insJournal');
    assert.equal(journal.at(-1), 'Исполнитель назначен по группе: 300');
  });

  it('когда назначить некого, ничего не пишет в базу и не шлёт уведомление', async () => {
    const repo = makeRepo();
    let notified = false;
    const assigner = new ExecutorAssigner({ repo, onAssigned: () => { notified = true; } });

    assert.equal(await assigner.assign(57, 2, 10), null);
    await tick();
    assert.ok(!callNames(repo).includes('setExecutor'));
    assert.ok(!callNames(repo).includes('insJournal'));
    assert.equal(notified, false);
  });

  it('после назначения уведомляет исполнителя о заявке', async () => {
    const repo = makeRepo({ typeExecutor: electrician });
    const notified = [];
    const assigner = new ExecutorAssigner({
      repo, onAssigned: (ticketId, executor) => notified.push([ticketId, executor.id]),
    });

    await assigner.assign(58, 2, 10);
    await tick();
    assert.deepEqual(notified, [[58, 7]]);
  });

  it('ошибка отправки уведомления не ломает назначение', async () => {
    const repo = makeRepo({ typeExecutor: electrician });
    const errors = [];
    const assigner = new ExecutorAssigner({
      repo,
      onAssigned: async () => { throw new Error('MAX недоступен'); },
      log: { error: (...args) => errors.push(args.join(' ')) },
    });

    const executor = await assigner.assign(59, 2, 10);
    await tick();
    assert.equal(executor, electrician);
    assert.ok(callNames(repo).includes('setExecutor'));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /MAX недоступен/);
  });

  it('без репозитория не создаётся', () => {
    assert.throws(() => new ExecutorAssigner(), /repo/);
  });
});
