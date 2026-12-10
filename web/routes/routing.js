import { Router } from 'express';
import { buildRoutingMatrix } from '../../core/AdminService.js';
import { adminOnly } from '../middleware.js';

export default function createRoutingRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/', async (req, res) => {
    const [executors, subcategories] = await Promise.all([
      services.repo.executorsActive(),
      services.repo.subcategoriesAll(true),
    ]);
    const links = await services.repo.executorLinks();
    res.render('routing/index', buildRoutingMatrix(executors, subcategories, links));
  });

  // Одна форма на подкатегорию: отмечаем исполнителей и сохраняем разом.
  // Открепление — is_active=false, строка остаётся историей (US6-AC5).
  router.post('/:subcategoryId', async (req, res) => {
    const subcategoryId = Number(req.params.subcategoryId);
    const selected = new Set([].concat(req.body.executor_ids || []).map(Number));
    const executors = await services.repo.executorsActive();
    let lastError = null;
    for (const executor of executors) {
      const result = await services.admin.setRouting(req.user, {
        subcategoryId,
        executorId: executor.id,
        active: selected.has(executor.id),
      });
      if (!result.ok) lastError = result;
    }
    req.session.flash = lastError ? 'Не удалось сохранить маршрутизацию' : 'Маршрутизация обновлена';
    res.redirect('/routing');
  });

  return router;
}
