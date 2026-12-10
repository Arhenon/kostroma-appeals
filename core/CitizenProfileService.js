// Профиль гражданина (US1-AC3): ФИО, адрес, телефон, email. Телефон
// нормализуется к +7XXXXXXXXXX, email проверяется форматом.

import { assertCan } from './Permissions.js';
import { actorLabel } from './constants.js';
import { validateProfile } from './Validators.js';

export class CitizenProfileService {
  constructor({ repo, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('CitizenProfileService: не передан repo');
    this.repo = repo;
    this.audit = audit;
    this.now = now;
  }

  async get(actor) {
    if (!assertCan(actor, 'appeal.create')) return { ok: false, error: 'forbidden' };
    const user = await this.repo.userById(actor.id);
    if (!user) return { ok: false, error: 'not_found' };
    return {
      ok: true,
      profile: {
        full_name: user.full_name,
        address: user.address,
        phone: user.phone,
        email: user.email,
        consent_at: user.consent_at,
      },
    };
  }

  async update(actor, input = {}) {
    if (!assertCan(actor, 'appeal.create')) return { ok: false, error: 'forbidden' };
    const validation = validateProfile(input);
    if (!validation.ok) {
      return { ok: false, error: 'validation_failed', fieldErrors: validation.fieldErrors };
    }
    const user = await this.repo.updateUserProfile(actor.id, validation.value);
    if (!user) return { ok: false, error: 'not_found' };

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'pd.changed',
      entityType: 'user',
      entityId: user.id,
      details: { fields: Object.keys(validation.value) },
    });

    return { ok: true, profile: user };
  }
}
