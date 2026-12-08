import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LoginThrottle, clientKey } from '../core/LoginThrottle.js';

// Часы, которые двигаются только руками
function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

const MIN = 60 * 1000;

function failTimes(throttle, key, n) {
  for (let i = 0; i < n; i++) throttle.noteFail(key);
}

describe('LoginThrottle: замедление после неудачных попыток', () => {
  it('первые 9 ошибок без задержки, с 10-й - 3 секунды', () => {
    const th = new LoginThrottle({ now: clock().now });
    failTimes(th, '1.2.3.4', 9);
    assert.equal(th.delayFor('1.2.3.4'), 0);
    th.noteFail('1.2.3.4');
    assert.equal(th.failCount('1.2.3.4'), 10);
    assert.equal(th.delayFor('1.2.3.4'), 3000);
  });

  it('через 15 минут счётчик обнуляется', () => {
    const c = clock();
    const th = new LoginThrottle({ now: c.now });
    failTimes(th, 'ip', 12);
    c.advance(14 * MIN);
    assert.equal(th.delayFor('ip'), 3000);
    c.advance(1 * MIN);
    assert.equal(th.failCount('ip'), 0);
    assert.equal(th.delayFor('ip'), 0);
  });

  it('после истечения окна новая ошибка считается с единицы', () => {
    const c = clock();
    const th = new LoginThrottle({ now: c.now });
    failTimes(th, 'ip', 12);
    c.advance(16 * MIN);
    th.noteFail('ip');
    assert.equal(th.failCount('ip'), 1);
  });

  it('окно отсчитывается от первой ошибки, а не продлевается каждой новой', () => {
    const c = clock();
    const th = new LoginThrottle({ now: c.now });
    th.noteFail('ip');
    c.advance(10 * MIN);
    failTimes(th, 'ip', 9);
    c.advance(5 * MIN);
    assert.equal(th.failCount('ip'), 0);
  });

  it('удачный вход сбрасывает счётчик', () => {
    const th = new LoginThrottle({ now: clock().now });
    failTimes(th, 'ip', 10);
    th.reset('ip');
    assert.equal(th.failCount('ip'), 0);
    assert.equal(th.delayFor('ip'), 0);
  });

  it('адреса считаются отдельно: перебор с одного не тормозит другой', () => {
    const th = new LoginThrottle({ now: clock().now });
    failTimes(th, 'attacker', 50);
    assert.equal(th.delayFor('attacker'), 3000);
    assert.equal(th.delayFor('admin'), 0);
  });

  it('при переполнении выкидывает протухшие адреса', () => {
    const c = clock();
    const th = new LoginThrottle({ now: c.now, maxKeys: 3 });
    th.noteFail('a');
    th.noteFail('b');
    th.noteFail('c');
    c.advance(16 * MIN);
    th.noteFail('d'); // четвёртый адрес - размер больше 3, старые a, b, c протухли
    assert.deepEqual([...th.fails.keys()], ['d']);
  });

  it('wait ждёт только когда надо', async () => {
    const th = new LoginThrottle({ slowAfter: 2, slowMs: 50 });
    let t0 = Date.now();
    await th.wait('ip');
    assert.ok(Date.now() - t0 < 40, 'без ошибок ждать не должен');

    failTimes(th, 'ip', 2);
    t0 = Date.now();
    await th.wait('ip');
    assert.ok(Date.now() - t0 >= 45, 'после ошибок должен подождать');
  });
});

describe('clientKey: адрес клиента', () => {
  const req = (remoteAddress, headers = {}, ip = remoteAddress) => ({
    socket: { remoteAddress },
    ip,
    get: (name) => headers[name.toLowerCase()],
  });

  it('за локальным прокси берёт самый левый адрес из X-Forwarded-For', () => {
    assert.equal(clientKey(req('127.0.0.1', { 'x-forwarded-for': '5.6.7.8, 10.0.0.1' })), '5.6.7.8');
    assert.equal(clientKey(req('::ffff:127.0.0.1', { 'x-forwarded-for': '5.6.7.8' })), '5.6.7.8');
    assert.equal(clientKey(req('::1', { 'x-forwarded-for': ' 5.6.7.8 ' })), '5.6.7.8');
  });

  it('прямому клиенту X-Forwarded-For не верит', () => {
    assert.equal(clientKey(req('91.1.2.3', { 'x-forwarded-for': '1.1.1.1' })), '91.1.2.3');
  });

  it('локальный запрос без заголовка - его собственный адрес', () => {
    assert.equal(clientKey(req('127.0.0.1')), '127.0.0.1');
  });
});
