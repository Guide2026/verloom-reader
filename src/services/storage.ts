import type {
  CachedChapterContent,
  DriveSyncConfig,
  ReaderBook,
  ReaderSettings,
  ReadingProgress
} from '../types/reader'

const DB_NAME = 'verloom-reader-db'
const DB_VERSION = 1

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  paperTheme: 'tomato',
  turnMode: 'paged',
  fontSize: 20,
  lineHeight: 1.88,
  paragraphGap: 18,
  indentFirstLine: true,
  fontFamily: 'sans'
}

export const DEFAULT_DRIVE_CONFIG: DriveSyncConfig = {
  clientId: '',
  syncFolderName: 'VerloomSync'
}

const SETTINGS_KEY = 'vlr:settings:v1'
const DRIVE_KEY = 'vlr:driveConfig:v1'

export function readReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_READER_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>
    return {
      ...DEFAULT_READER_SETTINGS,
      ...parsed
    }
  } catch {
    return { ...DEFAULT_READER_SETTINGS }
  }
}

export function saveReaderSettings(next: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
}

export function readDriveConfig(): DriveSyncConfig {
  try {
    const raw = localStorage.getItem(DRIVE_KEY)
    if (!raw) return { ...DEFAULT_DRIVE_CONFIG }
    const parsed = JSON.parse(raw) as Partial<DriveSyncConfig>
    return {
      clientId: (parsed.clientId || '').trim(),
      syncFolderName: (parsed.syncFolderName || 'VerloomSync').trim() || 'VerloomSync',
      lastSyncedAt: parsed.lastSyncedAt
    }
  } catch {
    return { ...DEFAULT_DRIVE_CONFIG }
  }
}

export function saveDriveConfig(next: DriveSyncConfig): void {
  try {
    localStorage.setItem(
      DRIVE_KEY,
      JSON.stringify({
        clientId: next.clientId.trim(),
        syncFolderName: next.syncFolderName.trim() || 'VerloomSync',
        lastSyncedAt: next.lastSyncedAt
      })
    )
  } catch {
    // ignore
  }
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'bookUid' })
      }
      if (!db.objectStoreNames.contains('chapters')) {
        const chStore = db.createObjectStore('chapters', { keyPath: 'key' })
        chStore.createIndex('by_book', 'bookUid', { unique: false })
      }
      if (!db.objectStoreNames.contains('progress')) {
        db.createObjectStore('progress', { keyPath: 'bookUid' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('无法打开手机本地离线数据库'))
  })
  return dbPromise
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('本地数据库写入失败'))
    tx.onabort = () => reject(tx.error || new Error('本地数据库写入已中止'))
  })
}

export function makeChapterKey(bookUid: string, chapterUid: string): string {
  return `${bookUid}::${chapterUid}`
}

export async function listAllBooks(): Promise<ReaderBook[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readonly')
    const req = tx.objectStore('books').getAll()
    req.onsuccess = () => resolve((req.result as ReaderBook[]) || [])
    req.onerror = () => reject(req.error)
  })
}

export async function saveBook(book: ReaderBook): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('books', 'readwrite')
  tx.objectStore('books').put(book)
  await txDone(tx)
}

export async function deleteBookAndCache(bookUid: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['books', 'chapters', 'progress'], 'readwrite')
  tx.objectStore('books').delete(bookUid)
  tx.objectStore('progress').delete(bookUid)

  const chStore = tx.objectStore('chapters')
  const index = chStore.index('by_book')
  const range = IDBKeyRange.only(bookUid)
  await new Promise<void>((resolve, reject) => {
    const cursorReq = index.openCursor(range)
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result
      if (cursor) {
        cursor.delete()
        cursor.continue()
      } else {
        resolve()
      }
    }
    cursorReq.onerror = () => reject(cursorReq.error)
  })

  await txDone(tx)
}

export async function getCachedChapter(
  bookUid: string,
  chapterUid: string
): Promise<CachedChapterContent | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chapters', 'readonly')
    const req = tx.objectStore('chapters').get(makeChapterKey(bookUid, chapterUid))
    req.onsuccess = () => resolve((req.result as CachedChapterContent) || null)
    req.onerror = () => reject(req.error)
  })
}

export async function getBookCachedChapterMap(
  bookUid: string
): Promise<Map<string, CachedChapterContent>> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chapters', 'readonly')
    const index = tx.objectStore('chapters').index('by_book')
    const req = index.getAll(IDBKeyRange.only(bookUid))
    req.onsuccess = () => {
      const map = new Map<string, CachedChapterContent>()
      for (const item of (req.result as CachedChapterContent[]) || []) {
        map.set(item.chapterUid, item)
      }
      resolve(map)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function saveChaptersBatch(chapters: CachedChapterContent[]): Promise<void> {
  if (chapters.length === 0) return
  const db = await openDb()
  const tx = db.transaction('chapters', 'readwrite')
  const store = tx.objectStore('chapters')
  for (const ch of chapters) {
    store.put(ch)
  }
  await txDone(tx)
}

export async function listAllProgress(): Promise<Record<string, ReadingProgress>> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('progress', 'readonly')
    const req = tx.objectStore('progress').getAll()
    req.onsuccess = () => {
      const out: Record<string, ReadingProgress> = {}
      for (const p of (req.result as ReadingProgress[]) || []) {
        out[p.bookUid] = p
      }
      resolve(out)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function saveReadingProgress(progress: ReadingProgress): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('progress', 'readwrite')
  tx.objectStore('progress').put(progress)
  await txDone(tx)
}
