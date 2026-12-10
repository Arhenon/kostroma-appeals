import { Router } from 'express';
import { adminOnly } from '../middleware.js';

export default function createStatsRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/stats.csv', async (req, res) => {
    const result = await services.stats.csv(req.user);
    if (!result.ok) return res.status(403).send('Недостаточно прав');
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="appeals-stats.csv"');
    res.send(result.csv);
  });

  router.get('/stats', async (req, res) => {
    const result = await services.stats.report(req.user);
    if (!result.ok) return res.status(403).send('Недостаточно прав');
    res.render('stats/index', { report: result.report });
  });

  return router;
}
