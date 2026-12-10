import { Router } from 'express';

// P2: страница-симулятор. Включается только при DEV_TOOLS=1 и только для админа,
// чтобы можно было показать жизненный цикл без бота.
export default function createDevRouter({ services, enabled }) {
  const router = Router();

  router.use((req, res, next) => {
    if (!enabled) return res.status(404).type('text/plain; charset=utf-8').send('Страница не найдена');
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).type('text/plain; charset=utf-8').send('Недостаточно прав');
    }
    next();
  });

  router.get('/simulate', async (req, res) => {
    const [citizens, subcategories] = await Promise.all([
      services.repo.searchUsers({ role: 'citizen', limit: 500 }),
      services.repo.subcategoriesAll(true),
    ]);
    const answered = (await services.repo.statsAppeals())
      .filter((a) => a.status === 'answered');
    res.render('dev/simulate', { citizens, subcategories, answered, created: null, error: null });
  });

  router.post('/simulate/appeal', async (req, res) => {
    const citizen = await services.repo.userById(Number(req.body.citizen_id));
    if (!citizen) {
      req.session.flash = 'Выберите гражданина';
      return res.redirect('/dev/simulate');
    }
    const result = await services.appeals.create(citizen, {
      description: req.body.description,
      subcategoryId: req.body.subcategory_id,
      address: req.body.address,
      event_at: req.body.event_at || null,
    });
    req.session.flash = result.ok
      ? `Создано обращение ${result.appeal.reg_number}`
      : (result.fieldErrors ? Object.values(result.fieldErrors)[0] : 'Не удалось создать обращение');
    res.redirect('/dev/simulate');
  });

  router.post('/simulate/rating', async (req, res) => {
    const citizen = await services.repo.userById(Number(req.body.citizen_id));
    if (!citizen) {
      req.session.flash = 'Выберите гражданина';
      return res.redirect('/dev/simulate');
    }
    const result = await services.ratings.submit(citizen, {
      appealId: req.body.appeal_id,
      value: req.body.value,
      comment: req.body.comment || null,
    });
    req.session.flash = result.ok
      ? 'Оценка сохранена, обращение закрыто'
      : (result.fieldErrors ? Object.values(result.fieldErrors)[0] : 'Не удалось сохранить оценку');
    res.redirect('/dev/simulate');
  });

  return router;
}
