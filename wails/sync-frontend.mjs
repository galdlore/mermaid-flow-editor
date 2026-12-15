import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const WAILS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(WAILS_DIR, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const FRONTEND_DIST_DIR = path.join(WAILS_DIR, 'frontend', 'dist');
const WAILS_JSON_PATH = path.join(WAILS_DIR, 'wails.json');
const BUILD_DIR = path.join(WAILS_DIR, 'build');
const APP_ICON_PATH = path.join(BUILD_DIR, 'appicon.png');

function createCrc32Table() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = createCrc32Table();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function generateIconPng(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);

  const cornerRadius = Math.max(2, Math.round(size * 0.18));
  const boxPadding = Math.max(2, Math.round(size * 0.22));
  const midY = Math.floor(size / 2);

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0;

    for (let x = 0; x < size; x += 1) {
      const px = rowOffset + 1 + x * 4;

      const dx = Math.max(cornerRadius - x, 0, x - (size - 1 - cornerRadius));
      const dy = Math.max(cornerRadius - y, 0, y - (size - 1 - cornerRadius));
      const insideRoundedRect = dx * dx + dy * dy <= cornerRadius * cornerRadius;

      if (!insideRoundedRect) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const inLeftNode =
        x >= boxPadding &&
        x <= Math.floor(size * 0.44) &&
        y >= boxPadding &&
        y <= Math.floor(size * 0.45);
      const inRightNode =
        x >= Math.ceil(size * 0.56) &&
        x <= size - 1 - boxPadding &&
        y >= Math.ceil(size * 0.55) &&
        y <= size - 1 - boxPadding;
      const inConnector =
        Math.abs(y - midY) <= Math.max(0, Math.floor(size * 0.04)) &&
        x >= Math.floor(size * 0.34) &&
        x <= Math.ceil(size * 0.66);

      if (inLeftNode || inRightNode || inConnector) {
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
        raw[px + 3] = 255;
      } else {
        raw[px] = 37;
        raw[px + 1] = 99;
        raw[px + 2] = 235;
        raw[px + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = createPngChunk('IHDR', ihdr);
  const idatChunk = createPngChunk('IDAT', deflateSync(raw));
  const iendChunk = createPngChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function syncFrontend() {
  if (!existsSync(DIST_DIR)) {
    throw new Error('distディレクトリが見つかりません。先にvite buildを実行してください。');
  }

  mkdirSync(FRONTEND_DIST_DIR, { recursive: true });
  for (const entry of readdirSync(FRONTEND_DIST_DIR)) {
    if (entry === '.gitkeep') {
      continue;
    }
    rmSync(path.join(FRONTEND_DIST_DIR, entry), { recursive: true, force: true });
  }
  cpSync(DIST_DIR, FRONTEND_DIST_DIR, { recursive: true });

  const pkg = JSON.parse(readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
  const appVersion = typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.0.0';
  if (existsSync(WAILS_JSON_PATH)) {
    const wailsJson = JSON.parse(readFileSync(WAILS_JSON_PATH, 'utf-8'));
    wailsJson.info = wailsJson.info || {};
    wailsJson.info.productVersion = appVersion;
    writeFileSync(WAILS_JSON_PATH, `${JSON.stringify(wailsJson, null, 2)}\n`, 'utf-8');
  }

  mkdirSync(BUILD_DIR, { recursive: true });
  writeFileSync(APP_ICON_PATH, generateIconPng(256));

  console.log(`Wailsフロントエンド同期とアイコン生成が完了しました: ${FRONTEND_DIST_DIR}`);
}

syncFrontend();
