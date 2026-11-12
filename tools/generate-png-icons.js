import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

// Minimal standard PNG generator in pure Node.js
function createPng(width, height, drawFn) {
  // RGBA buffer: 4 bytes per pixel + 1 filter byte per scanline
  const stride = width * 4;
  const rawData = Buffer.alloc((stride + 1) * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * (stride + 1);
    rawData[rowOffset] = 0; // Filter type 0 (None)

    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * 4;
      const [r, g, b, a] = drawFn(x, y, width, height);
      rawData[pixelOffset] = r;
      rawData[pixelOffset + 1] = g;
      rawData[pixelOffset + 2] = b;
      rawData[pixelOffset + 3] = a;
    }
  }

  const deflated = zlib.deflateSync(rawData);

  // PNG Signature
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace
  const ihdrChunk = makeChunk('IHDR', ihdrData);

  // IDAT chunk
  const idatChunk = makeChunk('IDAT', deflated);

  // IEND chunk
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function makeChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(8 + len + 4);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);

  const crc = crc32(buf.subarray(4, 8 + len));
  buf.writeInt32BE(crc, 8 + len);
  return buf;
}

// Standard CRC32 table
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c;
}

function crc32(buf) {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc ^ -1;
}

// Icon Drawing logic: Beautiful CowMonitor Emerald Theme
function drawStandardIcon(x, y, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const dx = x - cx;
  const dy = y - cy;

  // Background rounded rect / circle
  const cornerRadius = w * 0.22;
  const inBox = Math.abs(dx) <= (cx - cornerRadius) || Math.abs(dy) <= (cy - cornerRadius) ||
    Math.hypot(Math.max(0, Math.abs(dx) - (cx - cornerRadius)), Math.max(0, Math.abs(dy) - (cy - cornerRadius))) <= cornerRadius;

  if (!inBox) {
    return [0, 0, 0, 0]; // Transparent outside
  }

  // Emerald Gradient (#059669 -> #10b981)
  const gradT = (y / h);
  const bgR = Math.round(5 + gradT * (16 - 5));
  const bgG = Math.round(150 + gradT * (185 - 150));
  const bgB = Math.round(105 + gradT * (129 - 105));

  // Cow silhouette / Emblem in center (White)
  // Head oval
  const headW = w * 0.22;
  const headH = h * 0.25;
  const headDist = (dx * dx) / (headW * headW) + ((dy + h * 0.04) * (dy + h * 0.04)) / (headH * headH);

  // Muzzle oval
  const muzzleW = w * 0.16;
  const muzzleH = h * 0.14;
  const muzzleDist = (dx * dx) / (muzzleW * muzzleW) + ((dy - h * 0.12) * (dy - h * 0.12)) / (muzzleH * muzzleH);

  // Left Horn
  const hornL = Math.hypot(dx + w * 0.18, dy + h * 0.22) <= (w * 0.08);
  // Right Horn
  const hornR = Math.hypot(dx - w * 0.18, dy + h * 0.22) <= (w * 0.08);

  if (headDist <= 1.0 || muzzleDist <= 1.0 || hornL || hornR) {
    // Muzzle nostrils
    if (muzzleDist <= 0.8 && dy > cy * 0.15) {
      const leftNostril = Math.hypot(dx + w * 0.05, dy - h * 0.14) <= (w * 0.022);
      const rightNostril = Math.hypot(dx - w * 0.05, dy - h * 0.14) <= (w * 0.022);
      if (leftNostril || rightNostril) {
        return [5, 150, 105, 255]; // emerald cut-out
      }
    }
    return [255, 255, 255, 255]; // Crisp white emblem
  }

  return [bgR, bgG, bgB, 255];
}

// Maskable Icon Drawing (Full bleed with safe zone)
function drawMaskableIcon(x, y, w, h) {
  // Full bleed emerald gradient background
  const gradT = (y / h);
  const bgR = Math.round(4 + gradT * (16 - 4));
  const bgG = Math.round(140 + gradT * (180 - 140));
  const bgB = Math.round(95 + gradT * (125 - 95));

  // Safe inner zone (80% circle)
  const cx = w / 2;
  const cy = h / 2;
  const dx = x - cx;
  const dy = y - cy;

  // Smaller emblem inside safe zone (scale down by 0.75)
  const headW = w * 0.16;
  const headH = h * 0.18;
  const headDist = (dx * dx) / (headW * headW) + ((dy + h * 0.03) * (dy + h * 0.03)) / (headH * headH);

  const muzzleW = w * 0.12;
  const muzzleH = h * 0.10;
  const muzzleDist = (dx * dx) / (muzzleW * muzzleW) + ((dy - h * 0.09) * (dy - h * 0.09)) / (muzzleH * muzzleH);

  const hornL = Math.hypot(dx + w * 0.13, dy + h * 0.16) <= (w * 0.06);
  const hornR = Math.hypot(dx - w * 0.13, dy + h * 0.16) <= (w * 0.06);

  if (headDist <= 1.0 || muzzleDist <= 1.0 || hornL || hornR) {
    if (muzzleDist <= 0.8 && dy > 0) {
      const leftNostril = Math.hypot(dx + w * 0.035, dy - h * 0.10) <= (w * 0.016);
      const rightNostril = Math.hypot(dx - w * 0.035, dy - h * 0.10) <= (w * 0.016);
      if (leftNostril || rightNostril) {
        return [4, 140, 95, 255];
      }
    }
    return [255, 255, 255, 255];
  }

  return [bgR, bgG, bgB, 255];
}

const publicDir = path.resolve('public');

console.log('Generating PNG icons...');

fs.writeFileSync(path.join(publicDir, 'icon-192.png'), createPng(192, 192, drawStandardIcon));
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), createPng(512, 512, drawStandardIcon));
fs.writeFileSync(path.join(publicDir, 'icon-192-maskable.png'), createPng(192, 192, drawMaskableIcon));
fs.writeFileSync(path.join(publicDir, 'icon-512-maskable.png'), createPng(512, 512, drawMaskableIcon));
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), createPng(180, 180, drawStandardIcon));

console.log('All PNG icons generated successfully in public/');
