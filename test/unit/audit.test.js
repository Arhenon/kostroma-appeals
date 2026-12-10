import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AuditLog } from '../../core/AuditLog.js';
import { makeRepo } from './helpers.js';

describe('US8-AC5: доступ, изменение и удаление ПД логируются', () => {
  it('pd.viewed, pd.changed и pd.deleted пишутся в audit_log', async () => {
    const repo = makeRepo();
    const log = new AuditLog({ repo });
    const actor = { id: 2, role: 'moderator', name: 'Модератор' };

    await log.pdViewed({ actor, entityType: 'appeal', entityId: 10, label: '2026-0010' });
    await log.pdChanged({ actor, entityType: 'user', entityId: 1, fields: ['phone', 'address'] });
    await log.pdDeleted({ actor, entityType: 'user', entityId: 9, label: 'удалён по заявлению' });

    const actions = repo.calls
      .filter((c) => c[0] === 'insertAudit')
      .map((c) => c[1].action);
    assert.deepEqual(actions, ['pd.viewed', 'pd.changed', 'pd.deleted']);
    const changed = repo.calls.filter((c) => c[0] === 'insertAudit')[1][1];
    assert.deepEqual(changed.details, { fields: ['phone', 'address'] });
  });

  it('падение записи журнала не бросает исключение наружу', async () => {
    const errors = [];
    const repo = makeRepo({ insertAudit: async () => { throw new Error('диск'); } });
    const log = new AuditLog({ repo, log: { error: (...a) => errors.push(a.join(' ')) } });
    const result = await log.write({ action: 'test' });
    assert.equal(result, false);
    assert.equal(errors.length, 1);
  });
});
