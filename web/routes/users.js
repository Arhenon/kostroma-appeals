import { Router } from 'express';
import { ROLES } from '../../core/constants.js';
import { adminOnly } from '../middleware.js';

const ERROR_TEXT = {
  forbidden: 'Недостаточно прав',
  not_found: 'Пользователь не найден',
  nickname_not_found: 'Пользователь ещё не запускал бота, укажите MAX ID',
  invalid_value: 'Недопустимое значение',
  validation_failed: 'Проверьте заполнение полей',
};

function flashResult(req, result, okText) {
  if (result.ok) req.session.flash = typeof okText === 'function' ? okText(result) : okText;
  else {
    const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
    req.session.flash = field || ERROR_TEXT[result.error] || 'Не удалось выполнить действие';
  }
}

export default function createUsersRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/', async (req, res) => {
    const result = await services.userDirectory.search(req.user, {
      q: typeof req.query.q === 'string' ? req.query.q : '',
      role: ROLES.includes(req.query.role) ? req.query.role : null,
    });
    if (!result.ok) return res.status(403).send('Недостаточно прав');
    res.render('users/list', {
      users: result.users,
      roles: ROLES,
      filters: { q: req.query.q || '', role: req.query.role || '' },
    });
  });

  // Добавление по MAX ID/нику или смена роли существующего пользователя.
  router.post('/role', async (req, res) => {
    const result = await services.userDirectory.setRole(req.user, {
      userId: req.body.user_id || null,
      maxId: req.body.max_id || null,
      username: req.body.username || null,
      role: req.body.role,
    });
    flashResult(req, result, (r) => `Роль сохранена: ${r.user.full_name || r.user.name || r.user.max_id || r.user.id}`
      + (r.affectedAppealIds?.length ? `, обращений переадресовано: ${r.affectedAppealIds.length}` : ''));
    res.redirect('/users');
  });

  router.post('/:id/block', async (req, res) => {
    const blocked = req.body.blocked === '1' || req.body.blocked === 'true';
    const result = await services.userDirectory.setBlocked(req.user, {
      userId: Number(req.params.id), blocked,
    });
    flashResult(req, result, blocked ? 'Пользователь заблокирован' : 'Пользователь разблокирован');
    res.redirect('/users');
  });

  router.post('/:id/web-access', async (req, res) => {
    const result = await services.userDirectory.grantWebAccess(req.user, {
      userId: Number(req.params.id),
      login: req.body.login,
      password: req.body.password || null,
    });
    if (result.ok) {
      // Пароль показываем один раз: в БД только bcrypt-хеш.
      req.session.flash = `Веб-доступ выдан: логин ${result.login}, одноразовый пароль ${result.password}`;
    } else {
      const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
      req.session.flash = field || ERROR_TEXT[result.error] || 'Не удалось выдать доступ';
    }
    res.redirect('/users');
  });

  return router;
}
