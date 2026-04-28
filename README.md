# file-organizer

CLI-інструмент на Node.js для аналізу, дедуплікації, організації та очищення директорій.
Створений як демонстрація роботи з модулями `fs`, `crypto`, `stream`, `path` та `events`.

## Можливості

- **`scan`** — рекурсивне сканування директорії з детальною статистикою
  (загальна кількість/розмір, групування за типом, віком, топ найбільших файлів,
  найстаріший файл).
- **`duplicates`** — пошук файлів-дублікатів за SHA-256 хешем, обчисленим через
  потокове читання (`fs.createReadStream`), з підрахунком витраченого місця.
- **`organize`** — копіювання файлів за категоріями (Documents, Images, Archives,
  Code, Videos, Other) з автоматичним розв'язанням конфліктів імен
  (`file(1).pdf`, `file(2).pdf`, …) та використанням `pipeline()` для файлів
  ≥ 10 MB.
- **`cleanup`** — видалення файлів, старіших за вказану кількість днів, із
  безпечним режимом попереднього перегляду (dry run).

Архітектура побудована на `EventEmitter`: кожна команда — це окремий клас,
який емітує події прогресу, помилок та завершення; точка входу підписується на
ці події й малює прогрес-бар та підсумки.

## Вимоги

- Node.js **18+** (використовуються ES Modules та `fs.readdir({ withFileTypes })`).

## Встановлення

```bash
git clone <url-репозиторію>
cd file-organizer
# Зовнішніх залежностей немає — npm install не обов'язковий.
```

За бажанням можна додати симлінк, щоб викликати команду глобально:

```bash
npm link
file-organizer scan ~/Downloads
```

## Швидкий старт

```bash
# Сканування директорії
node file-organizer.js scan ~/Downloads

# Пошук дублікатів
node file-organizer.js duplicates ~/Downloads

# Організація файлів за категоріями
node file-organizer.js organize ~/Downloads --output ~/Organized

# Перегляд старих файлів (dry run, нічого не видаляється)
node file-organizer.js cleanup ~/Downloads --older-than 90

# Реальне видалення старих файлів
node file-organizer.js cleanup ~/Downloads --older-than 90 --confirm
```

Також можна використовувати npm-скрипти:

```bash
npm run scan -- ~/Downloads
npm run duplicates -- ~/Downloads
npm run organize -- ~/Downloads --output ~/Organized
npm run cleanup -- ~/Downloads --older-than 90
```

> Подвійний дефіс `--` передає всі аргументи після нього безпосередньо
> в скрипт, минаючи npm.

## Команди

### `scan <directory>`

Рекурсивно обходить вказану директорію та виводить:

- загальну кількість файлів і сумарний розмір;
- розподіл за типом (розширенням): топ-5 + згорнута категорія `(other)`;
- розподіл за віком (`Last 7 days`, `Last 30 days`, `Older than 90`);
- топ-3 найбільших файли;
- найстаріший файл.

```bash
node file-organizer.js scan ~/Downloads
```

Приклад виведення:

```
📂 Scanning: /home/user/Downloads
Processing... ████████████████████ 247/247 files

📊 Scan Results:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total files: 247
Total size: 1.20 GB

By File Type:
  .pdf     89 files   456.0 MB
  .zip     23 files   234.0 MB
  .png     67 files   187.0 MB
  .docx    45 files   123.0 MB
  .js      12 files    15.0 MB
  (other)  11 files    50.0 MB

File Age:
  Last 7 days:    45 files
  Last 30 days:   89 files
  Older than 90:  56 files

Largest files:
  1. video_lecture.mp4    450.0 MB
  2. archive_backup.zip   156.0 MB
  3. presentation.pptx    89.0 MB

Oldest file: old_report.pdf (modified 365 days ago)
```

### `duplicates <directory>`

Обчислює SHA-256 хеш кожного файлу через потокове читання та групує файли з
однаковим вмістом. Для кожної групи виводиться розмір однієї копії, повні шляхи
до всіх копій і обсяг витраченого місця.

```bash
node file-organizer.js duplicates ~/Downloads
```

Приклад виведення:

```
🔍 Searching for duplicates in: /home/user/Downloads
Calculating hashes... ████████████████████ 247/247 files

Found 3 duplicate groups (8.7 MB wasted):

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Group 1 (3 copies, 3.2 MB each):
  SHA-256: a3f2e1b8c4d5...

  📄 /home/user/Downloads/lecture.pdf
  📄 /home/user/Downloads/lecture(1).pdf
  📄 /home/user/Downloads/backup/lecture_copy.pdf

  Wasted space: 6.4 MB

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💾 Total wasted space: 8.7 MB
```

### `organize <source> --output <target>`

Копіює файли з `<source>` у `<target>`, розкладаючи їх за категоріями. Оригінали
не видаляються. Категорії:

| Категорія | Розширення |
| --- | --- |
| `Documents` | `.pdf`, `.docx`, `.doc`, `.txt`, `.md`, `.xlsx`, `.xls`, `.pptx`, `.ppt`, `.odt`, `.rtf`, `.csv` |
| `Images` | `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.bmp`, `.tiff`, `.ico` |
| `Archives` | `.zip`, `.rar`, `.tar`, `.gz`, `.7z`, `.bz2`, `.xz` |
| `Code` | `.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.jsx`, `.py`, `.java`, `.c`, `.cpp`, `.h`, `.hpp`, `.html`, `.css`, `.scss`, `.json`, `.xml`, `.yaml`, `.yml`, `.go`, `.rs`, `.rb`, `.php`, `.sh` |
| `Videos` | `.mp4`, `.avi`, `.mkv`, `.mov`, `.webm`, `.flv`, `.wmv`, `.m4v` |
| `Other` | усі інші розширення |

Файли менші за **10 MB** копіюються через `fs.copyFile`, більші — через
`stream.pipeline(fs.createReadStream(...), fs.createWriteStream(...))`, що уникає
завантаження всього файлу в пам'ять. Якщо у цільовій директорії вже існує файл
з такою самою назвою, додається суфікс `(1)`, `(2)` тощо.

Аргументи:

- `<source>` — позиційний аргумент, директорія-джерело.
- `--output <target>` — обов'язковий, директорія, в яку буде копіюватися
  результат. Створюється автоматично разом із піддиректоріями категорій.

```bash
node file-organizer.js organize ~/Downloads --output ~/Organized
```

Приклад виведення:

```
📦 Organizing: /home/user/Downloads
Target: /home/user/Organized

Creating folders...
  ✓ Documents/
  ✓ Images/
  ✓ Archives/
  ✓ Code/
  ✓ Videos/
  ✓ Other/

Copying files... ████████████████████ 247/247

✅ Organization complete!

Summary:
  Documents:  134 files → Organized/Documents/
  Images:      67 files → Organized/Images/
  Archives:    23 files → Organized/Archives/
  Code:        12 files → Organized/Code/
  Videos:       8 files → Organized/Videos/
  Other:        3 files → Organized/Other/

Total copied: 247 files (1.20 GB)
```

### `cleanup <directory> --older-than <days> [--confirm]`

Шукає файли, чий `mtime` старший за `<days>` днів. Без `--confirm` працює в
**dry run mode**: виводить список і нічого не видаляє. З `--confirm` —
видаляє файли через `fs.unlink` після показу попередження.

Аргументи:

- `<directory>` — позиційний, директорія для пошуку.
- `--older-than <days>` — обов'язковий, ціле невід'ємне число днів.
- `--confirm` — необов'язковий прапорець, який вмикає реальне видалення.

```bash
# Безпечний попередній перегляд
node file-organizer.js cleanup ~/Downloads --older-than 90

# Реальне видалення
node file-organizer.js cleanup ~/Downloads --older-than 90 --confirm
```

Приклад dry run:

```
🧹 Cleanup: /home/user/Downloads
Looking for files older than 90 days...

Found 45 files to delete:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
old_report.pdf
  Size: 2.3 MB
  Modified: 120 days ago (2025-12-29)

ancient_screenshot.png
  Size: 0.8 MB
  Modified: 365 days ago (2025-04-28)
...
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Total: 45 files (156.0 MB)

⚠️  DRY RUN MODE: No files were deleted.
To actually delete these files, run with --confirm flag.
```

Приклад з `--confirm`:

```
... (той самий список) ...

⚠️  DELETING 45 files (156.0 MB). This action cannot be undone!

Deleting... ████████████████████ 45/45

✅ Cleanup complete!
Deleted: 45 files (156.0 MB freed)
```

## Структура проєкту

```
file-organizer/
├── package.json          # Конфігурація npm, "type": "module"
├── .gitignore
├── README.md
├── file-organizer.js     # Точка входу: парсинг argv, диспетчеризація команд,
│                         # підписка на події та виведення
└── lib/
    ├── utils.js          # walkFiles, formatSize, drawProgressBar, обробка помилок
    ├── scanner.js        # class Scanner extends EventEmitter
    ├── duplicates.js     # class DuplicateFinder + потоковий SHA-256
    ├── organizer.js      # class Organizer + категоризація + pipeline()
    └── cleanup.js        # class Cleanup + dry run / confirm
```

## Архітектура EventEmitter

Кожна команда — це клас, що наслідується від `EventEmitter`. Бізнес-логіка
повністю відокремлена від CLI: класи нічого не знають про прогрес-бар або
форматування виводу. Натомість вони емітують події, на які підписується
точка входу.

| Клас | Події |
| --- | --- |
| `Scanner` | `scan-start`, `file-found`, `file-error`, `scan-complete` |
| `DuplicateFinder` | `search-start`, `file-processed`, `file-error`, `duplicates-found` |
| `Organizer` | `organize-start`, `folder-created`, `copy-start`, `copy-complete`, `copy-error`, `organize-complete` |
| `Cleanup` | `cleanup-start`, `file-checked`, `file-found`, `file-error`, `scan-complete`, `delete-start`, `file-deleted`, `delete-error`, `cleanup-complete` |

Це робить класи легко перевикористовуваними: їх можна підключити до GUI-,
веб- чи тестового середовища, замінивши лише шар відображення прогресу.

## Робота з потоками

- **`duplicates`** — `crypto.createHash('sha256')` отримує дані через
  `fs.createReadStream()`, що дозволяє хешувати файли будь-якого розміру без
  завантаження їх у пам'ять.
- **`organize`** — для файлів ≥ 10 MB використовується
  `stream.pipeline(fs.createReadStream(...), fs.createWriteStream(...))`,
  який автоматично обробляє backpressure та помилки. Менші файли копіюються
  через `fs.copyFile`.

## Обробка помилок

Усі файлові операції огорнуті у `try/catch`. Допоміжна функція
`reportFsError(error, contextPath)` у `lib/utils.js` перетворює коди Node.js
на зрозумілі повідомлення для користувача:

- `ENOENT` — шлях не існує;
- `EACCES` / `EPERM` — недостатньо прав;
- `ENOTDIR` — очікувалася директорія;
- `EISDIR` — очікувався файл;
- `EBUSY` — ресурс зайнятий;
- `EMFILE` / `ENFILE` — надто багато відкритих файлів;
- `ENOSPC` — немає вільного місця.

Помилки на рівні окремого файлу (наприклад, неможливо прочитати) не зупиняють
обробку всього набору — вони логуються попередженням, інші файли обробляються
далі. Помилки на рівні самої команди (наприклад, директорія не існує)
викликають `process.exit(1)` після виведення зрозумілого повідомлення.

## Ліцензія

MIT
