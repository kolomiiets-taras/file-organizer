import { EventEmitter } from 'events';
import fs from 'fs';
import fsp from 'fs/promises';
import crypto from 'crypto';
import { collectFiles } from './utils.js';

function calculateHash(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);

    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export class DuplicateFinder extends EventEmitter {
  async find(directory) {
    this.emit('search-start', { directory });

    const filePaths = await collectFiles(directory);
    const total = filePaths.length;

    const hashMap = new Map();
    let processed = 0;

    for (const filePath of filePaths) {
      try {
        const stats = await fsp.stat(filePath);
        const hash = await calculateHash(filePath);

        const entry = hashMap.get(hash) ?? { paths: [], size: stats.size };
        entry.paths.push(filePath);
        hashMap.set(hash, entry);

        processed += 1;
        this.emit('file-processed', {
          path: filePath,
          hash,
          size: stats.size,
          processed,
          total,
        });
      } catch (error) {
        processed += 1;
        this.emit('file-error', { path: filePath, error, processed, total });
      }
    }

    const groups = [];
    let wastedSpace = 0;

    for (const [hash, { paths, size }] of hashMap) {
      if (paths.length > 1) {
        const wasted = size * (paths.length - 1);
        wastedSpace += wasted;
        groups.push({ hash, paths, size, wasted, copies: paths.length });
      }
    }

    groups.sort((a, b) => b.wasted - a.wasted);

    const result = { groups, wastedSpace, totalFiles: total };
    this.emit('duplicates-found', result);
    return result;
  }
}
