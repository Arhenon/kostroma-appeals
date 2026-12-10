import express from 'express';
import session from 'express-session';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

import { PUBLIC_URL, DEV_TOOLS, TIME_ZONE } from '../config.js';
import { createServices } from '../core/index.js';
import { ROLE_LABEL, STATUS_LABEL } from '../core/constants.js';
import { requireRole } from './middleware.js';
import authRouter from './routes/auth.js';
import appealsRouter from './routes/appeals.js';
import usersRouter from './routes/users.js';
import routingRouter from './routes/routing.js';
import refsRouter from './routes/refs.js';
import settingsRouter from './routes/settings.js';
import statsRouter from './routes/stats.js';
import auditRouter from './routes/audit.js';
import devRouter from './routes/dev.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Секрет подписи куки. Захардкоженный в репозитории означал бы, что любой, кто
// видел исходники, может подделать сессию сотрудника. Без переменной поднимемся
// на случайном: безопасно, но сессии слетят при рестарте.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const MSK = TIME_ZONE;
const mskDay = (d) => new Date(d).toLocaleDateString('ru-RU', { timeZone: MSK });

function fmtWhen(d) {
  if (!d) return '—';
  const date = new Date(d);
  const now = Date.now();
  const time = date.toLocaleTimeString('ru-RU', { timeZone: MSK, hour: '2-digit', minute: '2-digit' });
  const day = mskDay(date);
  if (day === mskDay(now)) return `сегодня, ${time}`;
  if (day === mskDay(now - 864e5)) return `вчера, ${time}`;
  if (day.slice(-4) !== mskDay(now).slice(-4)) return `${day}, ${time}`;
  return `${date.toLocaleDateString('ru-RU', {
    timeZone: MSK, day: 'numeric', month: 'short',
  })}, ${time}`;
}

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2)
  .map((w) => w[0]).join('').toUpperCase();

// Роль, блокировка и must_change_password читаются из БД на каждом запросе (D13).
// В сессии лежат только accountId и userId.
async function loadCurrentUser(req, services) {
  if (!req.session?.accountId) return null;
  try {
    const account = await services.repo.accountById(req.session.accountId);
    if (!account || account.is_blocked) return null;
    return { account, user: account };
  } catch {
    return null;
  }
}

export function createWebApp({ services = createServices() } = {}) {
  const app = express();

  if (!process.env.SESSION_SECRET) {
    console.warn('⚠ SESSION_SECRET не задан — сгенерирован временный, вход слетит при перезапуске');
  }

  // За nginx/туннелем: доверяем только локальному прокси, иначе клиент
  // подставит свой X-Forwarded-For и обойдёт ограничение попыток входа.
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');

  const HTTPS_DOMAIN = PUBLIC_URL.startsWith('https://');
  const PUBLIC_HOST = new URL(PUBLIC_URL).host;

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    if (HTTPS_DOMAIN) res.set('Strict-Transport-Security', 'max-age=15552000');
    // Панель нельзя встраивать во фреймы (кликджекинг).
    res.set('X-Frame-Options', 'DENY');
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
    next();
  });

  // CSRF: изменяющие запросы принимаем только со своей страницы. SameSite=Lax
  // не спасает от «соседей по сайту» — поддоменов одного домена.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const site = req.get('sec-fetch-site');
    if (site) {
      return site === 'same-origin' || site === 'none'
        ? next()
        : res.status(403).send('Запрос с чужого сайта отклонён');
    }
    const origin = req.get('origin');
    if (!origin) return next();
    let host = null;
    try { host = new URL(origin).host; } catch { /* Origin: null и мусор */ }
    if (host && (host === req.get('host') || host === PUBLIC_HOST)) return next();
    res.status(403).send('Запрос с чужого сайта отклонён');
  });

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === '1' ? true : 'auto',
      maxAge: 1000 * 60 * 60 * 8,
    },
  }));

  app.use(async (req, res, next) => {
    try {
      const loaded = await loadCurrentUser(req, services);
      if (req.session?.accountId && !loaded) {
        // Учётку удалили или человека заблокировали — сессию не сохраняем.
        req.session.destroy(() => {});
      }
      req.user = loaded?.user ?? null;
      req.account = loaded?.account ?? null;
      const user = req.user;
      res.locals.user = user;
      res.locals.account = req.account;
      res.locals.flash = req.session?.flash || null;
      if (req.session) req.session.flash = null;
      res.locals.urlPath = req.path;
      res.locals.roleLabel = ROLE_LABEL;
      res.locals.statusLabel = STATUS_LABEL;
      res.locals.ROLE_LABEL = ROLE_LABEL;
      res.locals.STATUS_LABEL = STATUS_LABEL;
      res.locals.fmtDate = (d) => (d
        ? new Date(d).toLocaleString('ru-RU', { timeZone: MSK })
        : '—');
      // Только дата: в списках длинное «07.01.2026 17:22:20» не влезает
      // в колонку срока и уводит таблицу за край.
      res.locals.fmtDay = (d) => (d
        ? new Date(d).toLocaleDateString('ru-RU', { timeZone: MSK })
        : '—');
      res.locals.fmtWhen = fmtWhen;
      res.locals.initials = initials;
      res.locals.devTools = DEV_TOOLS;

      // Бейджи ожидания в навигации. Считаем только для тех, кому они нужны,
      // и не роняем страницу, если запрос не удался.
      res.locals.navCounts = { new: 0, approval: 0, unassigned: 0, overdue: 0, load: 0 };
      if (user && (user.role === 'moderator' || user.role === 'admin')) {
        try {
          res.locals.navCounts = await services.moderation.counts(user);
        } catch { /* счётчики не критичны для страницы */ }
      } else if (user && user.role === 'executor') {
        try {
          res.locals.navCounts.load = await services.repo.executorLoad(user.id);
        } catch { /* то же */ }
      }

      next();
    } catch (e) {
      next(e);
    }
  });

  // Гард авторизации: /login и /logout доступны всем; при must_change_password
  // открыты только /password и /logout (D15).
  app.use((req, res, next) => {
    if (req.path === '/login' || req.path === '/logout') return next();
    if (!req.user) return res.redirect('/login');
    if (req.account?.must_change_password && req.path !== '/password') {
      return res.redirect('/password');
    }
    next();
  });

  // requireRole — второй рубеж после Permissions в сервисах. Роль уже
  // перечитана из БД middleware выше.
  app.use((req, res, next) => {
    res.locals.requireRole = (...roles) => (req.user && roles.includes(req.user.role));
    next();
  });

  app.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    res.redirect('/appeals');
  });

  app.use('/', authRouter({ services }));
  app.use('/appeals', appealsRouter({ services }));
  app.use('/users', usersRouter({ services }));
  app.use('/routing', routingRouter({ services }));
  app.use('/refs', refsRouter({ services }));
  app.use('/settings', settingsRouter({ services }));
  // Stats-маршруты содержат и /stats, и /stats.csv, поэтому монтируются в корень.
  app.use('/', statsRouter({ services }));
  app.use('/audit', auditRouter({ services }));
  app.use('/dev', devRouter({ services, enabled: DEV_TOOLS }));

  app.use((req, res) => res.status(404).type('text/plain; charset=utf-8').send('Страница не найдена'));

  app.use((err, req, res, _next) => {
    console.error(err);
    // Текст ошибки нельзя отдавать как HTML: pg цитирует в нём ввод из адреса.
    const detail = req.user ? '\n\n' + err.message : '';
    res.status(500).type('text/plain; charset=utf-8').send('Внутренняя ошибка сервера' + detail);
  });

  return app;
}

export { requireRole };
