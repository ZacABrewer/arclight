import { useQuery } from '@tanstack/react-query';
import type { NotificationPreviewRequest, NotificationSampleKind, NotificationTemplateEntry } from '@arclight/shared';
import {
  notificationRulesApi,
  notificationsApi,
  notificationTemplateLibraryApi,
  personalDestinationsApi,
  type NotificationRuleBody,
  type PersonalDestinationBody,
} from '../api/notifications.js';
import { settingsKeys, useInvalidatingMutation } from './settings-keys.js';
import { t } from '../i18n/index.js';

// Delivery logs, the template editor helpers and personal destinations. Connection deliveries
// sit under the notification list key so a save or a `settings` event refreshes them too.
export const notificationKeys = {
  deliveries: (id: number) => [...settingsKeys.notifications, 'deliveries', id] as const,
  templateMeta: ['notification-templates'] as const,
  preview: (body: NotificationPreviewRequest) => ['notification-preview', body] as const,
  // Rules sit under the connection list key: deleting a service changes their serviceIds.
  rules: [...settingsKeys.notifications, 'rules'] as const,
  ruleDeliveries: (id: number) => [...settingsKeys.notifications, 'rules', 'deliveries', id] as const,
  catalog: ['notification-catalog'] as const,
  recipientOptions: ['notification-recipient-options'] as const,
  library: ['notification-template-library'] as const,
  samples: (kind: NotificationSampleKind) => ['notification-samples', kind] as const,
  personalAll: (userId: number) => ['notification-destinations', userId] as const,
  personalOptions: (userId: number) => ['notification-destinations', userId, 'options'] as const,
  personalList: (userId: number) => ['notification-destinations', userId, 'list'] as const,
  personalDeliveries: (userId: number, id: number) => ['notification-destinations', userId, 'deliveries', id] as const,
};

export function useNotificationDeliveries(id: number | null) {
  return useQuery({
    queryKey: notificationKeys.deliveries(id ?? 0),
    queryFn: () => notificationsApi.deliveries(id!),
    enabled: id !== null,
    retry: false,
  });
}

export function useNotificationTemplateMeta() {
  return useQuery({ queryKey: notificationKeys.templateMeta, queryFn: notificationsApi.templateMeta, retry: false, staleTime: Infinity });
}

/** Live preview of a template; idle while `body` is null. Keeps the last result while typing. */
export function useNotificationPreview(body: NotificationPreviewRequest | null) {
  return useQuery({
    queryKey: notificationKeys.preview(body ?? { eventType: '' }),
    queryFn: () => notificationsApi.preview(body!),
    enabled: body !== null,
    retry: false,
    placeholderData: (prev) => prev,
  });
}

export function useNotificationRules() {
  return useQuery({ queryKey: notificationKeys.rules, queryFn: notificationRulesApi.list, retry: false });
}

export function useSaveNotificationRule() {
  return useInvalidatingMutation(
    ({ id, body }: { id?: number | undefined; body: NotificationRuleBody }) => (id ? notificationRulesApi.update(id, body) : notificationRulesApi.create(body)),
    [notificationKeys.rules],
    { silent: true },
  );
}

export function useDeleteNotificationRule() {
  return useInvalidatingMutation((id: number) => notificationRulesApi.remove(id), [notificationKeys.rules], { errorTitle: t('notify.rules.couldNotDelete') });
}

export function useNotificationRuleDeliveries(id: number | null) {
  return useQuery({
    queryKey: notificationKeys.ruleDeliveries(id ?? 0),
    queryFn: () => notificationRulesApi.deliveries(id!),
    enabled: id !== null,
    retry: false,
  });
}

/** Event catalog, variables and built-in text; static for the life of the page. */
export function useNotificationRecipientOptions(enabled = true) {
  return useQuery({ queryKey: notificationKeys.recipientOptions, queryFn: notificationRulesApi.recipientOptions, enabled, retry: false });
}

export function useNotificationCatalog() {
  return useQuery({ queryKey: notificationKeys.catalog, queryFn: notificationsApi.catalog, retry: false, staleTime: Infinity });
}

export function useNotificationSampleItems(kind: NotificationSampleKind | null) {
  return useQuery({
    queryKey: notificationKeys.samples(kind ?? 'movie'),
    queryFn: () => notificationsApi.sampleItems(kind!),
    enabled: kind !== null,
    retry: false,
    staleTime: 60_000,
  });
}

export function useTemplateLibrary() {
  return useQuery({ queryKey: notificationKeys.library, queryFn: notificationTemplateLibraryApi.get, retry: false });
}

/** Save one event's library entry; `null` resets it to the built-in design. */
export function useSaveTemplateLibraryEntry() {
  return useInvalidatingMutation(
    ({ key, entry }: { key: string; entry: NotificationTemplateEntry | null }) =>
      entry ? notificationTemplateLibraryApi.save(key, entry) : notificationTemplateLibraryApi.reset(key),
    [notificationKeys.library],
    { silent: true },
  );
}

export function usePersonalDestinationOptions(userId: number) {
  return useQuery({ queryKey: notificationKeys.personalOptions(userId), queryFn: () => personalDestinationsApi.options(userId), retry: false });
}

export function usePersonalDestinations(userId: number) {
  return useQuery({ queryKey: notificationKeys.personalList(userId), queryFn: () => personalDestinationsApi.list(userId), retry: false });
}

export function usePersonalDestinationDeliveries(userId: number, id: number | null) {
  return useQuery({
    queryKey: notificationKeys.personalDeliveries(userId, id ?? 0),
    queryFn: () => personalDestinationsApi.deliveries(userId, id!),
    enabled: id !== null,
    retry: false,
  });
}

export function useSavePersonalDestination(userId: number) {
  return useInvalidatingMutation(
    ({ id, body }: { id?: number | undefined; body: PersonalDestinationBody }) =>
      id ? personalDestinationsApi.update(userId, id, body) : personalDestinationsApi.create(userId, body),
    [notificationKeys.personalAll(userId)],
    { silent: true },
  );
}

export function useDeletePersonalDestination(userId: number) {
  return useInvalidatingMutation((id: number) => personalDestinationsApi.remove(userId, id), [notificationKeys.personalAll(userId)], {
    errorTitle: t('notify.personal.couldNotDelete'),
  });
}
