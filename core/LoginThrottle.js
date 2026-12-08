// Защита входа в панель от подбора пароля.
//
// После slowAfter неудачных попыток за окно windowMs каждая следующая попытка
// с того же адреса ждёт slowMs. Именно замедление, а не блокировка: за шлюзом
// вуза все клиенты могут выглядеть одним адресом, и блокировка по нему
// закрыла бы вход всем админам разом, стоит боту перебрать пароли. Правильный
// пароль пускает всегда.
export class LoginThrottle {
  constructor({
    windowMs = 15 * 60 * 1000,
    slowAfter = 10,
    slowMs = 3000,
    maxKeys = 10000,
    now = () => Date.now(),
  } = {}) {
    Object.assign(this, { windowMs, slowAfter, slowMs, maxKeys, now });
    this.fails = new Map();   // адрес -> { count, resetAt }
  }

  failCount(key) {
    const f = this.fails.get(key);
    return f && f.resetAt > this.now() ? f.count : 0;
  }

  noteFail(key) {
    const now = this.now();
    let f = this.fails.get(key);
    if (!f || f.resetAt <= now) f = { count: 0, resetAt: now + this.windowMs };
    f.count++;
    this.fails.set(key, f);
    // Чистим протухшие, чтобы перебор с разных адресов не раздувал память
    if (this.fails.size > this.maxKeys) {
      for (const [k, v] of this.fails) if (v.resetAt <= now) this.fails.delete(k);
    }
  }

  // Удачный вход сбрасывает счётчик адреса
  reset(key) {
    this.fails.delete(key);
  }

  // Сколько ждать перед проверкой пароля: 0 или slowMs
  delayFor(key) {
    return this.failCount(key) >= this.slowAfter ? this.slowMs : 0;
  }

  wait(key) {
    const ms = this.delayFor(key);
    return ms ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
  }
}

// Адрес клиента. За прокси на этой машине (nginx, cloudflared) берём самый левый
// из X-Forwarded-For — его ставит первый прокси в цепочке, то есть шлюз вуза.
// Клиент может его подделать, но этим он лишь обходит замедление для себя,
// а не замедляет других; против подбора всё равно стоит длинный пароль.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export function clientKey(req) {
  const viaLocalProxy = LOOPBACK.has(req.socket?.remoteAddress);
  const first = viaLocalProxy ? String(req.get('x-forwarded-for') || '').split(',')[0].trim() : '';
  return first || req.ip;
}
