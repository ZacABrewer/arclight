import type { NotificationEvent } from '@arclight/notifications';
import type { AppContext, AppModule } from '../../app.js';
import { notificationsRoutes } from './routes.js';
import { NotificationsService } from './service.js';
import { EventTranslator } from './translate.js';
import { DownloadAlerts } from './download-alerts.js';
import { PersonalNotifications } from './personal.js';

export {
  NotificationsService,
  NotificationsError,
  wantsEvent,
  type AgentFactory,
  type ConnectionStatus,
  type DispatchOutcome,
  type LibraryEventListener,
  normalizeTemplates,
  previewTemplate,
} from './service.js';
export { PersonalNotifications, allowedEvents, isPrivateHost, privateTarget, publicError, PERSONAL_RATE_LIMIT_PER_MINUTE } from './personal.js';
export { DeliveryLog, RateLimiter, sendWithRetry, isRetryable, backoffMs, passesFilters, DELIVERY_LOG_SIZE } from './delivery.js';
export { EventTranslator, toMediaInfo, toEpisodeInfo, toFileInfo, releaseFrom } from './translate.js';
export * from './schema.js';
export { musicContextFromDb, audiobookContextFromDb } from './library-context.js';
export {
  migrateConnectionsToRules,
  eventsFromFlags,
  ruleWantsEvent,
  resolveTemplate,
  RULES_MIGRATED_KEY,
  RULE_EVENT_KEYS,
  TEMPLATE_ENTRY_KEYS,
} from './rules.js';
export { buildCatalog, renderPreview, sampleItems, sampleKindFor, sampleMediaFromLibrary } from './templates.js';
export { DownloadAlerts, DISK_SPACE_CHECKS, KILL_SWITCH_URGENT_MS } from './download-alerts.js';
export { isQuietAt, bypassesQuietHours } from './quiet-hours.js';

/** Every minute: deliver alerts held for quiet hours once they end, remind of long lockdowns. */
export const ALERTS_TICK_JOB = 'AlertsTick';

/** Health notifications are held back this long after start (download clients still booting). */
export const HEALTH_NOTIFICATION_GRACE_MS = 15 * 60_000;

// One service per app context so every module dispatches through the same instance (and the
// same per-connection failure state, which the health checks read).
const services = new WeakMap<AppContext, NotificationsService>();
const personals = new WeakMap<AppContext, PersonalNotifications>();

export function notificationsServiceFor(ctx: AppContext): NotificationsService {
  let service = services.get(ctx);
  if (!service) {
    service = new NotificationsService({ db: ctx.db, log: ctx.log.child({ module: 'notifications' }) });
    services.set(ctx, service);
    // Imports of watchlist titles reach the personal destinations of the users watching them.
    service.setLibraryListener(personalNotificationsFor(ctx));
  }
  return service;
}

/** Personal destinations; shares the delivery log and rate limits of the system service. */
export function personalNotificationsFor(ctx: AppContext): PersonalNotifications {
  let personal = personals.get(ctx);
  if (!personal) {
    const system = notificationsServiceFor(ctx);
    personal = personals.get(ctx);
    if (personal) return personal;
    personal = new PersonalNotifications({
      db: ctx.db,
      log: ctx.log.child({ module: 'notifications' }),
      deliveries: system.deliveryLog,
      limiter: system.limiter,
    });
    personals.set(ctx, personal);
  }
  return personal;
}

/**
 * Subscribe `service` to the bus: each translatable event becomes zero or more
 * NotificationEvents, dispatched without blocking the publisher. Returns an unsubscribe.
 */
export function attachNotificationBus(
  ctx: Pick<AppContext, 'bus' | 'log'>,
  service: Pick<NotificationsService, 'dispatch'>,
  translator: Pick<EventTranslator, 'translate'>,
): () => void {
  return ctx.bus.subscribe((event) => {
    let built: NotificationEvent[];
    try {
      built = translator.translate(event);
    } catch (err) {
      ctx.log.error({ err, event: event.type }, 'could not translate event for notifications');
      return;
    }
    for (const n of built) {
      service.dispatch(n).catch((err: unknown) => ctx.log.error({ err, event: n.type }, 'notification dispatch failed'));
    }
  });
}

export interface NotificationsModuleOptions {
  /** See `TranslatorOptions.translateImported`. Default true. */
  translateImported?: boolean;
}

/** Variant for app.ts: lets the wiring take over import notifications from the bus. */
export const notificationsModuleWith =
  (opts: NotificationsModuleOptions): AppModule =>
  (ctx) =>
  async (app) => {
    const service = notificationsServiceFor(ctx);
    const personal = personalNotificationsFor(ctx);
    await app.register(notificationsRoutes(service, personal));
    const translator = new EventTranslator({
      db: ctx.db,
      log: ctx.log.child({ module: 'notifications' }),
      healthGraceUntil: new Date(ctx.startedAt.getTime() + HEALTH_NOTIFICATION_GRACE_MS),
      ...(opts.translateImported !== undefined ? { translateImported: opts.translateImported } : {}),
    });
    const unsubscribe = attachNotificationBus(ctx, service, translator);
    const downloadAlerts = new DownloadAlerts({ db: ctx.db, log: ctx.log.child({ module: 'notifications' }) });
    const unsubscribeAlerts = attachNotificationBus(ctx, service, downloadAlerts);
    app.addHook('onClose', async () => {
      unsubscribe();
      unsubscribeAlerts();
    });
    ctx.scheduler.register({
      name: ALERTS_TICK_JOB,
      cron: '* * * * *',
      handler: async () => {
        for (const event of downloadAlerts.tick()) await service.dispatch(event);
        const delivered = (await service.flushHeld()) + (await personal.flushHeld());
        return delivered > 0 ? `delivered ${delivered} held alert(s)` : undefined;
      },
    });
  };

export const notificationsModule: AppModule = notificationsModuleWith({});
