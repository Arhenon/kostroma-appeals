import { Router } from 'express';
import { parseAttachmentLines } from '../../core/Validators.js';

const ERROR_TEXT = {
  forbidden: 'Недостаточно прав',
  not_found: 'Обращение не найдено',
  not_yours: 'Это обращение назначено другому исполнителю',
  already_processed: 'Обращение уже обработано другим сотрудником',
  not_active: 'Действие недоступно в текущем статусе',
  reason_required: 'Укажите причину',
  comment_required: 'Укажите комментарий',
  answer_text_required: 'Напишите текст ответа',
  too_many_attachments: 'Слишком много вложений',
  validation_failed: 'Проверьте заполнение полей',
  invalid_value: 'Недопустимое значение',
};

function flashResult(req, result, okText) {
  if (result.ok) {
    req.session.flash = typeof okText === 'function' ? okText(result) : okText;
  } else {
    const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
    req.session.flash = field || ERROR_TEXT[result.error] || 'Не удалось выполнить действие';
  }
}

export default function createAppealsRouter({ services }) {
  const router = Router();

  // ----- Список обращений: модератор, исполнитель, администратор.
  router.get('/', async (req, res) => {
    const user = req.user;
    if (!user) return res.redirect('/login');
    const [categories, subcategories, executors] = await Promise.all([
      services.repo.categoriesAll(true),
      services.repo.subcategoriesAll(true),
      services.repo.executorsActive(),
    ]);

    if (user.role === 'executor') {
      const result = await services.executor.listMine(user, req.query);
      if (!result.ok) return res.status(403).send('Недостаточно прав');
      return res.render('appeals/list', {
        appeals: result.appeals,
        filter: result.filter,
        counts: { new: 0, approval: 0, unassigned: 0, overdue: 0 },
        months: result.filter.monthOptions((await services.repo.monthsWithAppeals()).map((r) => r.m)),
        categories, subcategories, executors,
        tab: 'mine',
        load: result.load,
        summary: result.filter.summary(result.appeals.length),
      });
    }

    const isAdmin = user.role === 'admin';
    const allowedTabs = isAdmin ? ['all'] : ['new', 'approval', 'all'];
    const tab = allowedTabs.includes(req.query.tab) ? req.query.tab : allowedTabs[0];
    const result = await services.moderation.queue(user, req.query, { tab });
    if (!result.ok) return res.status(403).send('Недостаточно прав');

    return res.render('appeals/list', {
      appeals: result.appeals,
      filter: result.filter,
      counts: result.counts,
      months: result.months,
      categories, subcategories, executors,
      tab,
      load: 0,
      summary: result.filter.summary(result.appeals.length),
    });
  });

  // ----- Карточка. Чтение ПД логируется в сервисе.
  router.get('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).send('Обращение не найдено');
    const user = req.user;

    const service = user.role === 'executor' ? services.executor : services.moderation;
    const result = await service.getCard(user, id);
    if (!result.ok) {
      if (result.error === 'forbidden') return res.status(403).send('Недостаточно прав');
      return res.status(404).send('Обращение не найдено');
    }

    // Вложения ответов подтягиваем отдельно: их немного, а карточка должна
    // показать файлы рядом с каждым ответом.
    for (const answer of result.answers) {
      answer.attachments = await services.repo.attachmentsFor('answer', answer.id);
    }
    const [executors, subcategory] = await Promise.all([
      user.role === 'admin' ? services.repo.executorsActive() : Promise.resolve([]),
      services.repo.subcategoryById(result.appeal.subcategory_id),
    ]);

    res.render('appeals/show', {
      ...result,
      executors,
      subcategory,
      answerAttachments: result.answers.flatMap((a) => a.attachments),
    });
  });

  // ----- Действия модератора
  router.post('/:id/approve', async (req, res) => {
    const result = await services.moderation.approve(req.user, Number(req.params.id));
    flashResult(req, result, (r) => (r.executor
      ? `Одобрено, исполнитель: ${r.executor.full_name || r.executor.name}`
      : 'Одобрено, исполнитель не найден — назначьте вручную'));
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/reject', async (req, res) => {
    const result = await services.moderation.reject(req.user, Number(req.params.id), req.body.reason);
    flashResult(req, result, 'Обращение отклонено');
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/request-info', async (req, res) => {
    const result = await services.moderation.requestInfo(req.user, Number(req.params.id), req.body.comment);
    flashResult(req, result, 'Запрошено дополнение у гражданина');
    res.redirect('/appeals/' + req.params.id);
  });

  // ----- Действия исполнителя
  router.post('/:id/accept', async (req, res) => {
    const result = await services.executor.accept(req.user, Number(req.params.id));
    flashResult(req, result, 'Обращение принято в работу');
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/answer', async (req, res) => {
    const result = await services.executor.prepareAnswer(req.user, {
      appealId: Number(req.params.id),
      text: req.body.text,
      attachments: parseAttachmentLines(req.body.attachment_lines),
    });
    flashResult(req, result, 'Ответ отправлен на согласование');
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/executor-request-info', async (req, res) => {
    const result = await services.executor.requestInfo(req.user, Number(req.params.id), req.body.comment);
    flashResult(req, result, 'У гражданина запрошено уточнение');
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/forward', async (req, res) => {
    const result = await services.executor.forward(req.user, Number(req.params.id), req.body.reason);
    flashResult(req, result, 'Обращение возвращено администратору');
    res.redirect('/appeals/' + req.params.id);
  });

  // ----- Согласование ответа
  router.post('/:id/approve-answer', async (req, res) => {
    const result = await services.answers.approve(req.user, Number(req.params.id));
    flashResult(req, result, 'Ответ согласован, обращение закрывается для оценки');
    res.redirect('/appeals/' + req.params.id);
  });

  router.post('/:id/return-answer', async (req, res) => {
    const result = await services.answers.returnForRevision(req.user, Number(req.params.id), req.body.comment);
    flashResult(req, result, 'Ответ возвращён исполнителю на доработку');
    res.redirect('/appeals/' + req.params.id);
  });

  // ----- Назначение администратором
  router.post('/:id/assign', async (req, res) => {
    const result = await services.admin.assignExecutor(req.user, {
      appealId: Number(req.params.id),
      executorId: req.body.executor_id,
    });
    flashResult(req, result, 'Исполнитель назначен');
    res.redirect('/appeals/' + req.params.id);
  });

  return router;
}
