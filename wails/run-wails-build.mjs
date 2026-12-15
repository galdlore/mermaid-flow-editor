import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WAILS_DIR = path.dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';

function resolveGoExecutable() {
  const candidates = isWin
    ? [
        'go',
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Go', 'bin', 'go.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Go', 'bin', 'go.exe'),
      ]
    : ['go', '/usr/local/go/bin/go'];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate !== 'go' && !existsSync(candidate)) continue;
    try {
      execFileSync(candidate, ['version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // 次候補を試す
    }
  }
  throw new Error('go コマンドが見つかりません。Go のインストールと PATH を確認してください。');
}

function resolveWailsExecutable(goExe) {
  const exeName = isWin ? 'wails.exe' : 'wails';
  const gopath = execFileSync(goExe, ['env', 'GOPATH'], { encoding: 'utf-8' }).trim();
  const candidates = [
    exeName,
    gopath ? path.join(gopath, 'bin', exeName) : '',
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'go', 'bin', exeName) : '',
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate !== exeName && !existsSync(candidate)) continue;
    try {
      execFileSync(candidate, ['version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // 次候補を試す
    }
  }
  throw new Error(
    'wails CLI が見つかりません。"go install github.com/wailsapp/wails/v2/cmd/wails@latest" を実行してください。'
  );
}

function main() {
  const goExe = resolveGoExecutable();
  const wailsExe = resolveWailsExecutable(goExe);

  const env = { ...process.env };
  const extraDirs = [];
  if (path.isAbsolute(goExe)) {
    extraDirs.push(path.dirname(goExe));
  }
  if (path.isAbsolute(wailsExe)) {
    extraDirs.push(path.dirname(wailsExe));
  }
  if (extraDirs.length > 0) {
    env.PATH = `${extraDirs.join(path.delimiter)}${path.delimiter}${env.PATH || ''}`;
  }

  execFileSync(wailsExe, ['build', '-clean'], {
    cwd: WAILS_DIR,
    env,
    stdio: 'inherit',
  });

  const outExe = path.join(
    WAILS_DIR,
    'build',
    'bin',
    isWin ? 'mermaid-markdown-editor.exe' : 'mermaid-markdown-editor'
  );
  if (!existsSync(outExe)) {
    throw new Error(`ビルド成果物が見つかりません: ${outExe}`);
  }
  const sizeBytes = statSync(outExe).size;
  const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);
  console.log(`Wailsビルド完了: ${outExe} (${sizeMb} MB)`);
}

main();
