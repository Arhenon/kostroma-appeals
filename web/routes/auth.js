import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { LoginThrottle, clientKey } from '../../core/LoginThrottle.js';

const MIN_PASSWORD = 10;

export default function createAuthRouter({ services }) {
  const router = Router();
  // Общий счётчик попыток на процесс: после 10 неудач за 15 минут каждая
  // следующая с того же адреса ждёт 3 секунды.
  const throttle = new LoginThrottle();

  router.get('/login', (req, res) => {
    if (req.user) return res.redirect('/appeals');
    res.render('login', { error: null, blocked: req.query.blocked === '1' });
  });

  router.post('/login', async (req, res, next) => {
    const login = String(req.body?.login ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const key = clientKey(req);
    await throttle.wait(key);

    const account = await services.repo.accountByLogin(login);
    if (!account || !bcrypt.compareSync(password, account.password_hash)) {
      throttle.noteFail(key);
      // Неудачная попытка тоже попадает в журнал; actor_user_id может быть NULL.
      await services.audit.write({
        actorUserId: null,
        actorLabel: login.slice(0, 64),
        actorRole: null,
        action: 'auth.login_failed',
        entityType: 'account',
        entityId: null,
        details: { login: login.slice(0, 64), ip: key },
      });
      return res.status(401).render('login', { error: 'Неверный логин или пароль', blocked: false });
    }
    if (account.is_blocked) {
      return res.status(403).render('login', { error: 'Учётная запись заблокирована', blocked: true });
    }
    throttle.reset(key);

    // Новая сессия при входе: иначе заранее подсунутый id стал бы сессией
    // сотрудника (фиксация сессии).
    req.session.regenerate(async (err) => {
      if (err) return next(err);
      req.session.accountId = account.account_id;
      req.session.userId = account.id;
      await services.audit.write({
        actorUserId: account.id,
        actorLabel: account.full_name || account.name || account.login,
        actorRole: account.role,
        action: 'auth.login',
        entityType: 'account',
        entityId: account.account_id,
        details: { login: account.login },
      });
      res.redirect(account.must_change_password ? '/password' : '/appeals');
    });
  });

  router.get('/password', (req, res) => {
    if (!req.user) return res.redirect('/login');
    res.render('password', { error: null, minLength: MIN_PASSWORD, forced: Boolean(req.account?.must_change_password) });
  });

  router.post('/password', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const [current, password, password2] = ['current', 'password', 'password2']
      .map((k) => String(req.body?.[k] ?? ''));
    const fail = (error) => res.render('password', {
      error, minLength: MIN_PASSWORD, forced: Boolean(req.account?.must_change_password),
    });

    const key = clientKey(req);
    await throttle.wait(key);
    const account = await services.repo.accountById(req.session.accountId);
    if (!account || !bcrypt.compareSync(current, account.password_hash)) {
      throttle.noteFail(key);
      return fail('Текущий пароль неверный');
    }
    if (password.length < MIN_PASSWORD) return fail(`Новый пароль — не короче ${MIN_PASSWORD} символов`);
    if (password !== password2) return fail('Новые пароли не совпадают');
    if (password === current) return fail('Новый пароль совпадает со старым');

    await services.repo.updatePassword(req.user.id, bcrypt.hashSync(password, 10));
    // Пароль меняют, чтобы старый перестал пускать: завершаем остальные сессии.
    req.sessionStore.all?.((err, sessions) => {
      if (err || !sessions) return;
      for (const [sid, s] of Object.entries(sessions)) {
        if (sid !== req.sessionID && s.accountId === req.session.accountId) {
          req.sessionStore.destroy(sid, () => {});
        }
      }
    });
    await services.audit.write({
      actorUserId: req.user.id,
      actorLabel: req.user.full_name || req.user.name || req.user.login,
      actorRole: req.user.role,
      action: 'auth.password_changed',
      entityType: 'account',
      entityId: req.session.accountId,
      details: { login: req.account?.login ?? null },
    });

    req.session.flash = 'Пароль изменён, остальные входы под этой учёткой завершены';
    res.redirect('/appeals');
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(() => res.redirect('/login'));
  });

  return router;
}
