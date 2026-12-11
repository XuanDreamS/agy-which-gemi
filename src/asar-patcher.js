// Zero-dependency Electron ASAR reader & safe in-place patcher for agy-which-gemi.
// Preserves all existing files, unpacked entries, and third-party plugin patches (e.g. antigravity-zh, gemini-neko-cockpit).
'use strict';

const crypto = require('crypto');
const fs = require('fs');

const BLOCK_SIZE = 4 * 1024 * 1024;

function computeIntegrity(buf) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const blocks = [];
  if (buf.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  } else {
    for (let i = 0; i < buf.length; i += BLOCK_SIZE) {
      blocks.push(crypto.createHash('sha256').update(buf.subarray(i, i + BLOCK_SIZE)).digest('hex'));
    }
  }
  return {
    algorithm: 'SHA256',
    hash,
    blockSize: BLOCK_SIZE,
    blocks,
  };
}

function readAsarHeaderAndPayload(archivePath) {
  const data = fs.readFileSync(archivePath);
  if (data.length < 16 || data.readUInt32LE(0) !== 4) {
    throw new Error('Invalid ASAR pickle header');
  }
  const headerSize = data.readUInt32LE(4);
  const jsonSize = data.readUInt32LE(12);
  if (headerSize < 8 || jsonSize > headerSize - 8 || 8 + headerSize > data.length) {
    throw new Error('Truncated ASAR header');
  }
  const header = JSON.parse(data.subarray(16, 16 + jsonSize).toString('utf8'));
  const payloadStart = 8 + headerSize;
  return { data, header, payloadStart };
}

function readAsarFileText(archivePath, relativePath) {
  const { data, header, payloadStart } = readAsarHeaderAndPayload(archivePath);
  const segments = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  let cur = header;
  for (const seg of segments) {
    if (!cur || !cur.files || !cur.files[seg]) return null;
    cur = cur.files[seg];
  }
  if (!cur || cur.files || cur.unpacked || cur.link !== undefined) return null;
  const offset = Number(cur.offset);
  const size = Number(cur.size);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size)) return null;
  return data.subarray(payloadStart + offset, payloadStart + offset + size).toString('utf8');
}

function patchAsarArchive(sourceAsarPath, destAsarPath, modifierMap) {
  const { data, header, payloadStart } = readAsarHeaderAndPayload(sourceAsarPath);
  const bodyChunks = [];
  let currentOffset = 0;
  const modifiedFiles = new Map();

  function rebuildNode(node, prefix, inheritedUnpacked) {
    if (!node || !node.files || typeof node.files !== 'object') {
      throw new Error('Invalid ASAR directory node');
    }
    const nextFiles = {};
    for (const [name, entry] of Object.entries(node.files)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      const unpacked = Boolean(inheritedUnpacked || entry.unpacked);
      if (entry.files) {
        const nextDir = { ...entry, files: rebuildNode(entry, rel, unpacked) };
        nextFiles[name] = nextDir;
      } else if (entry.link !== undefined) {
        nextFiles[name] = { ...entry };
      } else if (unpacked) {
        nextFiles[name] = { ...entry };
      } else {
        const origOffset = Number(entry.offset);
        const origSize = Number(entry.size);
        let buf = data.subarray(payloadStart + origOffset, payloadStart + origOffset + origSize);
        if (modifierMap && typeof modifierMap[rel] === 'function') {
          const updated = modifierMap[rel](buf.toString('utf8'));
          if (typeof updated === 'string') {
            buf = Buffer.from(updated, 'utf8');
            modifiedFiles.set(rel, buf.length);
          }
        }
        const nextEntry = {
          ...entry,
          size: buf.length,
          offset: String(currentOffset),
        };
        if (entry.integrity) {
          nextEntry.integrity = computeIntegrity(buf);
        }
        bodyChunks.push(buf);
        currentOffset += buf.length;
        nextFiles[name] = nextEntry;
      }
    }
    return nextFiles;
  }

  const nextHeader = {
    ...header,
    files: rebuildNode(header, '', false),
  };

  const jsonBuf = Buffer.from(JSON.stringify(nextHeader), 'utf8');
  const padLen = (4 - (jsonBuf.length % 4)) % 4;
  const paddedJson = padLen > 0 ? Buffer.concat([jsonBuf, Buffer.alloc(padLen)]) : jsonBuf;
  const headerSize = paddedJson.length + 8;

  const prefixBuf = Buffer.alloc(16);
  prefixBuf.writeUInt32LE(4, 0);
  prefixBuf.writeUInt32LE(headerSize, 4);
  prefixBuf.writeUInt32LE(paddedJson.length + 4, 8);
  prefixBuf.writeUInt32LE(jsonBuf.length, 12);

  const outBuf = Buffer.concat([prefixBuf, paddedJson, ...bodyChunks]);
  fs.writeFileSync(destAsarPath, outBuf);
  return { modifiedFiles, totalBytes: outBuf.length };
}

function validateAsarArchive(archivePath, requiredFiles = ['dist/main.js', 'dist/preload.js']) {
  const { header } = readAsarHeaderAndPayload(archivePath);
  if (!header || !header.files) throw new Error('ASAR header missing files');
  for (const rel of requiredFiles) {
    const content = readAsarFileText(archivePath, rel);
    if (typeof content !== 'string' || content.length === 0) {
      throw new Error(`ASAR validation failed: missing ${rel}`);
    }
  }
  return true;
}

module.exports = {
  readAsarFileText,
  patchAsarArchive,
  validateAsarArchive,
};
