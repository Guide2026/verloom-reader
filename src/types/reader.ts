export type PaperTheme = 'tomato' | 'cream' | 'white' | 'sage' | 'midnight'
export type TurnMode = 'paged' | 'scroll'
export type FontFamilyPreset = 'sans' | 'serif' | 'kai'

export interface ReaderSettings {
  paperTheme: PaperTheme
  turnMode: TurnMode
  fontSize: number
  lineHeight: number
  paragraphGap: number
  indentFirstLine: boolean
  fontFamily: FontFamilyPreset
}

export interface DriveSyncConfig {
  clientId: string
  syncFolderName: string
  lastSyncedAt?: string
}

export interface ReaderChapterEntry {
  uid: string
  title: string
  fileName: string
  volumeUid: string
  volumeTitle: string
  isExtra?: boolean
  wordCount: number
  updatedAt?: string
}

export interface ReaderVolumeEntry {
  uid: string
  title: string
  folderName: string
  isExtra?: boolean
  chapters: ReaderChapterEntry[]
}

export interface ReaderBook {
  bookUid: string
  title: string
  author: string
  source: 'drive' | 'zip' | 'local'
  driveFolderId?: string
  coverDataUrl?: string | null
  coverModifiedTime?: string
  chapterCount: number
  totalWords: number
  volumes: ReaderVolumeEntry[]
  lastSyncedAt: string
}

export interface CachedChapterContent {
  /** `${bookUid}::${chapterUid}` */
  key: string
  bookUid: string
  chapterUid: string
  title: string
  body: string
  wordCount: number
  modifiedTime?: string
}

export interface ReadingProgress {
  bookUid: string
  chapterUid: string
  chapterTitle: string
  /** 0-based page index for paged mode */
  pageIndex: number
  /** 0..1 ratio for scroll mode */
  scrollRatio: number
  lastReadAt: string
}

export interface SyncProgressState {
  phase: 'auth' | 'scanning' | 'downloading' | 'done' | 'error'
  message: string
  current: number
  total: number
}

export interface RemoteVersionInfo {
  version: string
  buildId: string
  builtAt: string
  notes?: string
}
