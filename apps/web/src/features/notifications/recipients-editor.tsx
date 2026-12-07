import { useId, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import type { NotificationRecipients } from '@arclight/shared';
import { errorMessage } from '../../api/client.js';
import { Input, Skeleton, Tag } from '../../arclight/index.js';
import { MultiSelect } from '../../components/multi-select.js';
import { useNotificationRecipientOptions } from '../../hooks/notifications.js';
import { t } from '../../i18n/index.js';
import './notifications.css';

// Who an email notification goes to: users with an email address (multi-select) plus extra
// addresses typed or pasted as chips. Everyone gets the email in Bcc, so nobody sees the others.

/** Loose address check, close to what the server accepts (it has the final say). */
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

export function isEmailAddress(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

/** Splits typed or pasted text on commas, semicolons, spaces and newlines. */
export function splitEmailList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Adds the addresses in `text` to `current`: valid new ones are appended (case-insensitive
 * duplicates skipped), invalid ones are returned so the input can keep them for fixing.
 */
export function addEmails(current: readonly string[], text: string): { emails: string[]; invalid: string[] } {
  const emails = [...current];
  const seen = new Set(current.map((e) => e.toLowerCase()));
  const invalid: string[] = [];
  for (const part of splitEmailList(text)) {
    if (!isEmailAddress(part)) {
      invalid.push(part);
      continue;
    }
    if (seen.has(part.toLowerCase())) continue;
    seen.add(part.toLowerCase());
    emails.push(part);
  }
  return { emails, invalid };
}

/** Address chips with an input: Enter, comma or space adds; pasting several adds them all. */
export function EmailChipInput({ value, onChange, label }: { value: readonly string[]; onChange: (next: string[]) => void; label: string }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();

  const commit = (raw: string): void => {
    if (!raw.trim()) return;
    const { emails, invalid } = addEmails(value, raw);
    if (emails.length !== value.length) onChange(emails);
    setText(invalid.join(', '));
    setError(invalid.length ? t('notify.recipients.invalidEmail', { value: invalid.join(', ') }) : undefined);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      e.preventDefault();
      commit(text);
    } else if (e.key === 'Backspace' && text === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!/[\s,;]/.test(pasted.trim())) return;
    e.preventDefault();
    commit(`${text} ${pasted}`);
  };

  return (
    <div className="al-recipient-emails">
      <label className="al-label" htmlFor={id}>
        {label}
      </label>
      {value.length ? (
        <div className="al-recipient-chips" role="list" aria-label={label}>
          {value.map((email) => (
            <Tag key={email.toLowerCase()} role="listitem" onRemove={() => onChange(value.filter((e) => e !== email))} removeLabel={t('notify.recipients.remove', { email })}>
              {email}
            </Tag>
          ))}
        </div>
      ) : null}
      <Input
        id={id}
        type="text"
        inputMode="email"
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={t('notify.recipients.emailPlaceholder')}
        invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          setError(undefined);
          const next = e.currentTarget.value;
          // A typed separator (space or comma at the end) adds what came before it.
          if (/[\s,;]$/.test(next) && next.trim()) commit(next);
          else setText(next);
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => commit(text)}
      />
      {error ? (
        <p id={`${id}-error`} className="al-inline-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The Recipients section of a notification with email services. `fallback` tells whether the
 * email services have a To list of their own to fall back on when nobody is picked here.
 */
export function RecipientsEditor({
  value,
  onChange,
  fallback,
}: {
  value: NotificationRecipients;
  onChange: (next: NotificationRecipients) => void;
  fallback: boolean;
}) {
  const options = useNotificationRecipientOptions();
  const empty = value.userIds.length === 0 && value.emails.length === 0;
  const known = new Set((options.data ?? []).map((o) => o.id));
  const missing = options.data ? value.userIds.filter((id) => !known.has(id)) : [];
  return (
    <fieldset className="al-event-flags al-recipients">
      <legend className="al-label">{t('notify.recipients.title')}</legend>
      <p className="al-caption">{t('notify.recipients.intro')}</p>
      {options.isPending ? (
        <Skeleton lines={1} />
      ) : options.isError ? (
        <p className="al-inline-error">{t('notify.recipients.couldNotLoadUsers', { error: errorMessage(options.error) })}</p>
      ) : (
        <div className="al-recipient-users">
          <span className="al-label">{t('notify.recipients.users')}</span>
          {options.data.length === 0 ? (
            <p className="al-caption">{t('notify.recipients.noUsers')}</p>
          ) : (
            <MultiSelect
              label={t('notify.recipients.users')}
              emptyLabel={t('notify.recipients.noneSelected')}
              options={options.data.map((o) => ({ value: o.id, label: `${o.username} · ${o.email}` }))}
              value={value.userIds.filter((id) => known.has(id))}
              onChange={(userIds) => onChange({ ...value, userIds: [...userIds, ...missing] })}
            />
          )}
          {missing.length ? (
            <div className="al-recipient-chips">
              {missing.map((id) => (
                <Tag key={id} onRemove={() => onChange({ ...value, userIds: value.userIds.filter((u) => u !== id) })}>
                  {t('notify.recipients.missingUser', { id })}
                </Tag>
              ))}
            </div>
          ) : null}
        </div>
      )}
      <EmailChipInput label={t('notify.recipients.emails')} value={value.emails} onChange={(emails) => onChange({ ...value, emails })} />
      {empty ? <p className={fallback ? 'al-caption' : 'al-inline-error'}>{fallback ? t('notify.recipients.usingFallback') : t('notify.recipients.noneHint')}</p> : null}
    </fieldset>
  );
}
