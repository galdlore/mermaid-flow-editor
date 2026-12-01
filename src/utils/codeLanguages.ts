export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface CodeLanguageOption {
  value: string;
  label: string;
}

export const CODE_LANGUAGE_OPTIONS: readonly CodeLanguageOption[] = [
  { value: '', label: 'Plain Text' },
  { value: 'typescript', label: 'TypeScript (ts)' },
  { value: 'javascript', label: 'JavaScript (js)' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'sql', label: 'SQL' },
  { value: 'yaml', label: 'YAML' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'java', label: 'Java' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'diff', label: 'Diff' },
  { value: 'mermaid', label: 'Mermaid' },
];

export function normalizeCodeLanguage(raw: string): string {
  return raw
    .trim()
    .replace(/[`\s]/g, '')
    .replace(/[^A-Za-z0-9_+#.-]/g, '');
}
