// Подача и дополнение обращения (US1). Сервис вызывается и из бота этапа 2,
// и из страницы-симулятора: поэтому здесь нет ни req, ни res.
//
// Создание идёт в транзакции: номер из счётчика, само обращение и вложения
// должны появиться вместе. Уведомления пишутся после COMMIT: недоступность
// outbox не должна отменять уже принятое обращение.

import { assertCan } from './Permissions.js';
import { DEFAULT_SETTINGS, actorLabel } from './constants.js';
import { validateAppealInput, validateProfile, normalizeAttachment, DESCRIPTION_MAX, ATTACHMENTS_MAX } from './Validators.js';
import { NOTIFY } from './Notifier.js';

const day = 24 * 60 * 60 * 1000;

// Сроки считаются один раз при создании и больше не пересчитываются (D10).
export function computeDeadlines(settings, now = new Date()) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  return {
    deadlineAt: new Date(now.getTime() + Number(s.response_days) * day),
    firstReactionDueAt: new Date(now.getTime() + Number(s.first_reaction_hours) * 60 * 60 * 1000),
  };
}

const moscowYear = (date) => Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Moscow', year: 'numeric',
}).format(date));

export class AppealService {
  constructor({ repo, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('AppealService: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  // US1-AC2..AC5.
  async create(actor, input = {}) {
    if (!assertCan(actor, 'appeal.create')) return { ok: false, error: 'forbidden' };

    // Перечитываем гражданина из БД: согласие и блокировка должны быть
    // актуальными, а не из сессии/диалога.
    const citizen = await this.repo.userById(actor.id);
    if (!citizen) return { ok: false, error: 'unauthorized' };
    if (citizen.is_blocked) return { ok: false, error: 'forbidden' };
    if (!citizen.consent_at) return { ok: false, error: 'consent_required' };

    const profile = validateProfile({
      full_name: input.full_name ?? citizen.full_name,
      address: input.address ?? citizen.address,
      phone: input.phone ?? citizen.phone,
      email: input.email ?? citizen.email,
    });
    // Для подачи обращения обязательно только ФИО; остальные ошибки профиля
    // не должны блокировать обращение, но телефон/почта из ввода проверяются.
    if (!profile.value.fullName) {
      return { ok: false, error: 'validation_failed', fieldErrors: { full_name: 'Укажите ФИО' } };
    }
    if (profile.fieldErrors.phone || profile.fieldErrors.email) {
      const { phone, email } = profile.fieldErrors;
      return { ok: false, error: 'validation_failed', fieldErrors: { ...(phone ? { phone } : {}), ...(email ? { email } : {}) } };
    }

    const validation = validateAppealInput(input);
    if (validation.fieldErrors.attachments) {
      return { ok: false, error: 'too_many_attachments', fieldErrors: validation.fieldErrors };
    }
    if (!validation.ok) {
      return { ok: false, error: 'validation_failed', fieldErrors: validation.fieldErrors };
    }

    const subcategoryId = Number(input.subcategoryId ?? input.subcategory_id);
    if (!subcategoryId) {
      return { ok: false, error: 'subcategory_required', fieldErrors: { subcategory_id: 'Выберите подкатегорию' } };
    }
    const subcategory = await this.repo.subcategoryById(subcategoryId);
    if (!subcategory || !subcategory.is_active || !subcategory.category_active) {
      return { ok: false, error: 'subcategory_required', fieldErrors: { subcategory_id: 'Подкатегория недоступна' } };
    }

    const attachments = (Array.isArray(input.attachments) ? input.attachments : [])
      .map(normalizeAttachment)
      .filter(Boolean);
    if (attachments.length > ATTACHMENTS_MAX) {
      return { ok: false, error: 'too_many_attachments', fieldErrors: { attachments: `Не больше ${ATTACHMENTS_MAX} файлов` } };
    }

    const now = this.now();
    const settings = await this.repo.settingsMap();
    const { deadlineAt, firstReactionDueAt } = computeDeadlines(settings, now);
    const address = String(input.address ?? '').trim() || citizen.address || profile.value.address || null;
    const eventAt = input.event_at ? new Date(input.event_at) : null;

    const created = await this.repo.withTransaction(async (tx) => {
      const regNumber = await tx.nextRegNumber(moscowYear(now));
      const appeal = await tx.insertAppeal({
        regNumber,
        citizenId: citizen.id,
        categoryId: subcategory.category_id,
        subcategoryId: subcategory.id,
        description: validation.value.description,
        address,
        eventAt: eventAt && !Number.isNaN(eventAt.getTime()) ? eventAt : null,
        status: 'new',
        deadlineAt,
        firstReactionDueAt,
        createdAt: now,
      });
      for (const a of attachments) {
        await tx.insertAttachment({ ownerType: 'appeal', ownerId: appeal.id, ...a });
      }
      return appeal;
    });

    await this.audit?.write({
      actorUserId: citizen.id,
      actorLabel: actorLabel(citizen),
      actorRole: citizen.role,
      action: 'appeal.created',
      entityType: 'appeal',
      entityId: created.id,
      details: { reg_number: created.reg_number, subcategory_id: subcategory.id, attachments: attachments.length },
    });

    await this.notifier?.notify({
      recipientUserId: citizen.id,
      kind: NOTIFY.REGISTERED,
      appealId: created.id,
      payload: { reg_number: created.reg_number, status: 'new' },
    });
    await this.notifier?.notify({
      role: 'moderator',
      kind: NOTIFY.NEW_APPEAL,
      appealId: created.id,
      payload: { reg_number: created.reg_number, subcategory: subcategory.name, category: subcategory.category_name },
    });

    return { ok: true, appeal: created };
  }

  // US1: дополнение после запроса модератора или исполнителя (D4).
  async supplement(actor, { appealId, text = '', attachments = [] } = {}) {
    if (!assertCan(actor, 'appeal.supplement')) return { ok: false, error: 'forbidden' };
    const appeal = await this.repo.appealById(Number(appealId));
    if (!appeal) return { ok: false, error: 'not_found' };
    if (appeal.citizen_id !== actor.id) return { ok: false, error: 'not_yours' };
    if (appeal.status !== 'info_requested') return { ok: false, error: 'not_active' };

    const cleanText = String(text ?? '').trim();
    const normalized = (Array.isArray(attachments) ? attachments : []).map(normalizeAttachment).filter(Boolean);
    if (!cleanText && !normalized.length) {
      return { ok: false, error: 'validation_failed', fieldErrors: { text: 'Дополнение пустое' } };
    }

    const existingCount = await this.repo.appealAttachmentsCount(appeal.id);
    if (existingCount + normalized.length > ATTACHMENTS_MAX) {
      return { ok: false, error: 'too_many_attachments', fieldErrors: { attachments: `Не больше ${ATTACHMENTS_MAX} файлов` } };
    }
    const appended = cleanText ? `\n\nДополнение: ${cleanText}` : '';
    if (appeal.description.length + appended.length > DESCRIPTION_MAX) {
      return { ok: false, error: 'validation_failed', fieldErrors: { text: `Описание станет длиннее ${DESCRIPTION_MAX} символов` } };
    }

    // D4: куда вернётся обращение, решает тот, кто запрашивал дополнение.
    const targetStatus = appeal.info_requested_by === 'executor' ? 'in_work' : 'new';

    const updated = await this.repo.withTransaction(async (tx) => {
      if (appended) await tx.appendDescription(appeal.id, appended);
      for (const a of normalized) {
        await tx.insertAttachment({ ownerType: 'appeal', ownerId: appeal.id, ...a });
      }
      const n = await tx.transitionAppeal(appeal.id, 'info_requested', targetStatus);
      return n ? tx.appealById(appeal.id) : null;
    });
    if (!updated) return { ok: false, error: 'already_processed' };

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'appeal.supplemented',
      entityType: 'appeal',
      entityId: appeal.id,
      details: { to: targetStatus, attachments: normalized.length, text: cleanText },
    });

    // Кому сообщить: модераторам — новое дополнение; исполнителю — что
    // обращение вернулось в работу.
    if (targetStatus === 'new') {
      await this.notifier?.notify({
        role: 'moderator', kind: NOTIFY.NEW_APPEAL, appealId: appeal.id,
        payload: { reg_number: appeal.reg_number, supplemented: true },
      });
    } else if (appeal.executor_id) {
      await this.notifier?.notify({
        recipientUserId: appeal.executor_id, kind: NOTIFY.ASSIGNED, appealId: appeal.id,
        payload: { reg_number: appeal.reg_number, status: 'in_work', supplemented: true },
      });
    }

    return { ok: true, appeal: updated };
  }

  async getOwn(actor, appealId) {
    const appeal = await this.repo.appealById(Number(appealId));
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'appeal.view', { appeal })) return { ok: false, error: 'forbidden' };
    return { ok: true, appeal };
  }
}
