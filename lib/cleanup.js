import { EventEmitter } from 'events';
import fs from 'fs/promises';
import { collectFiles } from './utils.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export class Cleanup extends EventEmitter {
  async run(directory, olderThanDays, { confirm = false } = {}) {
    this.emit('cleanup-start', { directory, olderThanDays, confirm });

    const filePaths = await collectFiles(directory);
    const total = filePaths.length;
    const now = Date.now();

    const oldFiles = [];
    let processed = 0;

    for (const filePath of filePaths) {
      try {
        const stats = await fs.stat(filePath);
        const ageDays = (now - stats.mtimeMs) / DAY_MS;
        if (ageDays > olderThanDays) {
          const item = {
            path: filePath,
            size: stats.size,
            mtime: stats.mtime,
            ageDays: Math.floor(ageDays),
          };
          oldFiles.push(item);
          this.emit('file-found', item);
        }
      } catch (error) {
        this.emit('file-error', { path: filePath, error });
      }
      processed += 1;
      this.emit('file-checked', { processed, total });
    }

    const totalSize = oldFiles.reduce((sum, f) => sum + f.size, 0);
    this.emit('scan-complete', {
      candidates: oldFiles,
      totalSize,
      dryRun: !confirm,
    });

    let deletedCount = 0;
    let deletedSize = 0;

    if (confirm && oldFiles.length > 0) {
      this.emit('delete-start', { count: oldFiles.length, totalSize });

      for (const item of oldFiles) {
        try {
          await fs.unlink(item.path);
          deletedCount += 1;
          deletedSize += item.size;
          this.emit('file-deleted', {
            path: item.path,
            size: item.size,
            processed: deletedCount,
            total: oldFiles.length,
          });
        } catch (error) {
          this.emit('delete-error', { path: item.path, error });
        }
      }
    }

    const result = {
      candidates: oldFiles,
      totalSize,
      dryRun: !confirm,
      deletedCount,
      deletedSize,
    };
    this.emit('cleanup-complete', result);
    return result;
  }
}
