import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { enCatalog } from '../locales/en';
import { DEFAULT_SEARCH_OPTIONS } from '../utils/searchReplace';
import RegexAssistantModal from './RegexAssistantModal';

describe('RegexAssistantModal', () => {
  it('loads presets, explains patterns in Japanese, previews replacements, and applies to find bar', async () => {
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <RegexAssistantModal
          isOpen
          initialPattern=""
          initialReplacement=""
          initialOptions={DEFAULT_SEARCH_OPTIONS}
          documentText={'# 見出し1\n本文\n## 見出し2'}
          onApply={onApply}
          onClose={onClose}
        />
      </I18nProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Markdownリンク [表示名](URL)' }));

    const patternInput = screen.getByLabelText('正規表現パターン') as HTMLInputElement;
    expect(patternInput.value).toBe('\\[([^\\]]+)\\]\\(([^)]+)\\)');

    const replaceInput = screen.getByLabelText('置換文字列（任意）');
    fireEvent.change(replaceInput, { target: { value: '$1: $2' } });

    await waitFor(() => {
      expect(screen.getByText('2 件一致')).toBeInTheDocument();
      expect(screen.getByText('設計書: ./design.md')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: '日本語で読み解き' }));
    expect(screen.getByText(/キャプチャグループ #1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '検索欄へ適用' }));
    expect(onApply).toHaveBeenCalledWith({
      pattern: '\\[([^\\]]+)\\]\\(([^)]+)\\)',
      replacement: '$1: $2',
      options: expect.objectContaining({
        useRegex: true,
        caseSensitive: true,
      }),
    });
  });

  it('loads English presets and explains patterns in English when UI language is en', async () => {
    render(
      <I18nProvider initialLang="en" initialCatalog={enCatalog}>
        <RegexAssistantModal
          isOpen
          initialPattern=""
          initialReplacement=""
          initialOptions={DEFAULT_SEARCH_OPTIONS}
          documentText={'# Title\nBody'}
          onApply={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Markdown Link [label](url)' }));

    await waitFor(() => {
      expect(screen.getByText('2 match(es)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Explain & Pitfalls' }));
    expect(screen.getByText(/Capture group #1/)).toBeInTheDocument();
  });
});
