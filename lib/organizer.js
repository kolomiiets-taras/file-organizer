import { EventEmitter } from 'events';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { pipeline } from 'stream/promises';
import { collectFiles, pathExists } from './utils.js';

const LARGE_FILE_THRESHOLD = 10 * 1024 * 1024;

export const CATEGORIES = {
  Documents: ['.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.xls', '.pptx', '.ppt', '.odt', '.rtf', '.csv'],
  Images: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.tiff', '.ico'],
  Archives: ['.zip', '.rar', '.tar', '.gz', '.7z', '.bz2', '.xz'],
  Code: ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.java', '.c', '.cpp', '.h', '.hpp', '.html', '.css', '.scss', '.json', '.xml', '.yaml', '.yml', '.go', '.rs', '.rb', '.php', '.sh'],
  Videos: ['.mp4', '.avi', '.mkv', '.mov', '.webm', '.flv', '.wmv', '.m4v'],
  Other: [],
};

function categorize(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  for (const [category, extensions] of Object.entries(CATEGORIES)) {
    if (extensions.includes(ext)) return category;
  }
  return 'Other';
}

async function resolveTargetPath(targetDir, fileName) {
  let candidate = path.join(targetDir, fileName);
  if (!(await pathExists(candidate))) return candidate;

  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let n = 1;
  while (true) {
    candidate = path.join(targetDir, `${base}(${n})${ext}`);
    if (!(await pathExists(candidate))) return candidate;
    n += 1;
  }
}

async function copyFile(source, target, size) {
  if (size >= LARGE_FILE_THRESHOLD) {
    await pipeline(
      fs.createReadStream(source),
      fs.createWriteStream(target),
    );
  } else {
    await fsp.copyFile(source, target);
  }
}

export class Organizer extends EventEmitter {
  async organize(source, target) {
    this.emit('organize-start', { source, target });

    for (const category of Object.keys(CATEGORIES)) {
      const dir = path.join(target, category);
      await fsp.mkdir(dir, { recursive: true });
      this.emit('folder-created', { category, path: dir });
    }

    const filePaths = await collectFiles(source);
    const total = filePaths.length;

    const summary = {};
    for (const cat of Object.keys(CATEGORIES)) {
      summary[cat] = { count: 0, size: 0 };
    }

    let totalCopied = 0;
    let totalSize = 0;
    let processed = 0;

    for (const filePath of filePaths) {
      try {
        const stats = await fsp.stat(filePath);
        const category = categorize(filePath);
        const targetDir = path.join(target, category);
        const fileName = path.basename(filePath);
        const finalPath = await resolveTargetPath(targetDir, fileName);

        this.emit('copy-start', {
          source: filePath,
          target: finalPath,
          category,
          size: stats.size,
        });

        await copyFile(filePath, finalPath, stats.size);

        summary[category].count += 1;
        summary[category].size += stats.size;
        totalCopied += 1;
        totalSize += stats.size;
        processed += 1;

        this.emit('copy-complete', {
          source: filePath,
          target: finalPath,
          category,
          size: stats.size,
          processed,
          total,
        });
      } catch (error) {
        processed += 1;
        this.emit('copy-error', { path: filePath, error, processed, total });
      }
    }

    const result = { summary, totalCopied, totalSize, target };
    this.emit('organize-complete', result);
    return result;
  }
}
