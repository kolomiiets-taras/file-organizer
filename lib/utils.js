import fs from 'fs/promises';
import path from 'path';

export async function* walkFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(fullPath);
    } else if (entry.isFile()) {
      yield fullPath;
    }
  }
}

export async function collectFiles(dir) {
  const result = [];
  for await (const filePath of walkFiles(dir)) {
    result.push(filePath);
  }
  return result;
}

export function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function drawProgressBar(current, total, width = 20) {
  if (total === 0) return `${'░'.repeat(width)} 0/0`;
  const ratio = Math.min(1, current / total);
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${current}/${total}`;
}

export function progressLine(text) {
  if (process.stdout.isTTY) {
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    process.stdout.write(text);
  }
}

export function progressEnd() {
  if (process.stdout.isTTY) {
    process.stdout.write('\n');
  }
}

export function reportFsError(error, contextPath) {
  if (error.code === 'ENOENT') {
    console.error(`❌ Error: Path not found: ${contextPath}`);
  } else if (error.code === 'EACCES') {
    console.error(`❌ Error: Permission denied: ${contextPath}`);
  } else if (error.code === 'ENOTDIR') {
    console.error(`❌ Error: Expected a directory but got a file: ${contextPath}`);
  } else if (error.code === 'EISDIR') {
    console.error(`❌ Error: Expected a file but got a directory: ${contextPath}`);
  } else if (error.code === 'EPERM') {
    console.error(`❌ Error: Operation not permitted: ${contextPath}`);
  } else if (error.code === 'EBUSY') {
    console.error(`❌ Error: Resource is busy or locked: ${contextPath}`);
  } else if (error.code === 'EMFILE' || error.code === 'ENFILE') {
    console.error(`❌ Error: Too many open files. Try again with fewer files.`);
  } else if (error.code === 'ENOSPC') {
    console.error(`❌ Error: No space left on device.`);
  } else {
    console.error(`❌ Unexpected error (${error.code || 'UNKNOWN'}): ${error.message}`);
  }
}

export async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
