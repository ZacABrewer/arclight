import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  NotificationCatalog,
  NotificationEmailTemplate,
  NotificationImageSlot,
  NotificationMessageTemplate,
  NotificationTemplateDefault,
  NotificationTemplateEntry,
  NotificationTemplateVariable,
} from '@arclight/shared';
import { errorMessage } from '../../api/client.js';
import { Banner, Checkbox, Chip, Field, Input, Select, Skeleton, Tabs, Textarea } from '../../arclight/index.js';
import { cx } from '../../arclight/cx.js';
import { useDebouncedValue } from '../../hooks/metadata.js';
import { useNotificationPreview, useNotificationSampleItems } from '../../hooks/notifications.js';
import { t } from '../../i18n/index.js';
import { EVENT_CATALOG, IMAGE_SLOTS, cleanTemplate, eventKeyLabel, eventsByGroup, imageSlotLabel, insertAt, sampleKindOf } from './catalog.js';
import './notifications.css';

// The template designer: an event list (grouped like the catalog) and an editor for one
// event's email and message templates with clickable variables and a live preview rendered by
// the api. Used by the template library (Settings > Notifications > Templates) and by a
// notification's own overrides.

export type TemplateChannel = 'email' | 'message';

/**
 * The email preview, sized to fit its content so the page scrolls over it. A fixed-height
 * frame scrolled on its own and caught the mouse wheel, so the Templates page seemed stuck.
 * `allow-same-origin` (without `allow-scripts`) lets us measure the content; scripts in the
 * email still never run.
 */
function EmailFrame({ title, html }: { title: string; html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const measure = () => {
      const doc = frame.contentDocument;
      if (doc?.documentElement) setHeight(doc.documentElement.scrollHeight);
    };
    let observer: ResizeObserver | undefined;
    const onLoad = () => {
      measure();
      observer?.disconnect();
      const body = frame.contentDocument?.body;
      if (body && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(measure);
        observer.observe(body);
      }
    };
    frame.addEventListener('load', onLoad);
    if (frame.contentDocument?.readyState === 'complete' && frame.contentDocument.body?.childElementCount) onLoad();
    return () => {
      frame.removeEventListener('load', onLoad);
      observer?.disconnect();
    };
  }, []);
  return (
    <iframe
      ref={ref}
      className="al-tpl-email__frame"
      title={title}
      sandbox="allow-same-origin"
      scrolling="no"
      srcDoc={html}
      style={height ? { height } : undefined}
    />
  );
}

/** Variable groups in display order; unknown groups follow. */
const VARIABLE_GROUPS = ['Media', 'Artwork', 'Download', 'Request', 'System'];

export function groupVariables(variables: readonly NotificationTemplateVariable[]): Array<{ group: string; variables: NotificationTemplateVariable[] }> {
  const groups = [...new Set([...VARIABLE_GROUPS, ...variables.map((v) => v.group ?? 'Media')])];
  return groups.map((group) => ({ group, variables: variables.filter((v) => (v.group ?? 'Media') === group) })).filter((g) => g.variables.length > 0);
}

/** Built-in text of `key`: its own, its event type's, else the default's. */
export function defaultsFor(catalog: Pick<NotificationCatalog, 'defaults'> | undefined, key: string): NotificationTemplateDefault | undefined {
  const d = catalog?.defaults ?? {};
  const type = EVENT_CATALOG.find((e) => e.key === key)?.eventType;
  return d[key] ?? (type ? d[type] : undefined) ?? d.default;
}

/** The left list: `default` first, then the catalog events by group. */
export function TemplateEventList({ selected, onSelect, customized }: { selected: string; onSelect: (key: string) => void; customized: ReadonlySet<string> }) {
  const groups = useMemo(() => eventsByGroup(), []);
  const item = (key: string, label: string) => (
    <li key={key}>
      <button type="button" className={cx('al-tpl-list__item', key === selected && 'is-active')} aria-current={key === selected ? 'true' : undefined} onClick={() => onSelect(key)}>
        <span className="al-tpl-list__name">{label}</span>
        {customized.has(key) ? <span className="al-tpl-list__mark">{t('notify.tpl.custom')}</span> : null}
      </button>
    </li>
  );
  return (
    <nav className="al-tpl-list" aria-label={t('notify.tpl.events')}>
      <ul className="al-tpl-list__group">{item('default', eventKeyLabel('default'))}</ul>
      {groups.map((g) => (
        <div key={g.group}>
          <span className="al-tpl-list__head">{g.group}</span>
          <ul className="al-tpl-list__group">{g.events.map((e) => item(e.key, e.label))}</ul>
        </div>
      ))}
    </nav>
  );
}

type TextField = 'title' | 'body' | 'subject' | 'headline' | 'buttonLabel';

export interface TemplateEntryEditorProps {
  eventKey: string;
  value: NotificationTemplateEntry;
  onChange: (next: NotificationTemplateEntry) => void;
  catalog: NotificationCatalog;
  /** What an empty channel falls back to: the built-in design, or the template library. */
  fallback?: 'builtIn' | 'library' | undefined;
}

export function TemplateEntryEditor({ eventKey, value, onChange, catalog, fallback = 'builtIn' }: TemplateEntryEditorProps) {
  const id = useId();
  const [channel, setChannel] = useState<TemplateChannel>('email');
  const [target, setTarget] = useState<TextField>('body');
  const refs = useRef<Partial<Record<TextField, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const sampleKind = sampleKindOf(eventKey);
  const samples = useNotificationSampleItems(sampleKind);
  const [sampleId, setSampleId] = useState<number | null>(null);
  const defaults = defaultsFor(catalog, eventKey);

  const message = value.message ?? {};
  const email = value.email ?? {};
  const setMessage = (patch: Partial<NotificationMessageTemplate>) => onChange({ ...value, message: { ...message, ...patch } });
  const setEmail = (patch: Partial<NotificationEmailTemplate>) => onChange({ ...value, email: { ...email, ...patch } });
  const current = channel === 'email' ? cleanTemplate(email) : cleanTemplate(message);

  const request = useMemo(
    () => ({ eventKey, channel, template: (channel === 'email' ? cleanTemplate(email) : cleanTemplate(message)) ?? {}, ...(sampleId ? { sampleId } : {}) }),
    [eventKey, channel, email, message, sampleId],
  );
  const debounced = useDebouncedValue(request, 400);
  const preview = useNotificationPreview(debounced);

  const text = (field: TextField): string => {
    const source = (channel === 'email' ? email : message) as Record<string, unknown>;
    return typeof source[field] === 'string' ? (source[field] as string) : '';
  };
  const setText = (field: TextField, next: string) => (channel === 'email' ? setEmail({ [field]: next }) : setMessage({ [field]: next }));

  const fields: TextField[] = channel === 'email' ? ['subject', 'headline', 'body', 'buttonLabel'] : ['title', 'body'];
  const insert = (name: string) => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focused = fields.find((f) => refs.current[f] && refs.current[f] === active);
    const into = focused ?? (fields.includes(target) ? target : 'body');
    const el = refs.current[into];
    const { text: next, caret } = insertAt(text(into), `{{${name}}}`, el?.selectionStart ?? null, el?.selectionEnd ?? null);
    setText(into, next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  };

  const fieldLabel = (f: TextField) => t(`notify.tpl.field.${f}`);
  const placeholderOf = (f: TextField): string | undefined => {
    if (!defaults) return undefined;
    if (channel === 'message') return f === 'title' ? defaults.message.title : f === 'body' ? defaults.message.body : undefined;
    return f === 'subject' ? defaults.email.subject : f === 'headline' ? defaults.email.headline : f === 'body' ? defaults.email.body : undefined;
  };
  const textInput = (f: TextField, multiline = false) => (
    <Field key={`${channel}-${f}`} label={fieldLabel(f)} htmlFor={`${id}-${channel}-${f}`}>
      {multiline ? (
        <Textarea
          id={`${id}-${channel}-${f}`}
          ref={(el) => {
            refs.current[f] = el;
          }}
          mono
          rows={5}
          value={text(f)}
          placeholder={placeholderOf(f)}
          maxLength={channel === 'email' ? 8000 : 4000}
          onFocus={() => setTarget(f)}
          onChange={(e) => setText(f, e.currentTarget.value)}
        />
      ) : (
        <Input
          id={`${id}-${channel}-${f}`}
          ref={(el) => {
            refs.current[f] = el;
          }}
          mono
          value={text(f)}
          placeholder={placeholderOf(f)}
          maxLength={f === 'buttonLabel' ? 100 : 500}
          onFocus={() => setTarget(f)}
          onChange={(e) => setText(f, e.currentTarget.value)}
        />
      )}
    </Field>
  );
  const imagePicker = (label: string, slot: NotificationImageSlot | undefined, onPick: (slot: NotificationImageSlot | undefined) => void, hint?: string) => (
    <Field label={label} hint={hint} htmlFor={`${id}-${channel}-${label}`}>
      <Select
        id={`${id}-${channel}-${label}`}
        value={slot ?? 'auto'}
        onChange={(e) => {
          const next = e.currentTarget.value as NotificationImageSlot;
          onPick(next === 'auto' ? undefined : next);
        }}
        options={IMAGE_SLOTS.map((s) => ({ value: s, label: imageSlotLabel(s) }))}
      />
    </Field>
  );

  const usingDefault = (
    <div className="al-tpl-default" role="status">
      <Chip tone="muted">{fallback === 'library' ? t('notify.tpl.usingLibrary') : t('notify.tpl.usingDefault')}</Chip>
      <span className="al-caption">{fallback === 'library' ? t('notify.tpl.usingLibraryHint') : t('notify.tpl.usingDefaultHint')}</span>
    </div>
  );

  const emailForm = (
    <div className="al-tpl-fields">
      {current ? null : usingDefault}
      {textInput('subject')}
      {textInput('headline')}
      {textInput('body', true)}
      <div className="al-tpl-row">
        {imagePicker(t('notify.tpl.image'), email.image, (image) => setEmail({ image }), t('notify.tpl.imageHint'))}
        {imagePicker(t('notify.tpl.banner'), email.banner, (banner) => setEmail({ banner }), t('notify.tpl.bannerHint'))}
      </div>
      <Checkbox label={t('notify.tpl.showDetails')} checked={email.showDetails !== false} onChange={(e) => setEmail({ showDetails: e.currentTarget.checked ? undefined : false })} />
      {textInput('buttonLabel')}
      <Field label={t('notify.tpl.resendTemplate')} hint={t('notify.tpl.resendTemplateHint')} htmlFor={`${id}-resend`}>
        <Input id={`${id}-resend`} mono value={email.resendTemplate ?? ''} maxLength={200} onChange={(e) => setEmail({ resendTemplate: e.currentTarget.value })} />
      </Field>
    </div>
  );
  const messageForm = (
    <div className="al-tpl-fields">
      {current ? null : usingDefault}
      {textInput('title')}
      {textInput('body', true)}
      {imagePicker(t('notify.tpl.image'), message.image, (image) => setMessage({ image }))}
    </div>
  );

  const variables = groupVariables(catalog.variables ?? []);
  const data = preview.data;
  return (
    <div className="al-tpl-editor">
      <Tabs
        compact
        aria-label={t('notify.tpl.channel')}
        value={channel}
        onChange={(next) => setChannel(next as TemplateChannel)}
        tabs={[
          { id: 'email', label: t('notify.tpl.email'), content: emailForm },
          { id: 'message', label: t('notify.tpl.message'), content: messageForm },
        ]}
      />
      <div className="al-template-vars">
        <span className="al-template-vars__label">{t('notify.tpl.variables', { field: fieldLabel(fields.includes(target) ? target : 'body') })}</span>
        {variables.map((g) => (
          <div key={g.group} className="al-tpl-vars__group">
            <span className="al-tpl-vars__head">{g.group}</span>
            <ul className="al-tpl-vars__chips" aria-label={t('notify.tpl.variableGroup', { group: g.group })}>
              {g.variables.map((v) => (
                <li key={v.name}>
                  <button
                    type="button"
                    className="al-tpl-var"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insert(v.name)}
                    title={data?.values[v.name] ? `${v.description}: ${data.values[v.name]}` : v.description}
                  >
                    {`{{${v.name}}}`}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <section className="al-template-preview" aria-label={t('notify.templates.preview')} aria-busy={preview.isFetching || undefined}>
        <div className="al-tpl-preview__bar">
          <span className="al-label">{t('notify.templates.preview')}</span>
          {sampleKind ? (
            <Select
              aria-label={t('notify.tpl.sample')}
              className="al-select--fit"
              value={sampleId ? String(sampleId) : ''}
              onChange={(e) => setSampleId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}
              options={[
                { value: '', label: t('notify.tpl.sampleBuiltIn') },
                ...(samples.data ?? []).map((s) => ({ value: String(s.id), label: s.year ? `${s.title} (${s.year})` : s.title })),
              ]}
            />
          ) : null}
        </div>
        {preview.isError ? (
          <Banner tone="danger">{errorMessage(preview.error)}</Banner>
        ) : data ? (
          <>
            {data.error ? <Banner tone="warn">{t('notify.templates.previewError', { error: data.error })}</Banner> : null}
            {channel === 'email' ? (
              <div className="al-tpl-email">
                <div className="al-tpl-email__subject">
                  <span className="al-caption">{t('notify.tpl.field.subject')}</span> <strong>{data.subject}</strong>
                </div>
                {data.html ? (
                  <EmailFrame title={t('notify.tpl.emailPreview')} html={data.html} />
                ) : (
                  <div className="al-template-preview__card">
                    <strong className="al-template-preview__title">{data.title}</strong>
                    <p className="al-template-preview__body">{data.body}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="al-tpl-chat">
                <span className="al-tpl-chat__avatar" aria-hidden="true">
                  A
                </span>
                <div className="al-tpl-chat__bubble">
                  <span className="al-tpl-chat__from">Arclight</span>
                  <strong className="al-template-preview__title">{data.title}</strong>
                  <p className="al-template-preview__body">{data.body}</p>
                  {data.imageUrl ? <img className="al-tpl-chat__image" src={data.imageUrl} alt="" loading="lazy" /> : null}
                  {data.link ? <span className="al-template-preview__link">{data.link}</span> : null}
                </div>
              </div>
            )}
          </>
        ) : (
          <Skeleton lines={2} />
        )}
      </section>
    </div>
  );
}
