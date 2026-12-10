// Сборка сервисов. Один и тот же набор будет использовать веб-панель и бот
// этапа 2; тесты подменяют repo, notifier, audit и now.

import defaultRepo from '../db/repos.js';
import { OutboxNotifier } from './Notifier.js';
import { AuditLog } from './AuditLog.js';
import { AppealRouter } from './AppealRouter.js';
import { UserDirectory } from './UserDirectory.js';
import { ConsentService } from './ConsentService.js';
import { CitizenProfileService } from './CitizenProfileService.js';
import { AppealService } from './AppealService.js';
import { ModerationService } from './ModerationService.js';
import { ExecutorService } from './ExecutorService.js';
import { AnswerService } from './AnswerService.js';
import { RatingService } from './RatingService.js';
import { AdminService } from './AdminService.js';
import { EscalationService } from './EscalationService.js';
import { StatsService } from './StatsService.js';

export function createServices({ repo = defaultRepo, notifier = null, audit = null, now = () => new Date(), log = console } = {}) {
  const n = notifier ?? new OutboxNotifier({ repo, log });
  const a = audit ?? new AuditLog({ repo, log });
  const deps = { repo, notifier: n, audit: a, now, log };
  const router = new AppealRouter({ repo, log });

  return {
    repo,
    notifier: n,
    audit: a,
    router,
    userDirectory: new UserDirectory(deps),
    consent: new ConsentService({ repo, now }),
    profile: new CitizenProfileService({ repo, audit: a, now }),
    appeals: new AppealService({ repo, notifier: n, audit: a, now }),
    moderation: new ModerationService({ repo, router, notifier: n, audit: a, now }),
    executor: new ExecutorService({ repo, notifier: n, audit: a, now }),
    answers: new AnswerService({ repo, notifier: n, audit: a, now }),
    ratings: new RatingService({ repo, audit: a, now }),
    admin: new AdminService({ repo, notifier: n, audit: a, now }),
    escalation: new EscalationService({ repo, notifier: n, audit: a, now }),
    stats: new StatsService({ repo, now }),
  };
}

export default createServices;
