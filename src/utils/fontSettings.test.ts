import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_FONT_SETTINGS,
  DEFAULT_PROSE_FONT_FAMILY,
  EDITOR_FONT_PRESETS,
  FONT_SETTINGS_STORAGE_KEY,
  PROSE_FONT_PRESETS,
  applyFontSettingsToDocument,
  formatCustomFontFamily,
  isDefaultFontSettings,
  loadFontSettings,
  normalizeFontSettings,
  resolveFontFamilies,
  saveFontSettings,
} from './fontSettings.ts';

function installMockLocalStorage(): {
  store: Map<string, string>;
  restore: () => void;
} {
  const store = new Map<string, string>();
  const globalTarget = globalThis as unknown as {
    window?: {
      localStorage: {
        getItem: (key: string) => string | null;
        setItem: (key: string, value: string) => void;
        removeItem: (key: string) => void;
      };
    };
  };
  const previousWindow = globalTarget.window;
  globalTarget.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
  return {
    store,
    restore: () => {
      globalTarget.window = previousWindow;
    },
  };
}

test('resolveFontFamilies resolves every editor and prose preset including match-editor', () => {
  for (const editorPreset of EDITOR_FONT_PRESETS) {
    const resolved = resolveFontFamilies({
      ...DEFAULT_FONT_SETTINGS,
      editorPreset,
      editorCustomFont: 'JetBrains Mono',
      prosePreset: 'match-editor',
    });
    assert.ok(resolved.editorFontFamily.length > 0);
    assert.equal(resolved.proseFontFamily, resolved.editorFontFamily);
  }

  for (const prosePreset of PROSE_FONT_PRESETS) {
    const resolved = resolveFontFamilies({
      ...DEFAULT_FONT_SETTINGS,
      prosePreset,
      proseCustomFont: 'BIZ UDPGothic, sans-serif',
    });
    assert.ok(resolved.proseFontFamily.length > 0);
  }

  const coding = resolveFontFamilies({
    ...DEFAULT_FONT_SETTINGS,
    editorPreset: 'coding-mono',
    prosePreset: 'biz-udpgothic',
  });
  assert.match(coding.editorFontFamily, /JetBrains Mono/);
  assert.match(coding.proseFontFamily, /BIZ UDPGothic/);

  const proportionalEditor = resolveFontFamilies({
    ...DEFAULT_FONT_SETTINGS,
    editorPreset: 'proportional',
    prosePreset: 'serif',
  });
  assert.match(proportionalEditor.editorFontFamily, /sans-serif$/);
  assert.match(proportionalEditor.proseFontFamily, /serif$/);
});

test('formatCustomFontFamily quotes family names, preserves generics, appends fallback, and strips unsafe chars', () => {
  assert.equal(formatCustomFontFamily('', DEFAULT_EDITOR_FONT_FAMILY), DEFAULT_EDITOR_FONT_FAMILY);
  assert.equal(formatCustomFontFamily('   ,  ', DEFAULT_PROSE_FONT_FAMILY), DEFAULT_PROSE_FONT_FAMILY);

  assert.equal(
    formatCustomFontFamily('JetBrains Mono, BIZ UDGothic', DEFAULT_EDITOR_FONT_FAMILY),
    `"JetBrains Mono", "BIZ UDGothic", ${DEFAULT_EDITOR_FONT_FAMILY}`
  );

  assert.equal(
    formatCustomFontFamily('  "Fira Code" ,  MONOSPACE ', DEFAULT_EDITOR_FONT_FAMILY),
    '"Fira Code", monospace'
  );

  const injected = formatCustomFontFamily(
    'Hack; color: red; }</style><script>alert(1)</script>, monospace',
    DEFAULT_EDITOR_FONT_FAMILY
  );
  assert.doesNotMatch(injected, /[;<>{}]/);
  assert.match(injected, /, monospace$/);
});

test('normalizeFontSettings, loadFontSettings, and saveFontSettings validate and persist safely', () => {
  const normalizedInvalid = normalizeFontSettings({
    editorPreset: 'nonexistent',
    editorCustomFont: 123,
    prosePreset: 'unknown',
    proseCustomFont: null,
  });
  assert.deepEqual(normalizedInvalid, DEFAULT_FONT_SETTINGS);

  const mock = installMockLocalStorage();
  try {
    assert.deepEqual(loadFontSettings(), DEFAULT_FONT_SETTINGS);

    mock.store.set(FONT_SETTINGS_STORAGE_KEY, '{broken json');
    assert.deepEqual(loadFontSettings(), DEFAULT_FONT_SETTINGS);

    const customSettings = {
      editorPreset: 'coding-mono' as const,
      editorCustomFont: 'Fira Code',
      prosePreset: 'match-editor' as const,
      proseCustomFont: '',
    };
    saveFontSettings(customSettings);
    assert.deepEqual(loadFontSettings(), customSettings);
  } finally {
    mock.restore();
  }
});

test('isDefaultFontSettings and applyFontSettingsToDocument behave as expected', () => {
  assert.equal(isDefaultFontSettings(DEFAULT_FONT_SETTINGS), true);
  assert.equal(
    isDefaultFontSettings({
      ...DEFAULT_FONT_SETTINGS,
      editorPreset: 'coding-mono',
    }),
    false
  );
  assert.equal(
    isDefaultFontSettings({
      ...DEFAULT_FONT_SETTINGS,
      editorCustomFont: 'Hack',
    }),
    false
  );

  const props = new Map<string, string>();
  const fakeDoc = {
    documentElement: {
      style: {
        setProperty: (name: string, value: string) => {
          props.set(name, value);
        },
      },
    },
  } as unknown as Document;

  applyFontSettingsToDocument(
    {
      editorPreset: 'custom',
      editorCustomFont: 'JetBrains Mono',
      prosePreset: 'serif',
      proseCustomFont: '',
    },
    fakeDoc
  );

  assert.equal(
    props.get('--font-editor'),
    `"JetBrains Mono", ${DEFAULT_EDITOR_FONT_FAMILY}`
  );
  assert.match(props.get('--font-prose') ?? '', /serif$/);
});
