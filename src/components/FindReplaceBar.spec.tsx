import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { DEFAULT_SEARCH_OPTIONS } from '../utils/searchReplace';
import FindReplaceBar from './FindReplaceBar';

describe('FindReplaceBar', () => {
  it('supports query input, option toggles, navigation, replace actions, regex helper, and Escape', () => {
    const onChangeQuery = vi.fn();
    const onChangeReplacement = vi.fn();
    const onChangeOptions = vi.fn();
    const onToggleReplaceExpanded = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onReplace = vi.fn();
    const onReplaceAll = vi.fn();
    const onOpenRegexAssistant = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <FindReplaceBar
          isOpen
          replaceExpanded
          focusTrigger={1}
          query="foo"
          replacement="bar"
          options={{ ...DEFAULT_SEARCH_OPTIONS, useRegex: true }}
          matchCount={3}
          activeIndex={1}
          truncated={false}
          editorMode="split"
          onToggleReplaceExpanded={onToggleReplaceExpanded}
          onChangeQuery={onChangeQuery}
          onChangeReplacement={onChangeReplacement}
          onChangeOptions={onChangeOptions}
          onPrev={onPrev}
          onNext={onNext}
          onReplace={onReplace}
          onReplaceAll={onReplaceAll}
          onOpenRegexAssistant={onOpenRegexAssistant}
          onClose={onClose}
        />
      </I18nProvider>
    );

    expect(screen.getByText('2 / 3 件')).toBeInTheDocument();

    const findInput = screen.getByPlaceholderText('検索する文字列や正規表現を入力...');
    fireEvent.change(findInput, { target: { value: 'baz' } });
    expect(onChangeQuery).toHaveBeenCalledWith('baz');

    fireEvent.keyDown(findInput, { key: 'Enter' });
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(findInput, { key: 'Enter', shiftKey: true });
    expect(onPrev).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '大文字と小文字を区別 (Aa)' }));
    expect(onChangeOptions).toHaveBeenCalledWith(
      expect.objectContaining({ caseSensitive: true })
    );

    fireEvent.click(screen.getByRole('button', { name: '正規表現アシスタント' }));
    expect(onOpenRegexAssistant).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '置換' }));
    expect(onReplace).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'すべて置換' }));
    expect(onReplaceAll).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(findInput, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles escape mode and quick-inserts \\t and \\n into Find and Replace inputs', () => {
    const onChangeQuery = vi.fn();
    const onChangeReplacement = vi.fn();
    const onChangeOptions = vi.fn();

    render(
      <I18nProvider>
        <FindReplaceBar
          isOpen
          replaceExpanded
          focusTrigger={1}
          query="a"
          replacement="b"
          options={DEFAULT_SEARCH_OPTIONS}
          matchCount={1}
          activeIndex={0}
          truncated={false}
          editorMode="split"
          onToggleReplaceExpanded={vi.fn()}
          onChangeQuery={onChangeQuery}
          onChangeReplacement={onChangeReplacement}
          onChangeOptions={onChangeOptions}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onReplace={vi.fn()}
          onReplaceAll={vi.fn()}
          onOpenRegexAssistant={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    const escapeToggle = screen.getByRole('button', {
      name: 'エスケープ文字を解釈 (\\t: タブ, \\n: 改行)',
    });
    expect(escapeToggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(escapeToggle);
    expect(onChangeOptions).toHaveBeenCalledWith(
      expect.objectContaining({ useEscape: true, useRegex: false })
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: '検索する文字列や正規表現を入力... タブ文字 (\\t) を挿入',
      })
    );
    expect(onChangeQuery).toHaveBeenCalledWith('a\\t');

    fireEvent.click(
      screen.getByRole('button', {
        name: '置換後の文字列（\\t・\\n や正規表現 $1 可） 改行文字 (\\n) を挿入',
      })
    );
    expect(onChangeReplacement).toHaveBeenCalledWith('b\\n');
  });
});
