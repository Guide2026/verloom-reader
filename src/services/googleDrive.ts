import type {
  CachedChapterContent,
  ReaderBook,
  ReaderChapterEntry,
  ReaderVolumeEntry,
  SyncProgressState
} from '../types/reader'
import { parseVerloomMarkdown } from '../utils/markdown'
import {
  getBookCachedChapterMap,
  listAllBooks,
  makeChapterKey,
  saveBook,
  saveChaptersBatch
} from './storage'

interface DriveFileItem {
  id: string
  name: string
  mimeType: string
  modifiedTime?: string
}

interface VerloomProjectJson {
  bookUid?: string
  title?: string
  author?: string
  coverRelPath?: string | null
  volumes?: Array<{
    uid: string
    title: string
    folderName: string
    isExtra?: boolean
    chapters: Array<{
      uid: string
      title: string
      fileName: string
      wordCount?: number
      updatedAt?: string
    }>
  }>
}

interface GisTokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (resp: GisTokenResponse) => void
            error_callback?: (err: { type?: string; message?: string }) => void
          }) => GisTokenClient
        }
      }
    }
  }
}

const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

let cachedToken: { token: string; expiresAt: number } | null = null
let gisLoadPromise: Promise<void> | null = null

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisLoadPromise) return gisLoadPromise
  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      gisLoadPromise = null
      reject(new Error('无法加载 Google 登录组件，请确认手机代理已开启并能访问 Google。'))
    }
    document.head.appendChild(script)
  })
  return gisLoadPromise
}

export async function requestDriveReadOnlyToken(
  clientId: string,
  forcePrompt = false
): Promise<string> {
  const cleanId = clientId.trim()
  if (!cleanId) {
    throw new Error('请先填写你的 Google OAuth Client ID（只读授权，5 分钟一次性配置）。')
  }

  if (!forcePrompt && cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token
  }

  await loadGoogleIdentityScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) {
    throw new Error('Google 登录服务未就绪，请刷新页面后重试。')
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const client = oauth2.initTokenClient({
      client_id: cleanId,
      scope: DRIVE_READONLY_SCOPE,
      callback: (resp) => {
        if (settled) return
        settled = true
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google 授权被取消或失败。'))
          return
        }
        const ttl = Number(resp.expires_in || 3500) * 1000
        cachedToken = {
          token: resp.access_token,
          expiresAt: Date.now() + ttl
        }
        resolve(resp.access_token)
      },
      error_callback: (err) => {
        if (settled) return
        settled = true
        reject(
          new Error(
            err?.type === 'popup_closed'
              ? '你关闭了 Google 登录弹窗，未完成授权。'
              : '无法弹出 Google 授权窗口，请允许浏览器弹窗后重试。'
          )
        )
      }
    })
    client.requestAccessToken({ prompt: forcePrompt ? 'consent' : '' })
  })
}

export function clearDriveToken(): void {
  cachedToken = null
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

async function driveListFiles(token: string, query: string): Promise<DriveFileItem[]> {
  const out: DriveFileItem[] = []
  let pageToken = ''
  do {
    const params = new URLSearchParams({
      q: `${query} and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime)',
      pageSize: '200',
      orderBy: 'name'
    })
    if (pageToken) params.set('pageToken', pageToken)

    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    if (res.status === 401) {
      cachedToken = null
      throw new Error('Google 登录态已过期，请再点一次「同步云端书库」重新授权。')
    }
    if (!res.ok) {
      throw new Error(`读取 Google Drive 目录失败（HTTP ${res.status}）`)
    }
    const data = (await res.json()) as { files?: DriveFileItem[]; nextPageToken?: string }
    if (Array.isArray(data.files)) out.push(...data.files)
    pageToken = data.nextPageToken || ''
  } while (pageToken)
  return out
}

async function driveDownloadText(token: string, fileId: string): Promise<string> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  )
  if (!res.ok) throw new Error(`下载正文失败（HTTP ${res.status}）`)
  return res.text()
}

async function driveDownloadDataUrl(token: string, fileId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

async function resolveRelativeDriveFile(
  token: string,
  rootFolderId: string,
  relPath: string
): Promise<DriveFileItem | null> {
  const parts = relPath
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return null

  let currentParent = rootFolderId
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i]
    const isLast = i === parts.length - 1
    const q = isLast
      ? `'${currentParent}' in parents and name = '${escapeDriveQuery(seg)}'`
      : `'${currentParent}' in parents and name = '${escapeDriveQuery(seg)}' and mimeType = '${FOLDER_MIME}'`
    const matches = await driveListFiles(token, q)
    if (matches.length === 0) return null
    if (isLast) return matches[0]
    currentParent = matches[0].id
  }
  return null
}

/**
 * Syncs all Verloom books inside Google Drive's `VerloomSync` folder into local IndexedDB.
 * 100% READ-ONLY — never creates, modifies, or deletes any file on Google Drive!
 */
export async function syncVerloomFromGoogleDrive(
  clientId: string,
  syncFolderName: string,
  onProgress: (state: SyncProgressState) => void
): Promise<{ booksSynced: number; chaptersUpdated: number; chaptersReused: number }> {
  onProgress({ phase: 'auth', message: '正在连接 Google Drive（只读权限）…', current: 0, total: 1 })
  const token = await requestDriveReadOnlyToken(clientId)

  const folderName = syncFolderName.trim() || 'VerloomSync'
  onProgress({
    phase: 'scanning',
    message: `正在云端查找「${folderName}」文件夹…`,
    current: 0,
    total: 1
  })

  const rootMatches = await driveListFiles(
    token,
    `name = '${escapeDriveQuery(folderName)}' and mimeType = '${FOLDER_MIME}'`
  )
  if (rootMatches.length === 0) {
    throw new Error(
      `在你的 Google Drive 里没有找到名为「${folderName}」的文件夹。请先在电脑版 Verloom 中完成一次 Google Drive 同步，或检查文件夹名称。`
    )
  }

  const syncRootId = rootMatches[0].id
  const bookFolders = await driveListFiles(
    token,
    `'${syncRootId}' in parents and mimeType = '${FOLDER_MIME}'`
  )
  if (bookFolders.length === 0) {
    throw new Error(`「${folderName}」文件夹里还没有同步好的作品子目录。`)
  }

  const existingBooks = await listAllBooks()
  const existingBookMap = new Map(existingBooks.map((b) => [b.bookUid, b]))

  interface PendingChapterPull {
    bookUid: string
    chapterUid: string
    fallbackTitle: string
    driveFile: DriveFileItem
  }

  const preparedBooks: Array<{
    book: ReaderBook
    coverFile: DriveFileItem | null
    pulls: PendingChapterPull[]
    reusedCount: number
  }> = []

  // Step 1: Scan all books & figure out incremental chapter diff
  for (let bIdx = 0; bIdx < bookFolders.length; bIdx += 1) {
    const bf = bookFolders[bIdx]
    onProgress({
      phase: 'scanning',
      message: `正在扫描目录：${bf.name} (${bIdx + 1}/${bookFolders.length})…`,
      current: bIdx,
      total: bookFolders.length
    })

    const children = await driveListFiles(token, `'${bf.id}' in parents`)
    const subFolderByName = new Map(
      children.filter((c) => c.mimeType === FOLDER_MIME).map((c) => [c.name, c])
    )

    // Locate .novel-studio/project.json or root project.json
    let projFile: DriveFileItem | null = null
    const hiddenDir = subFolderByName.get('.novel-studio')
    if (hiddenDir) {
      const hiddenFiles = await driveListFiles(
        token,
        `'${hiddenDir.id}' in parents and name = 'project.json'`
      )
      projFile = hiddenFiles[0] || null
    }
    if (!projFile) {
      projFile = children.find((c) => c.name === 'project.json') || null
    }
    if (!projFile) continue

    let cfg: VerloomProjectJson
    try {
      const rawJson = await driveDownloadText(token, projFile.id)
      cfg = JSON.parse(rawJson) as VerloomProjectJson
    } catch {
      continue
    }

    const bookUid = cfg.bookUid || `drive_${bf.id}`
    const prevBook = existingBookMap.get(bookUid)
    const cachedChapters = await getBookCachedChapterMap(bookUid)

    const volumes: ReaderVolumeEntry[] = []
    const pulls: PendingChapterPull[] = []
    let reusedCount = 0
    let totalChapters = 0
    let totalWords = 0

    for (const vol of cfg.volumes || []) {
      const volFolder = subFolderByName.get(vol.folderName)
      const driveFilesInVol = volFolder
        ? await driveListFiles(token, `'${volFolder.id}' in parents`)
        : []
      const fileByName = new Map(driveFilesInVol.map((f) => [f.name, f]))

      const chapters: ReaderChapterEntry[] = []
      for (const ch of vol.chapters || []) {
        const entry: ReaderChapterEntry = {
          uid: ch.uid,
          title: ch.title,
          fileName: ch.fileName,
          volumeUid: vol.uid,
          volumeTitle: vol.title,
          isExtra: Boolean(vol.isExtra),
          wordCount: ch.wordCount || 0,
          updatedAt: ch.updatedAt
        }
        chapters.push(entry)
        totalChapters += 1
        totalWords += entry.wordCount

        const df = fileByName.get(ch.fileName)
        if (df) {
          const cached = cachedChapters.get(ch.uid)
          if (cached && cached.modifiedTime && cached.modifiedTime === df.modifiedTime) {
            reusedCount += 1
          } else {
            pulls.push({
              bookUid,
              chapterUid: ch.uid,
              fallbackTitle: ch.title,
              driveFile: df
            })
          }
        }
      }

      volumes.push({
        uid: vol.uid,
        title: vol.title,
        folderName: vol.folderName,
        isExtra: Boolean(vol.isExtra),
        chapters
      })
    }

    // Check optional 3:4 cover image
    let coverFile: DriveFileItem | null = null
    if (cfg.coverRelPath) {
      const foundCover = await resolveRelativeDriveFile(token, bf.id, cfg.coverRelPath)
      if (
        foundCover &&
        (!prevBook?.coverDataUrl || prevBook.coverModifiedTime !== foundCover.modifiedTime)
      ) {
        coverFile = foundCover
      }
    }

    preparedBooks.push({
      book: {
        bookUid,
        title: cfg.title || bf.name,
        author: cfg.author || '',
        source: 'drive',
        driveFolderId: bf.id,
        coverDataUrl: prevBook?.coverDataUrl ?? null,
        coverModifiedTime: prevBook?.coverModifiedTime,
        chapterCount: totalChapters,
        totalWords,
        volumes,
        lastSyncedAt: new Date().toISOString()
      },
      coverFile,
      pulls,
      reusedCount
    })
  }

  // Step 2: Concurrently download only changed chapters & new covers (batch size 5)
  const totalDownloads = preparedBooks.reduce(
    (sum, item) => sum + item.pulls.length + (item.coverFile ? 1 : 0),
    0
  )
  let completedDownloads = 0
  let chaptersUpdated = 0
  let chaptersReused = 0

  for (const item of preparedBooks) {
    chaptersReused += item.reusedCount

    if (item.coverFile) {
      onProgress({
        phase: 'downloading',
        message: `正在同步《${item.book.title}》书封…`,
        current: completedDownloads,
        total: Math.max(1, totalDownloads)
      })
      const dataUrl = await driveDownloadDataUrl(token, item.coverFile.id)
      if (dataUrl) {
        item.book.coverDataUrl = dataUrl
        item.book.coverModifiedTime = item.coverFile.modifiedTime
      }
      completedDownloads += 1
    }

    const batch: CachedChapterContent[] = []
    const CONCURRENCY = 5
    for (let i = 0; i < item.pulls.length; i += CONCURRENCY) {
      const slice = item.pulls.slice(i, i + CONCURRENCY)
      const results = await Promise.all(
        slice.map(async (p) => {
          const mdText = await driveDownloadText(token, p.driveFile.id)
          const parsed = parseVerloomMarkdown(mdText)
          return {
            key: makeChapterKey(p.bookUid, p.chapterUid),
            bookUid: p.bookUid,
            chapterUid: p.chapterUid,
            title: parsed.title || p.fallbackTitle,
            body: parsed.body,
            wordCount: parsed.wordCount,
            modifiedTime: p.driveFile.modifiedTime
          } as CachedChapterContent
        })
      )
      batch.push(...results)
      completedDownloads += slice.length
      chaptersUpdated += slice.length
      onProgress({
        phase: 'downloading',
        message: `正在缓存《${item.book.title}》(${completedDownloads}/${Math.max(1, totalDownloads)})…`,
        current: completedDownloads,
        total: Math.max(1, totalDownloads)
      })
    }

    if (batch.length > 0) {
      await saveChaptersBatch(batch)
    }
    await saveBook(item.book)
  }

  onProgress({
    phase: 'done',
    message:
      chaptersUpdated > 0
        ? `同步完成！更新 ${chaptersUpdated} 章，复用离线缓存 ${chaptersReused} 章`
        : `已是最新！共 ${preparedBooks.length} 部作品，全部离线就绪`,
    current: Math.max(1, totalDownloads),
    total: Math.max(1, totalDownloads)
  })

  return {
    booksSynced: preparedBooks.length,
    chaptersUpdated,
    chaptersReused
  }
}
