import { useId, useMemo, useState } from 'react';
import { NOTIFICATION_MAX_ATTEMPTS, NOTIFICATION_MAX_RATE_PER_MINUTE, channelOf, type NotificationDeliveryStatus, type QuietHoursSettings } from '@arclight/shared';
import { ApiError, errorMessage } from '../../../api/client.js';
import {
  fromNotificationForm,
  notificationFormFields,
  notificationsApi,
  toNotificationForm,
  type Notification,
  type NotificationInput,
  type NotificationSchema,
} from '../../../api/notifications.js';
import { Button, Chip, ErrorBlock, FormRow, Input, Modal, Skeleton, Tabs, Toggle } from '../../../arclight/index.js';
import { ConfirmDialog } from '../../../components/forms/confirm-dialog.js';
import { SchemaForm, useSchemaForm } from '../../../components/forms/schema-form.js';
import { tagRenderer } from '../../../components/forms/tag-picker.js';
import { TestButton } from '../../../components/forms/test-result.js';
import type { FieldDefinition, FormValues } from '../../../components/forms/types.js';
import { useClientListSearch } from '../../../components/list-search.js';
import { useResourceBulk } from '../../../components/resource-bulk-actions.js';
import { DeliveryLog, DeliveryStatusLine } from '../../../features/notifications/delivery-log.js';
import { notificationTestOutcome } from '../../../features/notifications/labels.js';
import { useNotificationDeliveries, useNotificationRules } from '../../../hooks/notifications.js';
import { useDeleteNotification, useNotificationList, useNotificationSchema, useSaveNotification } from '../../../hooks/settings.js';
import { t } from '../../../i18n/index.js';
import { isLocalTime } from './alert-settings-section.js';
import { AddCard, CardGrid, EditorFooter, ItemCard, PendingApiNotice, SaveError, SettingsListSearch, SettingsSection, type ItemCardSelect } from '../shared.js';

// Settings > Notifications > Services: the connections notifications send through (Discord,
// email, Telegram...). Only connection settings and delivery options (rate limit, retries);
// which events go where lives on the notifications themselves.

const NAME_FIELD: FieldDefinition = { name: 'name', get label() { return t('common.name'); }, type: 'text', required: true };

/**
 * Delivery options of a connection, with the api defaults for older rows. `quietHours` and
 * `templates` are legacy on services (notifications own them now) and kept for old callers.
 */
export function deliveryOptionsOf(source: Record<string, unknown>): {
  quietHours: QuietHoursSettings | null;
  rateLimitPerMinute: number;
  maxAttempts: number;
} {
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  return {
    quietHours: source.quietHours && typeof source.quietHours === 'object' ? (source.quietHours as QuietHoursSettings) : null,
    rateLimitPerMinute: num(source.rateLimitPerMinute, 0),
    maxAttempts: num(source.maxAttempts, 3),
  };
}

/** Problems in the Delivery tab, keyed by field (empty when it can be saved). */
export function deliveryErrors(values: Record<string, unknown>): Record<string, string> {
  const d = deliveryOptionsOf(values);
  const errors: Record<string, string> = {};
  if (!Number.isInteger(d.rateLimitPerMinute) || d.rateLimitPerMinute < 0 || d.rateLimitPerMinute > NOTIFICATION_MAX_RATE_PER_MINUTE) {
    errors.rateLimitPerMinute = t('notify.delivery.rateRange', { max: NOTIFICATION_MAX_RATE_PER_MINUTE });
  }
  if (!Number.isInteger(d.maxAttempts) || d.maxAttempts < 1 || d.maxAttempts > NOTIFICATION_MAX_ATTEMPTS) {
    errors.maxAttempts = t('notify.delivery.attemptsRange', { max: NOTIFICATION_MAX_ATTEMPTS });
  }
  if (d.quietHours && (!isLocalTime(d.quietHours.start) || !isLocalTime(d.quietHours.end))) errors.quietHours = t('settings.notifications.alerts.useHhMm');
  return errors;
}

/** The delivery health a connection or notification row carries, when the api sent one. */
export function statusOf(source: Record<string, unknown>): NotificationDeliveryStatus | undefined {
  const s = source.status;
  return s && typeof s === 'object' && typeof (s as NotificationDeliveryStatus).consecutiveFailures === 'number' ? (s as NotificationDeliveryStatus) : undefined;
}

/** "Email" / "Message" / "Raw event": which template a service kind uses. */
export function channelLabel(kind: string): string {
  return t(`notify.services.channel.${channelOf(kind)}`);
}

/** Two-letter badge standing in for a service icon. */
export function ServiceBadge({ kind }: { kind: string }) {
  const letters = kind.replace(/[^a-z]/gi, '').slice(0, 2);
  return (
    <span className={`al-service-badge al-service-badge--${channelOf(kind)}`} aria-hidden="true">
      {letters.charAt(0).toUpperCase() + letters.slice(1)}
    </span>
  );
}

function NumberRow({
  label,
  caption,
  value,
  error,
  min,
  max,
  onChange,
}: {
  label: string;
  caption: string;
  value: number;
  error?: string | undefined;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <FormRow label={label} htmlFor={id} caption={caption} error={error}>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        mono
        className="al-input--num"
        min={min}
        max={max}
        value={Number.isFinite(value) ? String(value) : ''}
        invalid={error ? true : undefined}
        onChange={(e) => onChange(e.currentTarget.value === '' ? Number.NaN : Number(e.currentTarget.value))}
      />
    </FormRow>
  );
}

function ServiceLog({ id, status }: { id: number; status: NotificationDeliveryStatus | undefined }) {
  const deliveries = useNotificationDeliveries(id);
  return <DeliveryLog query={deliveries} status={status} />;
}

function toBody(values: FormValues, schema: NotificationSchema | undefined): NotificationInput {
  const { id: _id, status: _status, ...rest } = fromNotificationForm(values, schema?.fields ?? []);
  return rest as NotificationInput;
}

export type ServiceEditing = { notification: Notification; schema: NotificationSchema | undefined } | { schema: NotificationSchema };

export function ServiceEditor({ editing, onClose, onSaved }: { editing: ServiceEditing; onClose: () => void; onSaved?: ((service: Notification) => void) | undefined }) {
  const existing = 'notification' in editing ? editing.notification : null;
  const fields = useMemo<FieldDefinition[]>(() => {
    const defs = notificationFormFields(editing.schema?.fields ?? []).filter((f) => f.name !== 'tags');
    return defs.some((f) => f.name === 'name') ? defs : [NAME_FIELD, ...defs];
  }, [editing.schema]);
  const base = toNotificationForm(
    (existing ?? { ...editing.schema!.template, name: editing.schema!.template.name || editing.schema!.implementationName }) as FormValues,
    editing.schema?.fields ?? [],
  );
  const form = useSchemaForm(fields, base);
  const save = useSaveNotification();
  const remove = useDeleteNotification();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tab, setTab] = useState('general');
  const delivery = deliveryOptionsOf(form.values);
  const dErrors = deliveryErrors({ ...form.values, quietHours: null });
  const patch = (next: FormValues) => form.setValues({ ...form.values, ...next });
  const implementation = existing?.implementation ?? editing.schema?.implementation ?? '';

  const submit = () => {
    if (!form.validate()) {
      setTab('general');
      return;
    }
    if (Object.keys(dErrors).length) {
      setTab('delivery');
      return;
    }
    save.mutate(
      { id: existing?.id, body: toBody(form.values, editing.schema) },
      {
        onSuccess: (saved) => {
          onSaved?.(saved);
          onClose();
        },
      },
    );
  };

  const general = (
    <div className="al-notification-editor">
      <FormRow label={t('notify.services.enabled')} caption={t('notify.services.enabledCaption')} captionInline>
        <Toggle aria-label={t('notify.services.enabled')} checked={form.values.enabled !== false} onChange={(e) => patch({ enabled: e.currentTarget.checked })} />
      </FormRow>
      <SchemaForm fields={fields} values={form.values} errors={form.errors} onChange={form.setValues} renderers={{ tags: tagRenderer }} />
      <p className="al-caption">{t('notify.services.channelHint', { channel: channelLabel(implementation) })}</p>
    </div>
  );

  return (
    <>
      <Modal
        open
        size={640}
        onClose={onClose}
        title={existing ? t('settings.notifications.editName', { name: existing.name }) : t('settings.notifications.addValue', { value: editing.schema?.implementationName ?? 'service' })}
        footer={
          <EditorFooter
            onCancel={onClose}
            onSave={submit}
            saving={save.isPending}
            onDelete={existing ? () => setConfirmDelete(true) : undefined}
            extra={
              <TestButton
                beforeTest={() => {
                  const ok = form.validate();
                  if (!ok) setTab('general');
                  return ok;
                }}
                onTest={async () => notificationTestOutcome(await notificationsApi.test({ ...toBody(form.values, editing.schema), ...(existing ? { id: existing.id } : {}) }))}
              />
            }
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
            {
              id: 'delivery',
              label: t('settings.notifications.delivery'),
              content: (
                <div className="al-notify-section">
                  <div className="al-form-grid">
                    <NumberRow
                      label={t('notify.delivery.rateLimit')}
                      caption={t('notify.delivery.rateLimitCaption')}
                      value={delivery.rateLimitPerMinute}
                      min={0}
                      max={NOTIFICATION_MAX_RATE_PER_MINUTE}
                      error={dErrors.rateLimitPerMinute}
                      onChange={(rateLimitPerMinute) => patch({ rateLimitPerMinute })}
                    />
                    <NumberRow
                      label={t('notify.delivery.maxAttempts')}
                      caption={t('notify.delivery.maxAttemptsCaption')}
                      value={delivery.maxAttempts}
                      min={1}
                      max={NOTIFICATION_MAX_ATTEMPTS}
                      error={dErrors.maxAttempts}
                      onChange={(maxAttempts) => patch({ maxAttempts })}
                    />
                  </div>
                </div>
              ),
            },
            ...(existing ? [{ id: 'log', label: t('notify.editor.log'), content: <ServiceLog id={existing.id} status={statusOf(existing)} /> }] : []),
          ]}
        />
        <SaveError error={save.error} />
      </Modal>
      {existing ? (
        <ConfirmDialog
          open={confirmDelete}
          title={t('settings.notifications.deleteName', { name: existing.name })}
          confirmLabel={t('notify.services.delete')}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await remove.mutateAsync(existing.id);
            onClose();
          }}
        >
          {t('notify.services.deleteBody')}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** The "pick a service type" dialog. */
export function ServiceTypeChooser({ onPick, onClose }: { onPick: (schema: NotificationSchema) => void; onClose: () => void }) {
  const schemas = useNotificationSchema();
  return (
    <Modal open size={640} onClose={onClose} title={t('notify.services.add')}>
      {schemas.isPending ? (
        <Skeleton lines={4} />
      ) : schemas.isError ? (
        schemas.error instanceof ApiError && schemas.error.status === 404 ? (
          <PendingApiNotice what={t('settings.notifications.notifications')} />
        ) : (
          <ErrorBlock title={t('settings.notifications.couldNotLoadConnectionTypes')}>{errorMessage(schemas.error)}</ErrorBlock>
        )
      ) : (
        <div className="al-chooser" role="list" aria-label={t('notify.services.types')}>
          {schemas.data.map((s) => (
            <div role="listitem" key={s.implementation}>
              <button type="button" className="al-chooser__item" onClick={() => onPick(s)}>
                <span className="al-chooser__top">
                  <ServiceBadge kind={s.implementation} />
                  <span className="al-chooser__name">{s.implementationName}</span>
                </span>
                {s.description ? <span className="al-chooser__desc">{s.description}</span> : null}
                <span className="al-chooser__desc">{channelLabel(s.implementation)}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Chooser, then editor: adds a service and reports it (the notification editor's shortcut). */
export function AddServiceFlow({ onClose, onCreated }: { onClose: () => void; onCreated?: ((service: Notification) => void) | undefined }) {
  const [schema, setSchema] = useState<NotificationSchema | null>(null);
  if (!schema) return <ServiceTypeChooser onClose={onClose} onPick={setSchema} />;
  return <ServiceEditor key={schema.implementation} editing={{ schema }} onClose={onClose} onSaved={onCreated} />;
}

function ServiceCard({
  service: n,
  schema,
  usedBy,
  onEdit,
  select,
}: {
  service: Notification;
  schema: NotificationSchema | undefined;
  usedBy: number;
  onEdit: () => void;
  select?: ItemCardSelect | undefined;
}) {
  const status = statusOf(n);
  const failing = (status?.consecutiveFailures ?? 0) > 0;
  return (
    <ItemCard
      title={n.name}
      onClick={onEdit}
      select={select}
      muted={n.enabled === false}
      status={n.enabled === false ? <Chip tone="muted">{t('common.disabled')}</Chip> : failing ? <Chip tone="danger">{t('notify.status.failing')}</Chip> : null}
      actions={
        <>
          <TestButton
            size="sm"
            onTest={async () => {
              const { id, ...rest } = n;
              return notificationTestOutcome(await notificationsApi.test({ ...rest, id }));
            }}
          />
          <Button size="sm" variant="secondary" onClick={onEdit} aria-label={t('settings.notifications.editName', { name: n.name })}>
            {t('common.edit')}
          </Button>
        </>
      }
    >
      <span className="al-card-line al-service-line">
        <ServiceBadge kind={n.implementation} />
        {schema?.implementationName ?? n.implementation} · {channelLabel(n.implementation)}
      </span>
      {failing ? (
        <span className="al-card-line">
          <DeliveryStatusLine status={status} />
        </span>
      ) : null}
      <span className="al-card-line al-caption">{usedBy ? t('notify.services.usedBy', { count: usedBy }) : t('notify.services.unused')}</span>
    </ItemCard>
  );
}

export function ServicesTab({ adding, onAddingChange }: { adding: boolean; onAddingChange: (open: boolean) => void }) {
  const list = useNotificationList();
  const schemas = useNotificationSchema();
  const rules = useNotificationRules();
  const [editing, setEditing] = useState<ServiceEditing | null>(null);
  const search = useClientListSearch(list.data, (n) => [n.name, n.implementation, schemas.data?.find((s) => s.implementation === n.implementation)?.implementationName]);
  const bulk = useResourceBulk('notification', search.rows, (n) => n.id, (n) => n.name);
  const pending = list.error instanceof ApiError && list.error.status === 404;
  const usedBy = (id: number) => (rules.data ?? []).filter((r) => r.serviceIds.includes(id)).length;

  return (
    <>
      <SettingsSection label={t('notify.services.title')} {...(list.data ? { count: list.data.length } : {})}>
        <p className="al-caption al-notify-intro">{t('notify.services.intro')}</p>
        {list.isPending ? (
          <Skeleton lines={3} />
        ) : pending ? (
          <PendingApiNotice what={t('settings.notifications.notifications')} />
        ) : list.isError ? (
          <ErrorBlock title={t('settings.notifications.couldNotLoadNotifications')} onRetry={() => void list.refetch()}>
            {errorMessage(list.error)}
          </ErrorBlock>
        ) : (
          <SettingsListSearch search={search}>
            <CardGrid label={t('notify.services.title')}>
              {(search.rows ?? []).map((n) => {
                const schema = schemas.data?.find((s) => s.implementation === n.implementation);
                return <ServiceCard key={n.id} service={n} schema={schema} usedBy={usedBy(n.id)} onEdit={() => setEditing({ notification: n, schema })} select={bulk.cardProps(n)} />;
              })}
              <AddCard label={t('notify.services.add')} onClick={() => onAddingChange(true)} />
            </CardGrid>
            {bulk.bar}
          </SettingsListSearch>
        )}
      </SettingsSection>
      {adding ? (
        <ServiceTypeChooser
          onClose={() => onAddingChange(false)}
          onPick={(schema) => {
            onAddingChange(false);
            setEditing({ schema });
          }}
        />
      ) : null}
      {editing ? (
        <ServiceEditor key={'notification' in editing ? editing.notification.id : editing.schema.implementation} editing={editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}
