import { Router } from 'express';
import { createRequire } from 'module';
import { getScanToken, markScanTokenUsed, roomByCode, extractCode } from '../../db/qr.js';
import { applyScannedRoom } from '../../bot/bot.js';
import botToken, { BOT_LINK, PUBLIC_URL, MINIAPP_ENABLED } from '../../config.js';
import { InitDataValidator } from '../../core/InitDataValidator.js';

const router = Router();
const require = createRequire(import.meta.url);

// Публичные пути этого роутера — они же перечислены в гарде авторизации в server.js
export const PUBLIC_PATHS = ['/scan', '/s/', '/api/scan', '/vendor/'];

// Токен сканера выдаёт бот: 24 случайных байта в base64url. Всё, что на него
// не похоже, отсекаем сразу — строка из адреса попадает в скрипт страницы.
const isScanToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t);

// Мини-апп MAX представляется строкой WebApp.initData, подписанной токеном бота.
// Подпись и свежесть данных проверяет core/InitDataValidator.js
const initDataValidator = new InitDataValidator(botToken);

// Страховка от долбёжки: не чаще раза в 3 секунды на пользователя
const lastHit = new Map();
function rateLimitOk(key, ms = 3000) {
  const now = Date.now();
  const prev = lastHit.get(key);
  if (prev && now - prev < ms) return false;
  lastHit.set(key, now);
  if (lastHit.size > 5000) lastHit.clear();
  return true;
}

// --- Страница сканера (открывается из бота) ---
router.get('/scan', async (req, res) => {
  const token = isScanToken(req.query.t) ? req.query.t : '';
  const row   = token ? await getScanToken(token) : null;

  res.render('scan/index', {
    token,
    tokenValid: Boolean(row),
    tokenGiven: Boolean(token),
    miniappEnabled: MINIAPP_ENABLED,
    // Нужна, если мини-апп открыли с наклейки, а с ботом человек ещё не общался:
    // написать ему бот не может, зато первый запуск по ?start=КОД сработает
    botLink: BOT_LINK,
  });
});

// Deep link в бота. ?start=КОД MAX передаёт в событии bot_started, но оно приходит,
// только когда человек запускает бота впервые (или после остановки). У кого чат
// с ботом уже есть, переход просто открывал старую переписку: бот кода не получал,
// и человек видел аудиторию из своей прошлой заявки — «сканирую 302, а там 208».
// ?startapp=КОД открывает мини-апп (страницу /scan) при каждом переходе и
// отдаёт ему код в start_param — оттуда аудитория и приходит в бот.
// Наш код из шести латинских букв и цифр подходит под ограничения обоих параметров.
function botDeepLink(code, param = MINIAPP_ENABLED ? 'startapp' : 'start') {
  if (!BOT_LINK) return null;
  return `${BOT_LINK}${BOT_LINK.includes('?') ? '&' : '?'}${param}=${encodeURIComponent(code)}`;
}

// --- Наклейку отсканировали обычной камерой телефона ---
router.get('/s/:code', async (req, res) => {
  const code = extractCode(req.params.code);
  const room = code ? await roomByCode(code) : null;
  const deepLink = room ? botDeepLink(room.qr_code) : null;

  // Камера должна вести сразу в бота с подставленной аудиторией, а не на
  // страницу-заглушку. Без BOT_LINK перенаправлять некуда — тогда как раньше.
  // ?stay=1 оставляет страницу: удобно проверить наклейку, не улетая в мессенджер.
  if (deepLink && req.query.stay === undefined) return res.redirect(302, deepLink);

  res.status(room ? 200 : 404).render('scan/landing', {
    room, code: code || req.params.code, botLink: deepLink || BOT_LINK, publicUrl: PUBLIC_URL,
  });
});

// --- Приём распознанного кода ---
router.post('/api/scan', async (req, res, next) => {
  try {
    const code = extractCode(req.body?.code);
    if (!code) return res.status(400).json({ ok: false, error: 'bad_code' });

    let maxId = null;

    if (req.body?.token) {
      const row = isScanToken(req.body.token) ? await getScanToken(req.body.token) : null;
      if (!row) return res.status(410).json({ ok: false, error: 'token_expired' });
      maxId = row.max_id;
      markScanTokenUsed(req.body.token).catch(() => {});
    } else if (req.body?.initData) {
      maxId = initDataValidator.verify(req.body.initData);
      if (!maxId) {
        console.warn('Сканер: подпись initData мини-аппа не сошлась или данные устарели');
        return res.status(401).json({ ok: false, error: 'bad_signature' });
      }
      if (!rateLimitOk(maxId)) return res.status(429).json({ ok: false, error: 'too_fast' });
    }

    if (!maxId) return res.status(401).json({ ok: false, error: 'no_identity' });

    const result = await applyScannedRoom(maxId, code);
    if (!result.ok) return res.status(result.error === 'send_failed' ? 502 : 404).json(result);

    const r = result.room;
    res.json({
      ok: true,
      room: {
        number: r.number, floor: r.floor,
        building: r.building_name, type: r.room_type_name,
      },
    });
  } catch (e) { next(e); }
});

// jsQR отдаём прямо из node_modules — нужен там, где нет BarcodeDetector (iOS Safari)
router.get('/vendor/jsqr.js', (req, res) => {
  res.type('js').sendFile(require.resolve('jsqr'));
});

export default router;
