// Небольшое поведение поверх серверных страниц. Всё работает и без этого файла:
// формы и ссылки остаются обычными. Скрипт добавляет смену темы и автоскрытие
// всплывающих сообщений.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const root = document.documentElement;

  // ----- Тема: выбор запоминается, без выбора — как в системе
  const themeBtn = $('#theme-toggle');
  const effectiveTheme = () => root.dataset.theme
    || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const labelTheme = () => {
    if (!themeBtn) return;
    const t = effectiveTheme() === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';
    themeBtn.title = t;
    themeBtn.setAttribute('aria-label', t);
  };
  labelTheme();
  themeBtn?.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* приватный режим */ }
    labelTheme();
  });

  // ----- Всплывающее сообщение исчезает само, но по клику — сразу
  for (const flash of document.querySelectorAll('.flash')) {
    const hide = () => {
      flash.classList.add('is-hiding');
      setTimeout(() => flash.remove(), 300);
    };
    const timer = setTimeout(hide, 6000);
    flash.addEventListener('click', () => { clearTimeout(timer); hide(); });
  }

  // ----- Подтверждение необратимых действий
  for (const form of document.querySelectorAll('form[data-confirm]')) {
    form.addEventListener('submit', (e) => {
      if (!confirm(form.dataset.confirm)) e.preventDefault();
    });
  }
})();
