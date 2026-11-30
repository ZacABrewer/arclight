import { useEffect, useMemo, useState } from 'react';
import type { NotificationTemplateEntry } from '@arclight/shared';
import { errorMessage } from '../../../api/client.js';
import { Button, ErrorBlock, Skeleton } from '../../../arclight/index.js';
import { cleanEntry, customizedKeys, eventKeyLabel } from '../../../features/notifications/catalog.js';
import { TemplateEntryEditor, TemplateEventList } from '../../../features/notifications/template-designer.js';
import { useNotificationCatalog, useSaveTemplateLibraryEntry, useTemplateLibrary } from '../../../hooks/notifications.js';
import { t } from '../../../i18n/index.js';
import { SaveError } from '../shared.js';

// Settings > Notifications > Templates: the global template library, one entry per event
// (plus `default`). Every notification uses these unless it overrides an event itself.

const same = (a: NotificationTemplateEntry | null, b: NotificationTemplateEntry | null) => JSON.stringify(a) === JSON.stringify(b);

export function TemplatesTab() {
  const catalog = useNotificationCatalog();
  const library = useTemplateLibrary();
  const save = useSaveTemplateLibraryEntry();
  const [key, setKey] = useState('default');
  const saved = useMemo(() => cleanEntry(library.data?.[key]), [library.data, key]);
  const [draft, setDraft] = useState<NotificationTemplateEntry>(saved ?? {});
  // A new event (or a fresh library) starts from what is saved.
  useEffect(() => setDraft(saved ?? {}), [saved]);
  const dirty = !same(cleanEntry(draft), saved);
  const customized = useMemo(() => customizedKeys(library.data), [library.data]);

  if (catalog.isPending || library.isPending) return <Skeleton lines={6} />;
  if (catalog.isError || library.isError) {
    const error = catalog.error ?? library.error;
    return (
      <ErrorBlock
        title={t('notify.templates.couldNotLoad')}
        onRetry={() => {
          void catalog.refetch();
          void library.refetch();
        }}
      >
        {errorMessage(error)}
      </ErrorBlock>
    );
  }

  const pick = (next: string) => {
    save.reset();
    setKey(next);
  };

  return (
    <div className="al-tpl-layout">
      <TemplateEventList selected={key} onSelect={pick} customized={customized} />
      <div className="al-tpl-pane">
        <div className="al-tpl-pane__head">
          <h3 className="al-tpl-pane__title">{eventKeyLabel(key)}</h3>
          <div className="al-tpl-pane__actions">
            {saved || dirty ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => {
                  setDraft({});
                  if (saved) save.mutate({ key, entry: null });
                }}
              >
                {t('notify.tpl.reset')}
              </Button>
            ) : null}
            <Button size="sm" variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate({ key, entry: cleanEntry(draft) })}>
              {t('common.save')}
            </Button>
          </div>
        </div>
        <p className="al-caption al-tpl-pane__intro">{key === 'default' ? t('notify.tpl.defaultIntro') : t('notify.tpl.eventIntro')}</p>
        <SaveError error={save.error} />
        <TemplateEntryEditor key={key} eventKey={key} value={draft} onChange={setDraft} catalog={catalog.data} />
      </div>
    </div>
  );
}
