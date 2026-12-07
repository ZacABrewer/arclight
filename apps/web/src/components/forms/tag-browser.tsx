import { useMemo, useState, type ReactNode } from 'react';
import type { Tag } from '@arclight/shared';
import { Input } from '../../arclight/index.js';
import { t } from '../../i18n/index.js';

// A tag list that stays small when a library has hundreds of tags (auto tags like
// `genre:action`). Selected tags always show first; the rest are searchable, and prefixed
// tags fold into one collapsed group per prefix ("genre", "studio", ...).

/** Up to this many tags, everything shows as before: no search, no groups. */
const SHOW_ALL_LIMIT = 24;
/** Most matches or group members drawn at once; the rest are reached by searching. */
const DRAW_LIMIT = 80;

export interface TagBrowserProps {
  id?: string | undefined;
  tags: readonly Pick<Tag, 'id' | 'label'>[];
  value: readonly number[];
  onChange: (ids: number[]) => void;
  /** Draws one tag; `text` is the label to show (the prefix is dropped inside its group). */
  renderItem: (tag: Pick<Tag, 'id' | 'label'>, on: boolean, toggle: () => void, text: string) => ReactNode;
}

/** `genre:action` -> `genre`; plain tags have no prefix. */
export function tagPrefix(label: string): string | null {
  const at = label.indexOf(':');
  return at > 0 && at < label.length - 1 ? label.slice(0, at) : null;
}

export function TagBrowser({ id, tags, value, onChange, renderItem }: TagBrowserProps) {
  const [query, setQuery] = useState('');
  const toggle = (tagId: number) => onChange(value.includes(tagId) ? value.filter((v) => v !== tagId) : [...value, tagId]);
  const draw = (tag: Pick<Tag, 'id' | 'label'>, text = tag.label) =>
    renderItem(tag, value.includes(tag.id), () => toggle(tag.id), text);

  const { selected, plain, groups } = useMemo(() => {
    const chosen = new Set(value);
    const selected = tags.filter((tag) => chosen.has(tag.id));
    const plain: Array<Pick<Tag, 'id' | 'label'>> = [];
    const byPrefix = new Map<string, Array<Pick<Tag, 'id' | 'label'>>>();
    for (const tag of tags) {
      if (chosen.has(tag.id)) continue;
      const prefix = tagPrefix(tag.label);
      if (!prefix) plain.push(tag);
      else byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), tag]);
    }
    const groups = [...byPrefix.entries()].sort(([a], [b]) => a.localeCompare(b));
    return { selected, plain, groups };
  }, [tags, value]);

  if (tags.length <= SHOW_ALL_LIMIT) {
    return (
      <div id={id} className="al-tag-toggles" role="group" aria-label={t('common.tags')}>
        {tags.map((tag) => draw(tag))}
      </div>
    );
  }

  const needle = query.trim().toLowerCase();
  const matches = needle ? tags.filter((tag) => !value.includes(tag.id) && tag.label.toLowerCase().includes(needle)) : [];

  return (
    <div id={id} className="al-tag-browser" role="group" aria-label={t('common.tags')}>
      {selected.length > 0 ? (
        <div className="al-tag-toggles" aria-label={t('components.forms.tagBrowser.selected')}>
          {selected.map((tag) => draw(tag))}
        </div>
      ) : null}
      <Input
        type="search"
        aria-label={t('components.forms.tagBrowser.search')}
        placeholder={t('components.forms.tagBrowser.searchPlaceholder', { count: tags.length })}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {needle ? (
        matches.length === 0 ? (
          <span className="al-caption">{t('components.forms.tagBrowser.noMatches')}</span>
        ) : (
          <>
            <div className="al-tag-toggles">{matches.slice(0, DRAW_LIMIT).map((tag) => draw(tag))}</div>
            {matches.length > DRAW_LIMIT ? (
              <span className="al-caption">{t('components.forms.tagBrowser.more', { count: matches.length - DRAW_LIMIT })}</span>
            ) : null}
          </>
        )
      ) : (
        <>
          {plain.length > 0 ? <div className="al-tag-toggles">{plain.slice(0, DRAW_LIMIT).map((tag) => draw(tag))}</div> : null}
          {plain.length > DRAW_LIMIT ? (
            <span className="al-caption">{t('components.forms.tagBrowser.more', { count: plain.length - DRAW_LIMIT })}</span>
          ) : null}
          {groups.map(([prefix, members]) => (
            <details key={prefix} className="al-tag-browser__group">
              <summary>
                <span>{prefix}</span> <span className="al-caption">{members.length}</span>
              </summary>
              <div className="al-tag-toggles">
                {members.slice(0, DRAW_LIMIT).map((tag) => draw(tag, tag.label.slice(prefix.length + 1)))}
              </div>
              {members.length > DRAW_LIMIT ? (
                <span className="al-caption">{t('components.forms.tagBrowser.more', { count: members.length - DRAW_LIMIT })}</span>
              ) : null}
            </details>
          ))}
        </>
      )}
    </div>
  );
}
