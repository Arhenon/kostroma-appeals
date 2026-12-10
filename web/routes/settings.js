import { Router } from 'express';
import { DEFAULT_SETTINGS } from '../../core/constants.js';
import { adminOnly } from '../middleware.js';

export default function createSettingsRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/', async (req, res) => {
    const settings = { ...DEFAULT_SETTINGS, ...(await services.repo.settingsMap()) };
    res.render('settings/index', { settings });
  });

  router.post('/', async (req, res) => {
    const result = await services.admin.updateSettings(req.user, req.body);
    if (result.ok) {
      req.session.flash = 'Сроки сохранены. Новые значения применяются к новым обращениям';
    } else {
      const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
      req.session.flash = field || 'Не удалось сохранить настройки';
    }
    res.redirect('/settings');
  });

  return router;
}
