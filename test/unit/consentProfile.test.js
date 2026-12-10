import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConsentService } from '../../core/ConsentService.js';
import { CitizenProfileService } from '../../core/CitizenProfileService.js';
import { makeRepo, makeAudit, citizen } from './helpers.js';

describe('US1-AC1: согласие на обработку персональных данных', () => {
  it('accept фиксирует consent_at, decline его не ставит', async () => {
    const at = new Date('2026-01-01T00:00:00Z');
    const repo = makeRepo({
      userById: async () => citizen({ consent_at: null }),
      setConsent: async (id, when) => ({ id, consent_at: when }),
    });
    const service = new ConsentService({ repo, now: () => at });
    const accepted = await service.accept(1);
    assert.equal(accepted.ok, true);
    assert.equal(accepted.user.consent_at, at);

    const declined = await service.decline(1);
    assert.equal(declined.ok, true);
    assert.equal(declined.user.consent_at, null);
  });
});

describe('US1-AC3: профиль гражданина', () => {
  it('сохраняет профиль и логирует изменение ПД', async () => {
    const audit = makeAudit();
    const repo = makeRepo({ userById: async () => citizen() });
    const service = new CitizenProfileService({ repo, audit });
    const result = await service.update(citizen(), {
      full_name: 'Петров Пётр', phone: '8 900 111-22-33', email: 'p@example.ru',
    });
    assert.equal(result.ok, true);
    assert.equal(result.profile.phone, '+79001112233');
    assert.ok(audit.actions().includes('pd.changed'));
  });

  it('неверный профиль возвращает ошибки по полям', async () => {
    const service = new CitizenProfileService({ repo: makeRepo({ userById: async () => citizen() }) });
    const result = await service.update(citizen(), { full_name: '', email: 'плохо' });
    assert.equal(result.error, 'validation_failed');
    assert.ok(result.fieldErrors.full_name);
    assert.ok(result.fieldErrors.email);
  });
});
