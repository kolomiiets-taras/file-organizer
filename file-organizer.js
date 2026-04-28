#!/usr/bin/env node
import path from 'path';
import { Scanner } from './lib/scanner.js';
import { DuplicateFinder } from './lib/duplicates.js';
import { Organizer } from './lib/organizer.js';
import { Cleanup } from './lib/cleanup.js';
import {
  formatSize,
  drawProgressBar,
  progressLine,
  progressEnd,
  reportFsError,
} from './lib/utils.js';

const SEPARATOR = '━'.repeat(40);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 2;
      } else {
        flags[key] = true;
        i += 1;
      }
    } else {
      positional.push(arg);
      i += 1;
    }
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`file-organizer — CLI tool to organize files

Usage:
  node file-organizer.js scan <directory>
  node file-organizer.js duplicates <directory>
  node file-organizer.js organize <source> --output <target>
  node file-organizer.js cleanup <directory> --older-than <days> [--confirm]

Examples:
  node file-organizer.js scan ~/Downloads
  node file-organizer.js duplicates ~/Downloads
  node file-organizer.js organize ~/Downloads --output ~/Organized
  node file-organizer.js cleanup ~/Downloads --older-than 90
  node file-organizer.js cleanup ~/Downloads --older-than 90 --confirm
`);
}

async function runScan(directory) {
  const scanner = new Scanner();

  scanner.on('scan-start', ({ directory }) => {
    console.log(`📂 Scanning: ${directory}`);
  });

  scanner.on('file-found', ({ processed, total }) => {
    progressLine(`Processing... ${drawProgressBar(processed, total)} files`);
  });

  scanner.on('file-error', ({ path: p, error }) => {
    progressEnd();
    console.warn(`⚠️  Skipped ${p}: ${error.message}`);
  });

  scanner.on('scan-complete', (stats) => {
    progressEnd();
    console.log('');
    console.log('📊 Scan Results:');
    console.log(SEPARATOR);
    console.log(`Total files: ${stats.totalFiles}`);
    console.log(`Total size: ${formatSize(stats.totalSize)}`);

    console.log('');
    console.log('By File Type:');
    const sortedExt = [...stats.byExtension.entries()].sort(
      (a, b) => b[1].count - a[1].count,
    );
    const top = sortedExt.slice(0, 5);
    const rest = sortedExt.slice(5);
    for (const [ext, info] of top) {
      console.log(
        `  ${ext.padEnd(7)} ${String(info.count).padStart(3)} files   ${formatSize(info.totalSize)}`,
      );
    }
    if (rest.length > 0) {
      const restCount = rest.reduce((s, [, info]) => s + info.count, 0);
      const restSize = rest.reduce((s, [, info]) => s + info.totalSize, 0);
      console.log(
        `  (other) ${String(restCount).padStart(3)} files   ${formatSize(restSize)}`,
      );
    }

    console.log('');
    console.log('File Age:');
    console.log(`  Last 7 days:    ${stats.ageDistribution.last7} files`);
    console.log(`  Last 30 days:   ${stats.ageDistribution.last30} files`);
    console.log(`  Older than 90:  ${stats.ageDistribution.older90} files`);

    if (stats.largest.length > 0) {
      console.log('');
      console.log('Largest files:');
      stats.largest.forEach((f, i) => {
        console.log(`  ${i + 1}. ${path.basename(f.path)}    ${formatSize(f.size)}`);
      });
    }

    if (stats.oldest) {
      console.log('');
      console.log(
        `Oldest file: ${path.basename(stats.oldest.path)} (modified ${stats.oldest.ageDays} days ago)`,
      );
    }
  });

  try {
    await scanner.scan(directory);
  } catch (error) {
    progressEnd();
    reportFsError(error, directory);
    process.exit(1);
  }
}

async function runDuplicates(directory) {
  const finder = new DuplicateFinder();

  finder.on('search-start', ({ directory }) => {
    console.log(`🔍 Searching for duplicates in: ${directory}`);
  });

  finder.on('file-processed', ({ processed, total }) => {
    progressLine(`Calculating hashes... ${drawProgressBar(processed, total)} files`);
  });

  finder.on('file-error', ({ path: p, error }) => {
    progressEnd();
    console.warn(`⚠️  Skipped ${p}: ${error.message}`);
  });

  finder.on('duplicates-found', ({ groups, wastedSpace }) => {
    progressEnd();
    console.log('');
    if (groups.length === 0) {
      console.log('✅ No duplicates found.');
      return;
    }

    console.log(`Found ${groups.length} duplicate groups (${formatSize(wastedSpace)} wasted):`);
    console.log('');

    groups.forEach((group, idx) => {
      console.log(SEPARATOR);
      console.log(
        `Group ${idx + 1} (${group.copies} copies, ${formatSize(group.size)} each):`,
      );
      console.log(`  SHA-256: ${group.hash.slice(0, 12)}...`);
      console.log('');
      for (const p of group.paths) {
        console.log(`  📄 ${p}`);
      }
      console.log('');
      console.log(`  Wasted space: ${formatSize(group.wasted)}`);
      console.log('');
    });

    console.log(SEPARATOR);
    console.log(`💾 Total wasted space: ${formatSize(wastedSpace)}`);
  });

  try {
    await finder.find(directory);
  } catch (error) {
    progressEnd();
    reportFsError(error, directory);
    process.exit(1);
  }
}

async function runOrganize(source, target) {
  const organizer = new Organizer();
  let copyHeaderShown = false;

  organizer.on('organize-start', ({ source, target }) => {
    console.log(`📦 Organizing: ${source}`);
    console.log(`Target: ${target}`);
    console.log('');
    console.log('Creating folders...');
  });

  organizer.on('folder-created', ({ category }) => {
    console.log(`  ✓ ${category}/`);
  });

  organizer.on('copy-start', () => {
    if (!copyHeaderShown) {
      console.log('');
      copyHeaderShown = true;
    }
  });

  organizer.on('copy-complete', ({ processed, total }) => {
    progressLine(`Copying files... ${drawProgressBar(processed, total)}`);
  });

  organizer.on('copy-error', ({ path: p, error, processed, total }) => {
    progressEnd();
    console.warn(`⚠️  Failed to copy ${p}: ${error.message}`);
    progressLine(`Copying files... ${drawProgressBar(processed, total)}`);
  });

  organizer.on('organize-complete', ({ summary, totalCopied, totalSize, target }) => {
    progressEnd();
    console.log('');
    console.log('✅ Organization complete!');
    console.log('');
    console.log('Summary:');
    const targetName = path.basename(target) || target;
    for (const [category, info] of Object.entries(summary)) {
      const padCount = String(info.count).padStart(3);
      console.log(
        `  ${(category + ':').padEnd(11)} ${padCount} files → ${path.join(targetName, category)}/`,
      );
    }
    console.log('');
    console.log(`Total copied: ${totalCopied} files (${formatSize(totalSize)})`);
  });

  try {
    await organizer.organize(source, target);
  } catch (error) {
    progressEnd();
    reportFsError(error, source);
    process.exit(1);
  }
}

async function runCleanup(directory, olderThanDays, confirm) {
  const cleanup = new Cleanup();

  cleanup.on('cleanup-start', ({ olderThanDays }) => {
    console.log(`🧹 Cleanup: ${directory}`);
    console.log(`Looking for files older than ${olderThanDays} days...`);
    console.log('');
  });

  cleanup.on('file-checked', ({ processed, total }) => {
    progressLine(`Checking files... ${drawProgressBar(processed, total)}`);
  });

  cleanup.on('file-error', ({ path: p, error }) => {
    progressEnd();
    console.warn(`⚠️  Skipped ${p}: ${error.message}`);
  });

  cleanup.on('scan-complete', ({ candidates, totalSize, dryRun }) => {
    progressEnd();
    console.log('');
    if (candidates.length === 0) {
      console.log('✅ No files older than threshold.');
      return;
    }

    console.log(`Found ${candidates.length} files to delete:`);
    console.log('');
    console.log(SEPARATOR);
    const previewCount = Math.min(candidates.length, 5);
    for (let i = 0; i < previewCount; i += 1) {
      const item = candidates[i];
      const dateStr = item.mtime.toISOString().slice(0, 10);
      console.log(path.basename(item.path));
      console.log(`  Size: ${formatSize(item.size)}`);
      console.log(`  Modified: ${item.ageDays} days ago (${dateStr})`);
      console.log('');
    }
    if (candidates.length > previewCount) {
      console.log(`... (${candidates.length - previewCount} more files)`);
    }
    console.log(SEPARATOR);
    console.log('');
    console.log(`Total: ${candidates.length} files (${formatSize(totalSize)})`);
    console.log('');

    if (dryRun) {
      console.log('⚠️  DRY RUN MODE: No files were deleted.');
      console.log('To actually delete these files, run with --confirm flag.');
    }
  });

  cleanup.on('delete-start', ({ count, totalSize }) => {
    console.log(
      `⚠️  DELETING ${count} files (${formatSize(totalSize)}). This action cannot be undone!`,
    );
    console.log('');
  });

  cleanup.on('file-deleted', ({ processed, total }) => {
    progressLine(`Deleting... ${drawProgressBar(processed, total)}`);
  });

  cleanup.on('delete-error', ({ path: p, error }) => {
    progressEnd();
    console.warn(`⚠️  Failed to delete ${p}: ${error.message}`);
  });

  cleanup.on('cleanup-complete', ({ deletedCount, deletedSize, dryRun, candidates }) => {
    if (!dryRun && candidates.length > 0) {
      progressEnd();
      console.log('');
      console.log('✅ Cleanup complete!');
      console.log(`Deleted: ${deletedCount} files (${formatSize(deletedSize)} freed)`);
    }
  });

  try {
    await cleanup.run(directory, olderThanDays, { confirm });
  } catch (error) {
    progressEnd();
    reportFsError(error, directory);
    process.exit(1);
  }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0];

  if (!command || flags.help || flags.h || command === 'help') {
    printHelp();
    process.exit(command ? 0 : 1);
  }

  switch (command) {
    case 'scan': {
      const dir = positional[1];
      if (!dir) {
        console.error('❌ Error: Missing directory argument.');
        printHelp();
        process.exit(1);
      }
      await runScan(path.resolve(dir));
      break;
    }
    case 'duplicates': {
      const dir = positional[1];
      if (!dir) {
        console.error('❌ Error: Missing directory argument.');
        printHelp();
        process.exit(1);
      }
      await runDuplicates(path.resolve(dir));
      break;
    }
    case 'organize': {
      const src = positional[1];
      const tgt = flags.output;
      if (!src) {
        console.error('❌ Error: Missing source directory argument.');
        printHelp();
        process.exit(1);
      }
      if (!tgt || tgt === true) {
        console.error('❌ Error: --output <target> is required for organize.');
        printHelp();
        process.exit(1);
      }
      await runOrganize(path.resolve(src), path.resolve(tgt));
      break;
    }
    case 'cleanup': {
      const dir = positional[1];
      const olderRaw = flags['older-than'];
      const olderThan = Number.parseInt(olderRaw, 10);
      if (!dir) {
        console.error('❌ Error: Missing directory argument.');
        printHelp();
        process.exit(1);
      }
      if (!Number.isFinite(olderThan) || olderThan < 0) {
        console.error('❌ Error: --older-than <days> must be a non-negative integer.');
        printHelp();
        process.exit(1);
      }
      await runCleanup(path.resolve(dir), olderThan, Boolean(flags.confirm));
      break;
    }
    default:
      console.error(`❌ Error: Unknown command: ${command}`);
      printHelp();
      process.exit(1);
  }
}

main().catch((error) => {
  progressEnd();
  console.error(`❌ Unexpected error: ${error.message}`);
  process.exit(1);
});
