import { Router } from 'express';
import { dateParam, intParam } from '../../core/AppealFilter.js';
import { pagination } from '../../core/AuditLog.js';
import { adminOnly } from '../middleware.js';

const PER_PAGE = 50;

export default function createAuditRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/', async (req, res) => {
    const pager = pagination(Number('0'), PER_PAGE, intParam(req.query.page) || 1);
    const filters = {
      userId: intParam(req.query.user_id),
      action: typeof req.query.action === 'string' && req.query.action ? req.query.action.slice(0, 100) : null,
      from: dateParam(req.query.from),
      to: dateParam(req.query.to),
      q: typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : null,
    };
    const first = await services.repo.auditPage({ ...filters, limit: PER_PAGE, offset: pager.offset });
    const pages = pagination(first.total, PER_PAGE, pager.page);
    const result = pages.offset === pager.offset
      ? first
      : await services.repo.auditPage({ ...filters, limit: PER_PAGE, offset: pages.offset });
    const [actions, users] = await Promise.all([
      services.repo.auditActions(),
      services.userDirectory.search(req.user, {}),
    ]);
    res.render('audit/index', {
      rows: result.rows,
      total: result.total,
      actions,
      users: users.ok ? users.users : [],
      filters: { ...filters, page: pages.page },
      pages: pages.pages,
    });
  });

  return router;
}
