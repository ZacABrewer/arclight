import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TagBrowser, tagPrefix } from './tag-browser.js';

const draw = (tag: { id: number; label: string }, on: boolean, toggle: () => void, text: string) => (
  <button key={tag.id} type="button" aria-pressed={on} onClick={toggle}>
    {text}
  </button>
);

describe('TagBrowser', () => {
  it('reads the prefix of namespaced tags only', () => {
    expect(tagPrefix('genre:action')).toBe('genre');
    expect(tagPrefix('kids')).toBeNull();
    expect(tagPrefix(':odd')).toBeNull();
    expect(tagPrefix('odd:')).toBeNull();
  });

  it('shows every tag when there are only a few', () => {
    const tags = [{ id: 1, label: 'kids' }, { id: 2, label: 'genre:action' }];
    render(<TagBrowser tags={tags} value={[]} onChange={() => {}} renderItem={draw} />);
    expect(screen.getByRole('button', { name: 'genre:action' })).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('folds prefixed tags into groups, keeps selected tags first, and searches', () => {
    const tags = [
      { id: 1, label: 'kids' },
      ...Array.from({ length: 40 }, (_, i) => ({ id: 10 + i, label: `genre:g${i}` })),
    ];
    const onChange = vi.fn();
    const { container } = render(<TagBrowser tags={tags} value={[12]} onChange={onChange} renderItem={draw} />);
    expect(screen.getByRole('button', { name: 'genre:g2', pressed: true })).toBeTruthy();
    const group = container.querySelector('details');
    expect(group?.open).toBe(false);
    expect(group?.querySelector('summary')?.textContent).toContain('39');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'g3' } });
    fireEvent.click(screen.getByRole('button', { name: 'genre:g3' }));
    expect(onChange).toHaveBeenCalledWith([12, 13]);
  });
});
