import { Router } from 'express';
import { adminOnly } from '../middleware.js';

export default function createRefsRouter({ services }) {
  const router = Router();
  router.use(adminOnly);

  router.get('/', async (req, res) => {
    const [categories, subcategories] = await Promise.all([
      services.repo.categoriesAll(false),
      services.repo.subcategoriesAll(false),
    ]);
    res.render('refs/index', { categories, subcategories });
  });

  const done = (req, result, okText) => {
    if (result.ok) req.session.flash = okText;
    else {
      const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
      req.session.flash = field || 'Не удалось сохранить';
    }
    res.redirect('/refs');
  };

  router.post('/category', async (req, res) => {
    const result = await services.admin.addCategory(req.user, {
      name: req.body.name, sort: req.body.sort,
    });
    done(req, result, 'Категория добавлена');
  });

  router.post('/category/:id', async (req, res) => {
    const result = await services.admin.renameCategory(req.user, {
      id: Number(req.params.id), name: req.body.name, sort: req.body.sort,
    });
    done(req, result, 'Категория сохранена');
  });

  router.post('/category/:id/toggle', async (req, res) => {
    const result = await services.admin.setCategoryActive(req.user, {
      id: Number(req.params.id), active: req.body.active === '1',
    });
    done(req, result, 'Видимость категории изменена');
  });

  router.post('/subcategory', async (req, res) => {
    const result = await services.admin.addSubcategory(req.user, {
      categoryId: req.body.category_id, name: req.body.name, sort: req.body.sort,
    });
    done(req, result, 'Подкатегория добавлена');
  });

  router.post('/subcategory/:id', async (req, res) => {
    const result = await services.admin.renameSubcategory(req.user, {
      id: Number(req.params.id), categoryId: req.body.category_id,
      name: req.body.name, sort: req.body.sort,
    });
    done(req, result, 'Подкатегория сохранена');
  });

  router.post('/subcategory/:id/toggle', async (req, res) => {
    const result = await services.admin.setSubcategoryActive(req.user, {
      id: Number(req.params.id), active: req.body.active === '1',
    });
    done(req, result, 'Видимость подкатегории изменена');
  });

  return router;
}
