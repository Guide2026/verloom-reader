import { strFromU8, unzipSync } from 'fflate'
import type {
  CachedChapterContent,
  ReaderBook,
  ReaderChapterEntry,
  ReaderVolumeEntry
} from '../types/reader'
import { parseVerloomMarkdown } from '../utils/markdown'
import { makeChapterKey, saveBook, saveChaptersBatch } from './storage'

interface ZipProjectJson {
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

function uint8ToDataUrl(bytes: Uint8Array, fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() || 'png'
  const mime =
    ext === 'jpg' || ext === 'jpeg'
      ? 'image/jpeg'
      : ext === 'webp'
        ? 'image/webp'
        : 'image/png'
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${mime};base64,${btoa(binary)}`
}

export async function importLocalFileToLibrary(file: File): Promise<ReaderBook> {
  const lower = file.name.toLowerCase()

  if (lower.endsWith('.zip')) {
    const buf = new Uint8Array(await file.arrayBuffer())
    const entries = unzipSync(buf)
    const keys = Object.keys(entries)
      .map((k) => k.replace(/\\/g, '/'))
      .filter((k) => !k.endsWith('/'))

    // Find project.json (.novel-studio/project.json or project.json)
    const projKey = keys.find(
      (k) => k === '.novel-studio/project.json' || k.endsWith('/.novel-studio/project.json')
    ) || keys.find((k) => k === 'project.json' || k.endsWith('/project.json'))

    if (!projKey) {
      throw new Error('该 .zip 压缩包内未找到 project.json，请导入 Verloom 导出的作品冷备包。')
    }

    let rootPrefix = ''
    if (projKey.endsWith('/.novel-studio/project.json')) {
      rootPrefix = projKey.slice(0, projKey.length - '.novel-studio/project.json'.length)
    } else if (projKey.endsWith('/project.json')) {
      rootPrefix = projKey.slice(0, projKey.length - 'project.json'.length)
    }

    const rawCfg = strFromU8(entries[projKey])
    const cfg = JSON.parse(rawCfg) as ZipProjectJson
    const bookUid = cfg.bookUid || `zip_${Date.now().toString(36)}`

    const volumes: ReaderVolumeEntry[] = []
    const cachedChapters: CachedChapterContent[] = []
    let chapterCount = 0
    let totalWords = 0

    for (const vol of cfg.volumes || []) {
      const chapters: ReaderChapterEntry[] = []
      for (const ch of vol.chapters || []) {
        const relMd = `${rootPrefix}${vol.folderName}/${ch.fileName}`
        const rawBytes = entries[relMd]
        let parsedBody = ''
        let parsedWords = ch.wordCount || 0
        if (rawBytes) {
          const parsed = parseVerloomMarkdown(strFromU8(rawBytes))
          parsedBody = parsed.body
          parsedWords = parsed.wordCount
        }
        chapters.push({
          uid: ch.uid,
          title: ch.title,
          fileName: ch.fileName,
          volumeUid: vol.uid,
          volumeTitle: vol.title,
          isExtra: Boolean(vol.isExtra),
          wordCount: parsedWords,
          updatedAt: ch.updatedAt
        })
        cachedChapters.push({
          key: makeChapterKey(bookUid, ch.uid),
          bookUid,
          chapterUid: ch.uid,
          title: ch.title,
          body: parsedBody,
          wordCount: parsedWords,
          modifiedTime: ch.updatedAt || new Date().toISOString()
        })
        chapterCount += 1
        totalWords += parsedWords
      }
      volumes.push({
        uid: vol.uid,
        title: vol.title,
        folderName: vol.folderName,
        isExtra: Boolean(vol.isExtra),
        chapters
      })
    }

    let coverDataUrl: string | null = null
    if (cfg.coverRelPath) {
      const cleanRel = cfg.coverRelPath.replace(/\\/g, '/').replace(/^\/+/, '')
      const coverBytes = entries[`${rootPrefix}${cleanRel}`]
      if (coverBytes) {
        coverDataUrl = uint8ToDataUrl(coverBytes, cleanRel)
      }
    }

    const book: ReaderBook = {
      bookUid,
      title: cfg.title || file.name.replace(/\.zip$/i, ''),
      author: cfg.author || '',
      source: 'zip',
      coverDataUrl,
      chapterCount,
      totalWords,
      volumes,
      lastSyncedAt: new Date().toISOString()
    }

    await saveChaptersBatch(cachedChapters)
    await saveBook(book)
    return book
  }

  // Fallback: single .txt or .md file quick import with smart chapter splitting
  const rawText = await file.text()
  const baseTitle = file.name.replace(/\.(txt|md|markdown)$/i, '')
  const bookUid = `local_${Date.now().toString(36)}`
  const volUid = 'vol_main'

  const headingRegex = /^(?:#{1,3}\s+)?(第[0-9一二三四五六七八九十百千万零两]+[章节回卷部话][^\n]{0,40})$/gm
  const matches = Array.from(rawText.matchAll(headingRegex))

  const chapters: ReaderChapterEntry[] = []
  const cachedChapters: CachedChapterContent[] = []

  if (matches.length >= 2) {
    matches.forEach((m, idx) => {
      const start = (m.index || 0) + m[0].length
      const end = idx + 1 < matches.length ? matches[idx + 1].index || rawText.length : rawText.length
      const chTitle = m[1].trim()
      const parsed = parseVerloomMarkdown(rawText.slice(start, end))
      const chUid = `ch_${idx + 1}`
      chapters.push({
        uid: chUid,
        title: chTitle,
        fileName: `${chUid}.md`,
        volumeUid: volUid,
        volumeTitle: '正文',
        wordCount: parsed.wordCount
      })
      cachedChapters.push({
        key: makeChapterKey(bookUid, chUid),
        bookUid,
        chapterUid: chUid,
        title: chTitle,
        body: parsed.body,
        wordCount: parsed.wordCount
      })
    })
  } else {
    const parsed = parseVerloomMarkdown(rawText)
    chapters.push({
      uid: 'ch_1',
      title: parsed.title || baseTitle,
      fileName: 'ch_1.md',
      volumeUid: volUid,
      volumeTitle: '正文',
      wordCount: parsed.wordCount
    })
    cachedChapters.push({
      key: makeChapterKey(bookUid, 'ch_1'),
      bookUid,
      chapterUid: 'ch_1',
      title: parsed.title || baseTitle,
      body: parsed.body,
      wordCount: parsed.wordCount
    })
  }

  const totalWords = chapters.reduce((s, c) => s + c.wordCount, 0)
  const book: ReaderBook = {
    bookUid,
    title: baseTitle,
    author: '本地导入',
    source: 'local',
    coverDataUrl: null,
    chapterCount: chapters.length,
    totalWords,
    volumes: [{ uid: volUid, title: '正文', folderName: '正文', chapters }],
    lastSyncedAt: new Date().toISOString()
  }

  await saveChaptersBatch(cachedChapters)
  await saveBook(book)
  return book
}
