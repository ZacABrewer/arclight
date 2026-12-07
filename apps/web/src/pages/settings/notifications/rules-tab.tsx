import { useId, useMemo, useState } from 'react';
import { NotificationFilters, channelOf, type NotificationRecipients, type NotificationRuleTestResult, type NotificationTemplateEntries, type QuietHoursSettings } from '@arclight/shared';
import { ApiError, errorMessage } from '../../../api/client.js';
import { notificationRulesApi, type Notification, type NotificationRuleBody, type NotificationRuleRow } from '../../../api/notifications.js';
import { Button, Checkbox, Chip, ErrorBlock, Field, FormRow, Input, Modal, Skeleton, Tabs, Tag, Toggle } from '../../../arclight/index.js';
import { ConfirmDialog } from '../../../components/forms/confirm-dialog.js';
import { TagPicker } from '../../../components/forms/tag-picker.js';
import { TestButton, type TestOutcome } from '../../../components/forms/test-result.js';
import { useClientListSearch } from '../../../components/list-search.js';
import { DeliveryLog, DeliveryStatusLine } from '../../../features/notifications/delivery-log.js';
import { FiltersEditor, filtersOf } from '../../../features/notifications/filters-editor.js';
import { RecipientsEditor } from '../../../features/notifications/recipients-editor.js';
import { QuietHoursOverride } from '../../../features/notifications/quiet-hours-override.js';
import { countEvents, customizedKeys, eventKeyLabel, eventsByGroup, isEventOn, setEntry, setEvents } from '../../../features/notifications/catalog.js';
import { TemplateEntryEditor, TemplateEventList } from '../../../features/notifications/template-designer.js';
import { useDeleteNotificationRule, useNotificationCatalog, useNotificationRuleDeliveries, useNotificationRules, useSaveNotificationRule } from '../../../hooks/notifications.js';
import { useNotificationList } from '../../../hooks/settings.js';
import { t } from '../../../i18n/index.js';
import { isLocalTime } from './alert-settings-section.js';
import { AddServiceFlow, ServiceBadge, statusOf } from './services-tab.js';
import { AddCard, CardGrid, EditorFooter, ItemCard, PendingApiNotice, SaveError, SettingsListSearch, SettingsSection } from '../shared.js';

// Settings > Notifications > Notifications: which events go to which services. Each
// notification picks events from the catalog, the services to send through, filters, quiet
// hours and (rarely) its own template overrides on top of the template library.

export interface RuleDraft {
  name: string;
  enabled: boolean;
  events: string[];
  serviceIds: number[];
  filters: NotificationFilters;
  tags: number[];
  includeHealthWarnings: boolean;
  respectQuietHours: boolean;
  quietHours: QuietHoursSettings | null;
  templates: NotificationTemplateEntries;
  recipients: NotificationRecipients;
}

export function ruleDraftOf(rule: NotificationRuleRow | null): RuleDraft {
  return {
    name: rule?.name ?? '',
    enabled: rule?.enabled ?? true,
    events: [...(rule?.events ?? [])],
    serviceIds: [...(rule?.serviceIds ?? [])],
    filters: filtersOf(rule?.filters),
    tags: [...(rule?.tags ?? [])],
    includeHealthWarnings: rule?.includeHealthWarnings ?? false,
    respectQuietHours: rule?.respectQuietHours ?? true,
    quietHours: rule?.quietHours ?? null,
    templates: rule?.templates ?? {},
    recipients: { userIds: [...(rule?.recipients?.userIds ?? [])], emails: [...(rule?.recipients?.emails ?? [])] },
  };
}

/** The rule's test results as the Test button shows them. */
export function ruleTestOutcome(results: NotificationRuleTestResult): TestOutcome {
  if (results.length === 0) return { ok: false, warnings: [], errors: [t('notify.rules.testNoServices')] };
  const failed = results.filter((r) => !r.ok);
  return {
    ok: failed.length === 0,
    warnings: [],
    errors: failed.map((r) => `${r.name}: ${r.message ?? t('notify.rules.testFailed')}${r.code ? ` (${r.code})` : ''}`),
  };
}

/** The picked services that send email (they use the notification's recipients). */
export function emailServicesOf(services: readonly Notification[], ids: readonly number[]): Notification[] {
  return services.filter((s) => ids.includes(s.id) && channelOf(s.implementation) === 'email');
}

/** Whether every one of these email services has a To / Cc / Bcc list of its own to fall back on. */
export function hasFallbackRecipients(services: readonly Notification[]): boolean {
  const listed = (v: unknown) => Array.isArray(v) && v.length > 0;
  return services.length > 0 && services.every((s) => listed(s.settings?.['to']) || listed(s.settings?.['cc']) || listed(s.settings?.['bcc']));
}

function toggle<T>(list: readonly T[], item: T, on: boolean): T[] {
  return on ? (list.includes(item) ? [...list] : [...list, item]) : list.filter((x) => x !== item);
}

/** Grouped event checkboxes with a whole-group toggle per group. */
export function EventPicker({ value, onChange }: { value: readonly string[]; onChange: (next: string[]) => void }) {
  const groups = useMemo(() => eventsByGroup(), []);
  return (
    <div className="al-event-picker">
      {groups.map((g) => {
        const keys = g.events.map((e) => e.key);
        const on = keys.filter((k) => isEventOn(value, k)).length;
        return (
          <fieldset key={g.group} className="al-event-flags al-event-group">
            <legend className="al-event-group__head">
              <Checkbox
                label={t('notify.rules.allGroup', { group: g.group })}
                checked={on === keys.length}
                indeterminate={on > 0 && on < keys.length}
                onChange={(e) => onChange(setEvents(value, keys, e.currentTarget.checked))}
              />
            </legend>
            <div className="al-check-grid" role="group" aria-label={g.group}>
              {g.events.map((e) => (
                <Checkbox key={e.key} label={e.label} checked={isEventOn(value, e.key)} onChange={(ev) => onChange(setEvents(value, [e.key], ev.currentTarget.checked))} />
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** Service chips: toggle which services a notification sends through. */
export function ServicePicker({
  services,
  value,
  onChange,
  onAdd,
}: {
  services: readonly Notification[];
  value: readonly number[];
  onChange: (next: number[]) => void;
  onAdd: () => void;
}) {
  const missing = value.filter((id) => !services.some((s) => s.id === id));
  return (
    <div className="al-service-picker">
      {services.length === 0 ? <p className="al-caption">{t('notify.rules.noServices')}</p> : null}
      <div className="al-tag-toggles" role="group" aria-label={t('notify.rules.services')}>
        {services.map((s) => {
          const on = value.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              className="al-tag al-tag-toggle al-service-chip"
              aria-pressed={on}
              aria-label={s.name}
              title={`${s.implementation} · ${t(`notify.services.channel.${channelOf(s.implementation)}`)}`}
              onClick={() => onChange(toggle(value, s.id, !on))}
            >
              <ServiceBadge kind={s.implementation} />
              <span>{s.name}</span>
              {s.enabled === false ? <span className="al-service-chip__off">{t('common.disabled')}</span> : null}
            </button>
          );
        })}
        {missing.map((id) => (
          <button key={id} type="button" className="al-tag al-tag-toggle" aria-pressed onClick={() => onChange(toggle(value, id, false))}>
            {t('notify.rules.missingService', { id })}
          </button>
        ))}
        <button type="button" className="al-tag al-tag-toggle al-service-chip--add" onClick={onAdd}>
          + {t('notify.services.add')}
        </button>
      </div>
    </div>
  );
}

function RuleTemplates({ value, onChange }: { value: NotificationTemplateEntries; onChange: (next: NotificationTemplateEntries) => void }) {
  const catalog = useNotificationCatalog();
  const [key, setKey] = useState('default');
  const customized = useMemo(() => customizedKeys(value), [value]);
  if (catalog.isPending) return <Skeleton lines={4} />;
  if (catalog.isError) {
    return (
      <ErrorBlock title={t('notify.templates.couldNotLoad')} onRetry={() => void catalog.refetch()}>
        {errorMessage(catalog.error)}
      </ErrorBlock>
    );
  }
  return (
    <div className="al-notify-section">
      <p className="al-caption">{t('notify.rules.templatesIntro')}</p>
      <div className="al-tpl-layout al-tpl-layout--compact">
        <TemplateEventList selected={key} onSelect={setKey} customized={customized} />
        <div className="al-tpl-pane">
          <div className="al-tpl-pane__head">
            <h3 className="al-tpl-pane__title">{eventKeyLabel(key)}</h3>
            {customized.has(key) ? (
              <Button size="sm" variant="ghost" onClick={() => onChange(setEntry(value, key, null))}>
                {t('notify.rules.removeOverride')}
              </Button>
            ) : null}
          </div>
          <TemplateEntryEditor key={key} eventKey={key} value={value[key] ?? {}} onChange={(entry) => onChange(setEntry(value, key, entry))} catalog={catalog.data} fallback="library" />
        </div>
      </div>
    </div>
  );
}

function RuleLog({ rule }: { rule: NotificationRuleRow }) {
  const deliveries = useNotificationRuleDeliveries(rule.id);
  return <DeliveryLog query={deliveries} status={statusOf(rule)} />;
}

export function RuleEditor({ rule, onClose }: { rule: NotificationRuleRow | null; onClose: () => void }) {
  const id = useId();
  const services = useNotificationList();
  const save = useSaveNotificationRule();
  const remove = useDeleteNotificationRule();
  const [draft, setDraft] = useState<RuleDraft>(() => ruleDraftOf(rule));
  const [tab, setTab] = useState('general');
  const [nameError, setNameError] = useState<string | undefined>();
  const [addingService, setAddingService] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = (next: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...next }));
  const quietError = draft.quietHours && (!isLocalTime(draft.quietHours.start) || !isLocalTime(draft.quietHours.end));
  const wantsHealth = draft.events.includes('healthIssue');
  const emailServices = emailServicesOf(services.data ?? [], draft.serviceIds);

  const submit = () => {
    if (!draft.name.trim()) {
      setNameError(t('notify.rules.nameRequired'));
      setTab('general');
      return;
    }
    if (quietError) {
      setTab('delivery');
      return;
    }
    const body: NotificationRuleBody = { ...draft, name: draft.name.trim() };
    save.mutate({ id: rule?.id, body }, { onSuccess: onClose });
  };

  const general = (
    <div className="al-notification-editor">
      <Field label={t('common.name')} htmlFor={`${id}-name`} error={nameError}>
        <Input
          id={`${id}-name`}
          value={draft.name}
          maxLength={100}
          invalid={nameError ? true : undefined}
          onChange={(e) => {
            setNameError(undefined);
            patch({ name: e.currentTarget.value });
          }}
        />
      </Field>
      <FormRow label={t('notify.rules.enabled')} captionInline>
        <Toggle aria-label={t('notify.rules.enabled')} checked={draft.enabled} onChange={(e) => patch({ enabled: e.currentTarget.checked })} />
      </FormRow>
      <fieldset className="al-event-flags">
        <legend className="al-label">{t('notify.rules.services')}</legend>
        {services.isPending ? (
          <Skeleton lines={1} />
        ) : (
          <ServicePicker services={services.data ?? []} value={draft.serviceIds} onChange={(serviceIds) => patch({ serviceIds })} onAdd={() => setAddingService(true)} />
        )}
        <p className="al-caption">{t('notify.rules.servicesHint')}</p>
      </fieldset>
      {emailServices.length > 0 ? (
        <RecipientsEditor value={draft.recipients} onChange={(recipients) => patch({ recipients })} fallback={hasFallbackRecipients(emailServices)} />
      ) : null}
      <fieldset className="al-event-flags">
        <legend className="al-label">{t('notify.rules.events')}</legend>
        <EventPicker value={draft.events} onChange={(events) => patch({ events })} />
        {wantsHealth ? (
          <Checkbox label={t('notify.rules.includeHealthWarnings')} checked={draft.includeHealthWarnings} onChange={(e) => patch({ includeHealthWarnings: e.currentTarget.checked })} />
        ) : null}
        <p className="al-caption">{t('settings.notifications.sitewideEveryUsersRequestsAnd')}</p>
      </fieldset>
      <Field label={t('common.tags')} hint={t('settings.notifications.onlyNotifyForItemsWith')}>
        <TagPicker value={draft.tags} onChange={(tags) => patch({ tags })} />
      </Field>
    </div>
  );

  return (
    <>
      <Modal
        open
        size={1100}
        onClose={onClose}
        title={rule ? t('settings.notifications.editName', { name: rule.name }) : t('notify.rules.add')}
        footer={
          <EditorFooter
            onCancel={onClose}
            onSave={submit}
            saving={save.isPending}
            onDelete={rule ? () => setConfirmDelete(true) : undefined}
            extra={rule ? <TestButton onTest={async () => ruleTestOutcome(await notificationRulesApi.test(rule.id))} /> : undefined}
          />
        }
      >
        <Tabs
          aria-label={t('notify.editor.sections')}
          value={tab}
          onChange={setTab}
          className="al-notification-tabs"
          tabs={[
            { id: 'general', label: t('notify.editor.general'), content: general },
            { id: 'filters', label: t('notify.editor.filters'), content: <FiltersEditor value={draft.filters} onChange={(filters) => patch({ filters })} /> },
            {
              id: 'delivery',
              label: t('settings.notifications.delivery'),
              content: (
                <div className="al-notify-section">
                  <Checkbox
                    label={t('settings.notifications.respectQuietHours')}
                    hint={t('settings.notifications.respectQuietHoursHint')}
                    checked={draft.respectQuietHours}
                    onChange={(e) => patch({ respectQuietHours: e.currentTarget.checked })}
                  />
                  <QuietHoursOverride value={draft.quietHours} onChange={(quietHours) => patch({ quietHours })} />
                  {quietError ? <p className="al-inline-error">{t('settings.notifications.alerts.useHhMm')}</p> : null}
                  {!draft.respectQuietHours ? <p className="al-caption">{t('notify.delivery.quietIgnored')}</p> : null}
                </div>
              ),
            },
            { id: 'templates', label: t('notify.editor.templates'), content: <RuleTemplates value={draft.templates} onChange={(templates) => patch({ templates })} /> },
            ...(rule ? [{ id: 'log', label: t('notify.editor.log'), content: <RuleLog rule={rule} /> }] : []),
          ]}
        />
        <SaveError error={save.error} />
      </Modal>
      {addingService ? (
        <AddServiceFlow onClose={() => setAddingService(false)} onCreated={(service) => setDraft((d) => ({ ...d, serviceIds: toggle(d.serviceIds, service.id, true) }))} />
      ) : null}
      {rule ? (
        <ConfirmDialog
          open={confirmDelete}
          title={t('settings.notifications.deleteName', { name: rule.name })}
          confirmLabel={t('settings.notifications.deleteNotification')}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await remove.mutateAsync(rule.id);
            onClose();
          }}
        >
          {t('notify.rules.deleteBody')}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function RuleCard({ rule, services, onEdit }: { rule: NotificationRuleRow; services: readonly Notification[]; onEdit: () => void }) {
  const status = statusOf(rule);
  const failing = (status?.consecutiveFailures ?? 0) > 0;
  const events = countEvents(rule.events);
  const names = rule.serviceIds.map((sid) => services.find((s) => s.id === sid)?.name).filter((n): n is string => !!n);
  const shown = rule.events.slice(0, 4);
  return (
    <ItemCard
      title={rule.name}
      onClick={onEdit}
      muted={!rule.enabled}
      status={
        !rule.enabled ? (
          <Chip tone="muted">{t('common.disabled')}</Chip>
        ) : failing ? (
          <Chip tone="danger">{t('notify.status.failing')}</Chip>
        ) : names.length === 0 ? (
          <Chip tone="warn">{t('notify.rules.noServicesChip')}</Chip>
        ) : rule.events.length === 0 ? (
          <Chip tone="warn">{t('settings.notifications.noEvents')}</Chip>
        ) : null
      }
      actions={
        <>
          <TestButton size="sm" onTest={async () => ruleTestOutcome(await notificationRulesApi.test(rule.id))} />
          <Button size="sm" variant="secondary" onClick={onEdit} aria-label={t('settings.notifications.editName', { name: rule.name })}>
            {t('common.edit')}
          </Button>
        </>
      }
    >
      <span className="al-card-line">{names.length ? t('notify.rules.via', { services: names.join(', ') }) : t('notify.rules.noServicesLine')}</span>
      {failing ? (
        <span className="al-card-line">
          <DeliveryStatusLine status={status} />
        </span>
      ) : null}
      {shown.map((k) => (
        <Tag key={k}>{eventKeyLabel(k)}</Tag>
      ))}
      {rule.events.length > shown.length ? <Tag>{t('notify.rules.more', { count: rule.events.length - shown.length })}</Tag> : null}
      <span className="al-card-line al-caption">{t('notify.rules.eventCount', { count: events })}</span>
    </ItemCard>
  );
}

export function RulesTab({ adding, onAddingChange }: { adding: boolean; onAddingChange: (open: boolean) => void }) {
  const rules = useNotificationRules();
  const services = useNotificationList();
  const [editing, setEditing] = useState<NotificationRuleRow | null>(null);
  const search = useClientListSearch(rules.data, (r) => [
    r.name,
    r.events.map(eventKeyLabel),
    r.serviceIds.map((sid) => services.data?.find((s) => s.id === sid)?.name),
  ]);
  const pending = rules.error instanceof ApiError && rules.error.status === 404;

  return (
    <>
      <SettingsSection label={t('notify.rules.title')} {...(rules.data ? { count: rules.data.length } : {})}>
        <p className="al-caption al-notify-intro">{t('notify.rules.intro')}</p>
        {rules.isPending ? (
          <Skeleton lines={3} />
        ) : pending ? (
          <PendingApiNotice what={t('settings.notifications.notifications')} />
        ) : rules.isError ? (
          <ErrorBlock title={t('settings.notifications.couldNotLoadNotifications')} onRetry={() => void rules.refetch()}>
            {errorMessage(rules.error)}
          </ErrorBlock>
        ) : (
          <SettingsListSearch search={search}>
            <CardGrid label={t('notify.rules.title')}>
              {(search.rows ?? []).map((r) => (
                <RuleCard key={r.id} rule={r} services={services.data ?? []} onEdit={() => setEditing(r)} />
              ))}
              <AddCard label={t('notify.rules.add')} onClick={() => onAddingChange(true)} />
            </CardGrid>
          </SettingsListSearch>
        )}
      </SettingsSection>
      {adding ? <RuleEditor rule={null} onClose={() => onAddingChange(false)} /> : null}
      {editing ? <RuleEditor key={editing.id} rule={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
