import { clipboard, mainWindow, Database, type IListViewCommand } from '@public-tauri/api';
import { ContentType, DATABASE_PATH, getHash } from './const';

let db: ReturnType<typeof Database['get']> | null = null;

const formatDate = (date: Date, format = 'yyyy-MM-dd hh:mm:ss') => {
  const o = {
    'M+': date.getMonth() + 1,
    'd+': date.getDate(),
    'h+': date.getHours(),
    'm+': date.getMinutes(),
    's+': date.getSeconds(),
    'q+': Math.floor((date.getMonth() + 3) / 3),
    S: date.getMilliseconds(),
  };
  let fmt = format;
  if (/(y+)/.test(fmt)) {
    fmt = fmt.replace(RegExp.$1, (`${date.getFullYear()}`).substr(4 - RegExp.$1.length));
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const k in o) {
    if (new RegExp(`(${k})`).test(fmt)) {
      // @ts-ignore
      fmt = fmt.replace(RegExp.$1, (RegExp.$1.length === 1) ? (o[k]) : ((`00${o[k]}`).substr((`${o[k]}`).length)));
    }
  }
  return fmt;
};

const createDatabase = async () => {
  const sql = `CREATE TABLE IF NOT EXISTS clipboardHistory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contentType INTEGER NOT NULL,
    text TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    lastUseAt TEXT NOT NULL,
    content BLOB NULL DEFAULT NULL,
    application TEXT NULL DEFAULT NULL,
    hash TEXT NULL UNIQUE
  );`;
  db = await Database.load(DATABASE_PATH).catch((err) => {
    console.error('Error creating Database', err);
    throw err;
  });
  await db.execute(sql);
  await db.execute('CREATE INDEX IF NOT EXISTS hashIndex on clipboardHistory(hash)');
};

const firstId = (rows: { id: number }[] | null | undefined) => {
  const id = rows?.[0]?.id;
  return typeof id === 'number' ? id : null;
};

const findRecordId = async (hash: string, text?: string) => {
  if (!db) return null;
  const byHash = await db.select<{ id: number }[]>(
    'SELECT id FROM clipboardHistory WHERE hash = $1 LIMIT 1',
    [hash],
  );
  const hashId = firstId(byHash);
  if (hashId) return hashId;
  if (!text) return null;
  const byText = await db.select<{ id: number }[]>(
    'SELECT id FROM clipboardHistory WHERE text = $1 ORDER BY lastUseAt DESC LIMIT 1',
    [text],
  );
  return firstId(byText);
};

const touchRecordById = async (id: number) => {
  if (!db) return null;
  const lastUseAt = formatDate(new Date());
  await db.execute(
    'UPDATE clipboardHistory SET lastUseAt = $1 WHERE id = $2',
    [lastUseAt, id],
  );
  return lastUseAt;
};

const insertRecord = async (record: {
  contentType: number;
  text: string;
  content: Uint8Array | null;
  hash: string;
}) => {
  if (!db) return;
  const sql = `INSERT INTO clipboardHistory(contentType, text, content, createdAt, lastUseAt, hash)
               values ($1, $2, $3, $4, $5, $6)`;
  return db.execute(sql, [
    record.contentType,
    record.text,
    record.content,
    formatDate(new Date()),
    formatDate(new Date()),
    record.hash,
  ]);
};

// 截断文本用于显示
const truncateText = (text: string, maxLen = 100): string => {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}...`;
};

// 清理过期记录（保留 30 天）
const cleanupExpired = async () => {
  if (!db) return;
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 30);
  const cutoffStr = formatDate(cutoffDate);
  await db.execute(
    'DELETE FROM clipboardHistory WHERE createdAt < $1',
    [cutoffStr],
  );
  const wasLoaded = recentLoaded;
  recentVersion += 1;
  recentRecords = await loadRecentFromDb();
  recentLoaded = true;
  if (wasLoaded) await reloadActiveList();
  console.log('Cleaned up expired clipboard records');
};

const RECENT_LIMIT = 20;

type ClipboardRow = {
  id: number
  contentType: number
  text: string
  createdAt: string
  lastUseAt: string
  content: string | null
  hash: string | null
};

let recentRecords: ClipboardRow[] = [];
let recentLoaded = false;
let recentVersion = 0;

const loadRecentFromDb = async () => {
  if (!db) return [];
  return db.select<ClipboardRow[]>(
    `SELECT * FROM clipboardHistory ORDER BY lastUseAt DESC LIMIT ${RECENT_LIMIT}`,
  );
};

const rememberRecent = (row: ClipboardRow) => {
  recentVersion += 1;
  recentLoaded = true;
  recentRecords = [row, ...recentRecords.filter(item => item.id !== row.id)].slice(0, RECENT_LIMIT);
};

const pinRecent = (id: number, lastUseAt: string) => {
  const index = recentRecords.findIndex(item => item.id === id);
  if (index < 0) return false;
  rememberRecent({ ...recentRecords[index], lastUseAt });
  return true;
};

const readRowById = async (id: number) => {
  if (!db) return null;
  const rows = await db.select<ClipboardRow[]>(
    'SELECT * FROM clipboardHistory WHERE id = $1 LIMIT 1',
    [id],
  );
  return rows[0] ?? null;
};

const readRowByHash = async (hash: string) => {
  if (!db) return null;
  const rows = await db.select<ClipboardRow[]>(
    'SELECT * FROM clipboardHistory WHERE hash = $1 LIMIT 1',
    [hash],
  );
  return rows[0] ?? null;
};

/** 写入后同步内存里的最近 20 条。已在缓存中的记录不再查整行。 */
const syncRecentById = async (id: number) => {
  const lastUseAt = await touchRecordById(id);
  if (!lastUseAt) return;
  if (pinRecent(id, lastUseAt)) return;
  const row = await readRowById(id);
  if (row) rememberRecent(row);
};

const syncRecentByHash = async (hash: string) => {
  const row = await readRowByHash(hash);
  if (row) rememberRecent(row);
};

const dbReady = createDatabase()
  .then(async () => {
    clipboard.startListening();
    // 启动时清理过期记录
    await cleanupExpired();
    // 每小时清理一次
    setInterval(cleanupExpired, 60 * 60 * 1000);
  })
  .catch((err) => {
    console.error('Failed to init clipboard database', err);
  });

const recentReady = dbReady.then(async () => {
  if (recentLoaded) return;
  const version = recentVersion;
  const rows = await loadRecentFromDb();
  if (version !== recentVersion) {
    const cachedIds = new Set(recentRecords.map(item => item.id));
    recentRecords = [...recentRecords, ...rows.filter(item => !cachedIds.has(item.id))].slice(0, RECENT_LIMIT);
  } else {
    recentRecords = rows;
  }
  recentLoaded = true;
}).catch((err) => {
  console.error('clipboard recent cache failed', err);
  recentLoaded = true;
});

const ensureDbReady = async () => {
  await dbReady;
  return db;
};

let suppressClipboardUntil = 0;

const rememberClipboard = async (text: string | null, imgbase64: string | null) => {
  const textValue = typeof text === 'string' ? text : '';

  // 正文已在历史里时先置顶。网页复制经常同时带一份图片，不能因此放过原来的文本记录。
  if (textValue) {
    const id = await findRecordId(await getHash(textValue), textValue);
    if (id) {
      await syncRecentById(id);
      await reloadActiveList();
      return;
    }
  }

  if (imgbase64) {
    const hash = await getHash(imgbase64);
    const id = await findRecordId(hash);
    if (id) {
      await syncRecentById(id);
      await reloadActiveList();
      return;
    }
    await insertRecord({
      contentType: ContentType.image,
      text: `[图片] ${formatDate(new Date())}`,
      content: imgbase64,
      hash,
    });
    await syncRecentByHash(hash);
    await reloadActiveList();
    return;
  }

  if (!textValue) return;
  const textHash = await getHash(textValue);
  await insertRecord({
    contentType: ContentType.text,
    text: textValue,
    content: null,
    hash: textHash,
  });
  await syncRecentByHash(textHash);
  await reloadActiveList();
};

clipboard.onClipboardUpdate(async () => {
  if (Date.now() < suppressClipboardUntil) return;
  try {
    const [text, imgbase64] = await Promise.all([
      clipboard.readText().catch(() => null),
      clipboard.readImageBase64().catch(() => null),
    ]);
    await ensureDbReady();
    await rememberClipboard(text, imgbase64);
  } catch (err) {
    console.error('clipboard update failed', err);
  }
});

const queryRecordList = async (keyword: string) => {
  const database = await ensureDbReady();
  if (!database) return [];

  // 图片类型不参与搜索
  return database.select<ClipboardRow[]>(
    'SELECT * FROM clipboardHistory WHERE contentType = 0 AND text LIKE $1 ORDER BY lastUseAt DESC LIMIT 30',
    [`%${keyword}%`],
  );
};

const buildListItem = (item: any) => {
  const subtitle = `创建于: ${item.createdAt}`;
  const isImage = item.contentType === ContentType.image;

  return {
    key: `plugin:clipboard:${item.id}`,
    id: item.id,
    title: item.text,
    subtitle,
    icon: isImage ? `data:image/png;base64,${item.content}` : './assets/text.png',
    contentValue: item.text,
    contentType: item.contentType,
    actions: [
      {
        name: 'paste',
        title: '粘贴',
      },
    ],
  };
};

const search = async (keyword: string) => {
  const list = await queryRecordList(keyword);
  return list.map(buildListItem);
};

const recentListItems = () => recentRecords.map(buildListItem);

let activeQuery = '';
let activeSetList: ((list: any[]) => void) | null = null;
let listSeq = 0;

const publishList = async (keyword: string | undefined, setList: (list: any[]) => void) => {
  const seq = ++listSeq;
  const query = (keyword || '').trim();
  activeQuery = query;
  activeSetList = setList;
  // 不带关键词时直接用内存里的最近 20 条，不再查库。
  if (!query) {
    if (!recentLoaded) await recentReady;
    if (seq !== listSeq) return;
    setList(recentListItems());
    return;
  }
  const list = await search(query);
  if (seq !== listSeq) return;
  setList(list);
};

const reloadActiveList = async () => {
  if (!activeSetList) return;
  await publishList(activeQuery, activeSetList);
};

const showList = async (keyword: string | undefined, setList: (list: any[]) => void) => {
  await publishList(keyword, setList);
};

const listView: IListViewCommand = {
  async onShow(_query, _action, setList) {
    try {
      await showList(undefined, setList);
    } catch (err) {
      console.error('clipboard onShow failed', err);
      setList([]);
    }
  },
  onHide() {
    activeSetList = null;
  },
  onSearch: async (value: string, setList: (list: any[]) => void) => {
    try {
      await showList(value, setList);
    } catch (err) {
      console.error('clipboard onSearch failed', err);
      setList([]);
    }
  },
  async onSelect(item) {
    let el: HTMLElement;
    if (item.contentType === ContentType.image) {
      const div = document.createElement('div');
      div.style.cssText = 'width:100%;height:var(--preview-height);display:flex;justify-content:center;align-items:center;';
      const img = document.createElement('img');
      img.src = item.icon;
      img.style.cssText = 'max-width:100%;max-height:100%';
      div.appendChild(img);
      el = div;
    } else {
      el = document.createElement('pre');
      el.textContent = item.contentValue;
      el.style.cssText = 'border-radius:6px;height:var(--preview-height);overflow:auto;box-sizing:border-box;padding:12px;';
    }
    return el;
  },
  async onAction(item) {
    suppressClipboardUntil = Date.now() + 2000;
    try {
      await ensureDbReady();
      if (item.id != null) {
        await syncRecentById(Number(item.id));
      }
      await reloadActiveList();
      if (item.contentType === ContentType.image) {
        const base64 = String(item.icon || '').replace(/^data:image\/\w+;base64,/, '');
        if (base64) await clipboard.writeImageBase64(base64);
      } else {
        await clipboard.writeText(item.contentValue ?? '');
      }
    } catch (err) {
      console.error('clipboard paste failed', err);
    }
    await mainWindow.hide();
    clipboard.paste();
  },
};

export default listView;
