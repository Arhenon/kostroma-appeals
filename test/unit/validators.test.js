import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone, isEmail, validateProfile, validateAppealInput, validateSettings,
  normalizeAttachment, parseAttachmentLines, normalizeMaxId, DESCRIPTION_MAX,
} from '../../core/Validators.js';

describe('US1-AC3: профиль гражданина и нормализация телефона', () => {
  it('телефон приводится к +7XXXXXXXXXX из разных форматов', () => {
    assert.equal(normalizePhone('8 900 000-00-00'), '+79000000000');
    assert.equal(normalizePhone('+7 (900) 123-45-67'), '+79001234567');
    assert.equal(normalizePhone('9001234567'), '+79001234567');
    assert.equal(normalizePhone('7-900-123-45-67'), '+79001234567');
    assert.equal(normalizePhone('123'), null);
    assert.equal(normalizePhone(''), null);
  });

  it('email проверяется форматом', () => {
    assert.equal(isEmail('a@b.ru'), true);
    assert.equal(isEmail('a@b'), false);
    assert.equal(isEmail('a b@c.ru'), false);
  });

  it('без ФИО профиль не сохраняется, ошибки типизированы по полям', () => {
    const bad = validateProfile({ full_name: '   ' });
    assert.equal(bad.ok, false);
    assert.ok(bad.fieldErrors.full_name);

    const phone = validateProfile({ full_name: 'Иванов', phone: '123' });
    assert.ok(phone.fieldErrors.phone);

    const email = validateProfile({ full_name: 'Иванов', email: 'нет-собаки' });
    assert.ok(email.fieldErrors.email);
  });

  it('корректный профиль нормализует телефон', () => {
    const r = validateProfile({
      full_name: ' Иванов Иван ', phone: '8 (900) 111-22-33', email: 'i@example.ru',
    });
    assert.equal(r.ok, true);
    assert.equal(r.value.fullName, 'Иванов Иван');
    assert.equal(r.value.phone, '+79001112233');
  });

  it('MAX ID — только цифры', () => {
    assert.equal(normalizeMaxId('900000101'), '900000101');
    assert.equal(normalizeMaxId('900 000'), null);
    assert.equal(normalizeMaxId('abc'), null);
  });
});

describe('US1-AC4: валидация полей обращения', () => {
  it('пустое описание запрещено, длиннее 2000 — тоже', () => {
    assert.ok(validateAppealInput({ description: '  ' }).fieldErrors.description);
    assert.ok(validateAppealInput({ description: 'я'.repeat(DESCRIPTION_MAX + 1) }).fieldErrors.description);
    assert.equal(validateAppealInput({ description: 'я'.repeat(DESCRIPTION_MAX) }).ok, true);
  });

  it('больше 5 вложений отклоняется', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ url: `https://x/${i}` }));
    assert.ok(validateAppealInput({ description: 'текст', attachments: many }).fieldErrors.attachments);
    const five = many.slice(0, 5);
    assert.equal(validateAppealInput({ description: 'текст', attachments: five }).ok, true);
  });

  it('вложение принимается только с http(s)-ссылкой', () => {
    assert.equal(normalizeAttachment({ url: 'javascript:alert(1)' }), null);
    assert.equal(normalizeAttachment({ url: 'data:text/html,x' }), null);
    const ok = normalizeAttachment({ url: 'https://files/x.pdf', file_name: 'x.pdf', kind: 'file' });
    assert.equal(ok.url, 'https://files/x.pdf');
    assert.equal(ok.kind, 'file');
  });

  it('разбор строк вложений «ссылка | имя»', () => {
    const list = parseAttachmentLines('https://a/1.jpg | фото.jpg\n\nне ссылка\nhttps://a/2.pdf');
    assert.equal(list.length, 2);
    assert.equal(list[0].fileName, 'фото.jpg');
    assert.equal(list[1].fileName, null);
  });
});

describe('US7-AC6: настройки сроков — только целые числа больше нуля', () => {
  it('нули, отрицательные и мусор отклоняются', () => {
    const bad = validateSettings({
      response_days: '0', first_reaction_hours: '-1', deadline_warn_days: 'abc', rating_timeout_days: '',
    });
    assert.equal(bad.ok, false);
    assert.equal(Object.keys(bad.fieldErrors).length, 4);
  });

  it('корректные значения приводятся к числам', () => {
    const ok = validateSettings({
      response_days: '30', first_reaction_hours: '24', deadline_warn_days: '3', rating_timeout_days: '7',
    });
    assert.deepEqual(ok.value, {
      response_days: 30, first_reaction_hours: 24, deadline_warn_days: 3, rating_timeout_days: 7,
    });
  });
});
