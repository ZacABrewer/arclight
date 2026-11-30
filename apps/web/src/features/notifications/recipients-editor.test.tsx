import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { addEmails, EmailChipInput, isEmailAddress, splitEmailList } from './recipients-editor.js';
import { emailServicesOf, hasFallbackRecipients } from '../../pages/settings/notifications/rules-tab.js';

function Harness({ initial = [] as string[], onValue }: { initial?: string[]; onValue?: (v: string[]) => void }) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <EmailChipInput
      label="Other email addresses"
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
    />
  );
}

describe('email list helpers', () => {
  it('splits on commas, semicolons, spaces and newlines', () => {
    expect(splitEmailList(' a@example.com,b@example.com;\nc@example.com  d@example.com ')).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']);
    expect(splitEmailList(' , ')).toEqual([]);
  });

  it('adds valid new addresses once and hands back the invalid ones', () => {
    expect(isEmailAddress('a@example.com')).toBe(true);
    expect(isEmailAddress('a@example')).toBe(false);
    expect(isEmailAddress('not an email')).toBe(false);
    expect(addEmails(['A@example.com'], 'a@example.com, b@example.com nope b@EXAMPLE.com')).toEqual({ emails: ['A@example.com', 'b@example.com'], invalid: ['nope'] });
  });

  it('knows which picked services send email and whether they have a To list', () => {
    const svc = (id: number, implementation: string, settings: Record<string, unknown> = {}) => ({ id, name: `S${id}`, implementation, enabled: true, tags: [] as number[], settings });
    const list = [svc(1, 'discord'), svc(2, 'email', { to: ['ops@example.com'] }), svc(3, 'resend', { to: [] })];
    expect(emailServicesOf(list, [1, 2]).map((s) => s.id)).toEqual([2]);
    expect(emailServicesOf(list, [1])).toEqual([]);
    expect(hasFallbackRecipients(emailServicesOf(list, [2]))).toBe(true);
    expect(hasFallbackRecipients(emailServicesOf(list, [2, 3]))).toBe(false);
  });
});

describe('EmailChipInput', () => {
  it('adds an address on Enter and removes it with its chip button', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Other email addresses' });
    fireEvent.change(input, { target: { value: 'ann@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const chips = screen.getByRole('list', { name: 'Other email addresses' });
    expect(within(chips).getByText('ann@example.com')).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Remove ann@example.com' }));
    expect(screen.queryByRole('list', { name: 'Other email addresses' })).toBeNull();
  });

  it('adds on a typed comma and keeps an invalid address in the box with an error', () => {
    let last: string[] = [];
    render(<Harness onValue={(v) => (last = v)} />);
    const input = screen.getByRole('textbox', { name: 'Other email addresses' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'bob@example.com,' } });
    expect(last).toEqual(['bob@example.com']);
    fireEvent.change(input, { target: { value: 'bogus' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Not an email address: bogus')).toBeTruthy();
    expect(input.value).toBe('bogus');
    expect(last).toEqual(['bob@example.com']);
  });

  it('adds every address of a pasted list', () => {
    let last: string[] = [];
    render(<Harness initial={['a@example.com']} onValue={(v) => (last = v)} />);
    const input = screen.getByRole('textbox', { name: 'Other email addresses' });
    fireEvent.paste(input, { clipboardData: { getData: () => 'b@example.com, c@example.com\nA@example.com d@example.com' } });
    expect(last).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']);
  });
});
