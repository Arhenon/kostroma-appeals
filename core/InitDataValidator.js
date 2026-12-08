import crypto from 'crypto';

// Проверка подписи данных запуска мини-аппа MAX (WebApp.initData).
//
// Мини-апп представляется строкой initData, подписанной токеном бота
// (схема dev.max.ru/docs/webapps/validation, как у Telegram): ключ —
// HMAC-SHA256(«WebAppData», токен), подпись — HMAC-SHA256(ключ, поля без hash,
// отсортированные по имени, «имя=значение» через перевод строки). Раньше страница слала
// голый id из initDataUnsafe, и кто угодно мог POST-ом представиться любым
// пользователем бота: сбить ему черновик заявки и слать сообщения от бота.

export const INIT_DATA_MAX_AGE_SEC = 24 * 60 * 60;
const MAX_LENGTH = 8192;

// Разбор как в примере из доки MAX: split по & и =, значение — decodeURIComponent
// один раз. URLSearchParams здесь не годится: он превращает «+» в пробел.
// Возвращает массив пар [имя, значение] или null, если строка битая.
export function parseLaunchParams(str) {
  const out = [];
  for (const part of String(str).split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const k = i < 0 ? part : part.slice(0, i);
    const raw = i < 0 ? '' : part.slice(i + 1);
    let v;
    try { v = decodeURIComponent(raw); } catch { return null; }
    out.push([k, v]);
  }
  return out;
}

export class InitDataValidator {
  // now — источник времени в миллисекундах; подменяется в тестах
  constructor(botToken, { maxAgeSec = INIT_DATA_MAX_AGE_SEC, now = () => Date.now() } = {}) {
    if (!botToken) throw new Error('InitDataValidator: не передан токен бота');
    this.key = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    this.maxAgeSec = maxAgeSec;
    this.now = now;
  }

  #hmac(data) {
    return crypto.createHmac('sha256', this.key).update(data).digest();
  }

  // Возвращает id пользователя MAX строкой, если подпись верна и данные свежие, иначе null
  verify(initData) {
    if (typeof initData !== 'string' || !initData || initData.length > MAX_LENGTH) return null;
    let str = initData.replace(/^#/, '');
    // Если прислали весь фрагмент адреса (#WebAppData=…&WebAppPlatform=…), достаём
    // из него сами параметры запуска — так их берёт пример из доки
    if (/^WebAppData=/.test(str)) str = new URLSearchParams(str).get('WebAppData') || '';

    const params = parseLaunchParams(str);
    if (!params) return null;
    const hashes = params.filter(([k]) => k === 'hash');
    if (hashes.length !== 1 || !/^[0-9a-f]{64}$/i.test(hashes[0][1])) return null;
    const given = Buffer.from(hashes[0][1], 'hex');
    const rest = params.filter(([k]) => k !== 'hash');

    // Сортировка по имени поля. В доке — localeCompare; для нынешних полей
    // (auth_date, chat, ip, query_id, start_param, user) он совпадает с побайтовым
    // порядком, но сверяем оба варианта, чтобы не зависеть от локали сервера
    const byLocale = [...rest].sort((a, b) => a[0].localeCompare(b[0]));
    const byCode   = [...rest].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const ok = [byLocale, byCode].some(list => crypto.timingSafeEqual(
      this.#hmac(list.map(([k, v]) => `${k}=${v}`).join('\n')), given));
    if (!ok) return null;

    const get = (key) => rest.find(([k]) => k === key)?.[1];

    // Старые подписанные данные не принимаем. В доке auth_date в секундах;
    // на случай миллисекунд (как в остальном API MAX) приводим
    let authDate = Number(get('auth_date')) || 0;
    if (authDate > 1e12) authDate = Math.floor(authDate / 1000);
    if (!authDate || this.now() / 1000 - authDate > this.maxAgeSec) return null;

    try {
      const id = JSON.parse(get('user') || 'null')?.id;
      return id ? String(id) : null;
    } catch {
      return null;
    }
  }
}
