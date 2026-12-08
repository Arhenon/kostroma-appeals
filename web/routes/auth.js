import { Router } from 'express';
import bcrypt from 'bcryptjs';
import db from '../../db/index.js';
import { LoginThrottle, clientKey } from '../../core/LoginThrottle.js';

const router = Router();

router.get('/login', (req, res) => {
  if (req.session.admin) return res.redirect('/tickets');
  res.render('login', { error: null });
});

// ----- Защита от подбора пароля: после 10 неудачных попыток за 15 минут
// каждая следующая с того же адреса ждёт 3 секунды (core/LoginThrottle.js)
const throttle = new LoginThrottle();

router.post('/login', async (req, res, next) => {
  const login    = String(req.body?.login ?? '');
  const password = String(req.body?.password ?? '');

  const key = clientKey(req);
  await throttle.wait(key);

  const admin = await db.one('SELECT * FROM admins WHERE login = $1', [login]);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    // Старый пароль — не перебор, а человек, до которого не дошла смена.
    // Попытку не засчитываем и говорим, к кому идти за новым
    if (admin?.prev_password_hash && bcrypt.compareSync(password, admin.prev_password_hash)) {
      return res.render('login', { error: null, oldPassword: true });
    }
    throttle.noteFail(key);
    console.warn(`Неудачный вход в панель: логин ${JSON.stringify(login.slice(0, 64))}, адрес ${key}`);
    return res.render('login', { error: 'Неверный логин или пароль' });
  }
  throttle.reset(key);

  // Новая сессия при входе: иначе id, выданный до входа (например, подсунутый
  // атакующим), стал бы сессией админа — фиксация сессии
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.admin = { id: admin.id, login: admin.login };
    res.redirect('/tickets');
  });
});

// ----- Смена пароля (для вошедшего админа, гард в server.js)
const MIN_PASSWORD = 10;

router.get('/password', (req, res) => {
  res.render('password', { error: null, minLength: MIN_PASSWORD });
});

router.post('/password', async (req, res) => {
  const [current, password, password2] = ['current', 'password', 'password2']
    .map(k => String(req.body?.[k] ?? ''));
  const fail = (error) => res.render('password', { error, minLength: MIN_PASSWORD });

  // То же замедление, что и на входе: иначе с угнанной сессией подбирали бы сам пароль
  const key = clientKey(req);
  await throttle.wait(key);

  const admin = await db.one('SELECT * FROM admins WHERE id = $1', [req.session.admin.id]);
  if (!admin || !bcrypt.compareSync(current, admin.password_hash)) {
    throttle.noteFail(key);
    return fail('Текущий пароль неверный');
  }
  if (password.length < MIN_PASSWORD) return fail(`Новый пароль — не короче ${MIN_PASSWORD} символов`);
  if (password !== password2)         return fail('Новые пароли не совпадают');
  if (password === current)           return fail('Новый пароль совпадает со старым');

  // Старый хеш сохраняем: по нему вход узнает старый пароль и подскажет, к кому идти
  await db.run('UPDATE admins SET prev_password_hash = password_hash, password_hash = $1 WHERE id = $2',
    [bcrypt.hashSync(password, 10), admin.id]);

  // Пароль меняют, чтобы старый перестал пускать, — поэтому выкидываем и тех,
  // кто уже вошёл с ним. Текущую сессию оставляем. all() есть у MemoryStore
  // и большинства других хранилищ; где его нет, сессии доживут до maxAge.
  req.sessionStore.all?.((err, sessions) => {
    if (err || !sessions) return;
    for (const [sid, s] of Object.entries(sessions)) {
      if (sid !== req.sessionID && s.admin?.id === admin.id) req.sessionStore.destroy(sid, () => {});
    }
  });

  req.session.flash = 'Пароль изменён, остальные входы под этой учёткой завершены';
  res.redirect('/tickets');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

export default router;
