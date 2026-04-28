import { EventEmitter } from 'events';
import fs from 'fs/promises';
import path from 'path';
import { collectFiles } from './utils.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export class Scanner extends EventEmitter {
  async scan(directory) {
    this.emit('scan-start', { directory });

    const filePaths = await collectFiles(directory);
    const total = filePaths.length;

    const stats = {
      totalFiles: 0,
      totalSize: 0,
      byExtension: new Map(),
      ageDistribution: { last7: 0, last30: 0, older90: 0 },
      largest: [],
      oldest: null,
    };

    const now = Date.now();
    let processed = 0;

    for (const filePath of filePaths) {
      try {
        const fileStats = await fs.stat(filePath);
        const ext = (path.extname(filePath) || '(no ext)').toLowerCase();

        stats.totalFiles += 1;
        stats.totalSize += fileStats.size;

        const bucket = stats.byExtension.get(ext) ?? { count: 0, totalSize: 0 };
        bucket.count += 1;
        bucket.totalSize += fileStats.size;
        stats.byExtension.set(ext, bucket);

        const ageDays = (now - fileStats.mtimeMs) / DAY_MS;
        if (ageDays <= 7) stats.ageDistribution.last7 += 1;
        if (ageDays <= 30) stats.ageDistribution.last30 += 1;
        if (ageDays > 90) stats.ageDistribution.older90 += 1;

        stats.largest.push({ path: filePath, size: fileStats.size });
        stats.largest.sort((a, b) => b.size - a.size);
        if (stats.largest.length > 3) stats.largest.length = 3;

        if (!stats.oldest || fileStats.mtimeMs < stats.oldest.mtimeMs) {
          stats.oldest = {
            path: filePath,
            mtimeMs: fileStats.mtimeMs,
            ageDays: Math.floor(ageDays),
          };
        }

        processed += 1;
        this.emit('file-found', {
          path: filePath,
          size: fileStats.size,
          mtime: fileStats.mtime,
          processed,
          total,
        });
      } catch (error) {
        processed += 1;
        this.emit('file-error', { path: filePath, error, processed, total });
      }
    }

    this.emit('scan-complete', stats);
    return stats;
  }
}
