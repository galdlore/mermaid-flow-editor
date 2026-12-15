import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import Toolbar from './Toolbar';

function renderToolbar(overrides: Partial<React.ComponentProps<typeof Toolbar>> = {}) {
  const props: React.ComponentProps<typeof Toolbar> = {
    fileName: 'sample.md',
    tabCount: 1,
    isDirty: false,
    switcherOpen: false,
    editorMode: 'split',
    onToggleEditorMode: vi.fn(),
    onOpenTabSwitcher: vi.fn(),
    onNewFile: vi.fn(),
    onOpenFile: vi.fn(),
    onSaveFile: vi.fn(),
    onSaveFileAs: vi.fn(),
    onOpenFromCloud: vi.fn(),
    onSaveToCloud: vi.fn(),
    onSaveToCloudAs: vi.fn(),
    onExportHtml: vi.fn(),
    onExportPdf: vi.fn(),
    onPrint: vi.fn(),
    findReplaceOpen: false,
    onToggleFindReplace: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenHelp: vi.fn(),
    outlineOpen: false,
    onToggleOutline: vi.fn(),
    onHeading: vi.fn(),
    onBold: vi.fn(),
    onItalic: vi.fn(),
    onStrike: vi.fn(),
    onInlineCode: vi.fn(),
    onClearFormatting: vi.fn(),
    onLink: vi.fn(),
    onInsertImage: vi.fn(),
    onInsertCloudLink: vi.fn(),
    onBulletList: vi.fn(),
    onOrderedList: vi.fn(),
    onTaskList: vi.fn(),
    onQuote: vi.fn(),
    onCodeBlock: vi.fn(),
    onInsertFootnote: vi.fn(),
    onInsertLineBreak: vi.fn(),
    onHorizontalRule: vi.fn(),
    onInsertExtended: vi.fn(),
    onInsertTable: vi.fn(),
    onOpenNewMermaid: vi.fn(),
    ...overrides,
  };

  render(
    <I18nProvider>
      <Toolbar {...props} />
    </I18nProvider>
  );

  return props;
}

describe('Toolbar', () => {
  it('opens the File menu, triggers cloud/local/export actions, and closes on outside click or Escape', () => {
    const props = renderToolbar();

    const fileMenuBtn = screen.getByRole('button', { name: 'ファイル' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(fileMenuBtn);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    const newItem = screen.getByRole('menuitem', { name: /^新規/ });
    expect(newItem).toHaveTextContent('Ctrl+N / Alt+N');
    fireEvent.click(newItem);
    expect(props.onNewFile).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(fileMenuBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'クラウドから開く' }));
    expect(props.onOpenFromCloud).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(fileMenuBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'HTML出力' }));
    expect(props.onExportHtml).toHaveBeenCalledTimes(1);

    fireEvent.click(fileMenuBtn);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(fileMenuBtn);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('invokes settings and help callbacks from toolbar icon buttons', () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '設定（Tabインデント・クラウド保存）' }));
    expect(props.onOpenSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '使い方ガイドを新しいタブで開く' }));
    expect(props.onOpenHelp).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'クラウドファイルへのリンクを挿入' }));
    expect(props.onInsertCloudLink).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '水平区切り線 (---)' }));
    expect(props.onHorizontalRule).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '検索・置換 (Ctrl+F / Ctrl+H)' }));
    expect(props.onToggleFindReplace).toHaveBeenCalledTimes(1);

    expect(
      screen.queryByRole('button', { name: '表示言語を英語に切り替え (Switch to English)' })
    ).not.toBeInTheDocument();
  });

  it('hides standalone cloud menu actions and cloud link button in embed mode while keeping Save and Export', () => {
    renderToolbar({ isEmbedMode: true });

    expect(
      screen.queryByRole('button', { name: 'クラウドファイルへのリンクを挿入' })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'ファイル' }));
    expect(screen.getByRole('menuitem', { name: /^保存/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'HTML出力' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'クラウドから開く' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'クラウドに保存' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'クラウドに別名保存' })).not.toBeInTheDocument();
  });

  it('supports H4-H6 menu, inline code, image validation popover, code block language popover, and footnote popover', () => {
    const props = renderToolbar({ currentMarkdown: '本文[^1]\n\n[^1]: 既存' });

    fireEvent.click(screen.getByRole('button', { name: '見出し4〜6を選択' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '見出し5 (H5)' }));
    expect(props.onHeading).toHaveBeenCalledWith(5);

    fireEvent.click(screen.getByRole('button', { name: 'インラインコード (`code`)' }));
    expect(props.onInlineCode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '画像を挿入 (![alt](url))' }));
    const srcInput = screen.getByLabelText('画像URL / パス');
    fireEvent.change(srcInput, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: '挿入' }));
    expect(screen.getByRole('alert')).toHaveTextContent('安全でない画像URLスキームは指定できません。');

    fireEvent.change(srcInput, { target: { value: 'https://example.com/chart.png' } });
    fireEvent.change(screen.getByLabelText('代替テキスト (alt)'), { target: { value: '構成図' } });
    fireEvent.click(screen.getByRole('button', { name: '挿入' }));
    expect(props.onInsertImage).toHaveBeenCalledWith('https://example.com/chart.png', '構成図');

    fireEvent.click(screen.getByRole('button', { name: 'コードブロック（言語指定）' }));
    fireEvent.change(screen.getByLabelText('言語'), { target: { value: 'python' } });
    fireEvent.click(screen.getByRole('button', { name: '挿入' }));
    expect(props.onCodeBlock).toHaveBeenCalledWith('python');

    fireEvent.click(screen.getByRole('button', { name: '脚注を挿入 ([^1])' }));
    const labelInput = screen.getByLabelText('脚注ラベル') as HTMLInputElement;
    expect(labelInput.value).toBe('2');
    fireEvent.change(screen.getByLabelText('脚注の内容'), { target: { value: '新しい補足' } });
    fireEvent.click(screen.getByRole('button', { name: '挿入' }));
    expect(props.onInsertFootnote).toHaveBeenCalledWith('2', '新しい補足');
  });

  it('opens Extended Markdown menu to insert math/alert/details/toc/inline and toggles Outline panel', () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '見出しアウトラインを表示・非表示' }));
    expect(props.onToggleOutline).toHaveBeenCalledTimes(1);

    const extBtn = screen.getByRole('button', { name: '拡張Markdown記法を挿入' });
    fireEvent.click(extBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: /インライン数式/ }));
    expect(props.onInsertExtended).toHaveBeenCalledWith('inlineMath');

    fireEvent.click(extBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: '補足アラート (NOTE)' }));
    expect(props.onInsertExtended).toHaveBeenCalledWith('alertNote');

    fireEvent.click(extBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: /目次を挿入/ }));
    expect(props.onInsertExtended).toHaveBeenCalledWith('toc');
  });

  it('triggers clear formatting and line break callbacks from toolbar buttons', () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '書式をクリア (Ctrl+\\)' }));
    expect(props.onClearFormatting).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '改行を挿入 (<br> / Shift+Enter)' }));
    expect(props.onInsertLineBreak).toHaveBeenCalledTimes(1);
  });
});
