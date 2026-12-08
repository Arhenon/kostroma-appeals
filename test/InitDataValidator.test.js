import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { InitDataValidator, parseLaunchParams } from '../core/InitDataValidator.js';

// Тестовый токен, к настоящему боту отношения не имеет
const TOKEN = 'test-bot-token-123';
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const nowSec = Math.floor(NOW / 1000);

// Подписывает данные так, как это делает MAX (dev.max.ru/docs/webapps/validation):
// ключ = HMAC-SHA256("WebAppData", токен), подпись = HMAC-SHA256(ключ, поля по алфавиту)
function sign(fields, token = TOKEN) {
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const check = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join('\n');
  return crypto.createHmac('sha256', key).update(check).digest('hex');
}

// Строка initData, как её отдаёт мини-апп
function initData(fields, { token = TOKEN, hash } = {}) {
  const h = hash ?? sign(fields, token);
  return Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') + `&hash=${h}`;
}

const fields = (over = {}) => ({
  auth_date: String(nowSec - 60),
  query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
  user: JSON.stringify({ id: 12345, first_name: 'Илья' }),
  ...over,
});

const validator = () => new InitDataValidator(TOKEN, { now: () => NOW });

describe('InitDataValidator: подпись', () => {
  it('верная подпись - возвращает id пользователя MAX строкой', () => {
    assert.equal(validator().verify(initData(fields())), '12345');
  });

  it('подменённый id пользователя - отказ', () => {
    const good = initData(fields());
    const forged = good.replace(encodeURIComponent('"id":12345'), encodeURIComponent('"id":99999'));
    assert.notEqual(forged, good);
    assert.equal(validator().verify(forged), null);
  });

  it('данные, подписанные другим ботом, не принимаются', () => {
    assert.equal(validator().verify(initData(fields(), { token: 'other-bot-token' })), null);
  });

  it('без hash, с двумя hash или с hash не в hex - отказ', () => {
    const data = initData(fields());
    const noHash = data.replace(/&hash=[0-9a-f]+$/, '');
    assert.equal(validator().verify(noHash), null);
    assert.equal(validator().verify(data + '&hash=' + sign(fields())), null);
    assert.equal(validator().verify(initData(fields(), { hash: 'z'.repeat(64) })), null);
  });

  it('порядок полей в строке не важен', () => {
    const f = fields();
    const reversed = Object.entries(f).reverse()
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') + `&hash=${sign(f)}`;
    assert.equal(validator().verify(reversed), '12345');
  });

  it('принимает весь фрагмент адреса #WebAppData=...&WebAppPlatform=...', () => {
    const fragment = `#WebAppData=${encodeURIComponent(initData(fields()))}&WebAppPlatform=android`;
    assert.equal(validator().verify(fragment), '12345');
  });

  it('«+» в значении остаётся плюсом, а не пробелом (как у MAX)', () => {
    const f = fields({ start_param: 'a+b' });
    // + пишем в строку как есть: URLSearchParams превратил бы его в пробел и подпись бы не сошлась
    const raw = Object.entries(f)
      .map(([k, v]) => `${k}=${k === 'start_param' ? v : encodeURIComponent(v)}`).join('&') + `&hash=${sign(f)}`;
    assert.equal(validator().verify(raw), '12345');
  });
});

describe('InitDataValidator: срок годности', () => {
  it('данные старше суток не принимаются', () => {
    const old = fields({ auth_date: String(nowSec - 25 * 60 * 60) });
    assert.equal(validator().verify(initData(old)), null);
  });

  it('auth_date в миллисекундах тоже понимает', () => {
    const ms = fields({ auth_date: String((nowSec - 60) * 1000) });
    assert.equal(validator().verify(initData(ms)), '12345');
  });

  it('без auth_date - отказ, даже с верной подписью', () => {
    const f = fields();
    delete f.auth_date;
    assert.equal(validator().verify(initData(f)), null);
  });

  it('срок можно настроить', () => {
    const v = new InitDataValidator(TOKEN, { now: () => NOW, maxAgeSec: 30 });
    assert.equal(v.verify(initData(fields())), null); // подписано 60 секунд назад
  });
});

describe('InitDataValidator: мусор на входе', () => {
  it('не строка, пустая строка или слишком длинная - null', () => {
    const v = validator();
    assert.equal(v.verify(undefined), null);
    assert.equal(v.verify({ user: 1 }), null);
    assert.equal(v.verify(''), null);
    assert.equal(v.verify('a=' + 'x'.repeat(9000)), null);
  });

  it('битый user или user без id - null', () => {
    assert.equal(validator().verify(initData(fields({ user: '{не json' }))), null);
    assert.equal(validator().verify(initData(fields({ user: '{"first_name":"Без id"}' }))), null);
  });

  it('без токена бота валидатор не создаётся', () => {
    assert.throws(() => new InitDataValidator(''), /токен/);
  });
});

describe('parseLaunchParams', () => {
  it('разбирает пары и раскодирует значения один раз', () => {
    assert.deepEqual(parseLaunchParams('a=1&b=x%20y&c=%2541'), [['a', '1'], ['b', 'x y'], ['c', '%41']]);
  });

  it('поле без значения и пустые куски', () => {
    assert.deepEqual(parseLaunchParams('flag&&a='), [['flag', ''], ['a', '']]);
  });

  it('битая процентная кодировка - null', () => {
    assert.equal(parseLaunchParams('a=%E0%A4%A'), null);
  });
});
