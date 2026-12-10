// Проверка роли для веб-маршрутов. Роль уже перечитана из БД middleware в
// server.js, поэтому сравнение не опирается на данные сессии.
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).type('text/plain; charset=utf-8').send('Недостаточно прав');
    }
    next();
  };
}

// Административные разделы целиком: даже чтение журнала и справочников
// доступно только роли admin.
export const adminOnly = requireRole('admin');
