import React, { useRef, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudDownload,
  FolderUp,
  Loader2,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  WifiOff
} from 'lucide-react'
import { APP_VERSION } from '../services/hotUpdate'
import type {
  DriveSyncConfig,
  ReaderBook,
  ReadingProgress,
  RemoteVersionInfo,
  SyncProgressState
} from '../types/reader'
import { formatWordCount } from '../utils/markdown'

interface BookshelfScreenProps {
  books: ReaderBook[]
  progressMap: Record<string, ReadingProgress>
  driveConfig: DriveSyncConfig
  syncState: SyncProgressState | null
  isSyncing: boolean
  availableUpdate: RemoteVersionInfo | null
  applyingUpdate: boolean
  onApplyHotUpdate: () => void
  onOpenBook: (book: ReaderBook) => void
  onTriggerDriveSync: () => void
  onOpenDriveConfig: () => void
  onImportLocalFile: (file: File) => void
  onDeleteBook: (book: ReaderBook) => void
}

const COVER_GRADIENTS = [
  'linear-gradient(155deg, #1E2026 0%, #0E1014 100%)',
  'linear-gradient(155deg, #8F4A1E 0%, #3E1F0C 100%)',
  'linear-gradient(155deg, #1E5D46 0%, #0F3024 100%)',
  'linear-gradient(155deg, #2C4373 0%, #15213B 100%)',
  'linear-gradient(155deg, #6B2741 0%, #34111E 100%)'
]

function pickGradient(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return COVER_GRADIENTS[hash % COVER_GRADIENTS.length]
}

export const BookshelfScreen: React.FC<BookshelfScreenProps> = ({
  books,
  progressMap,
  driveConfig,
  syncState,
  isSyncing,
  availableUpdate,
  applyingUpdate,
  onApplyHotUpdate,
  onOpenBook,
  onTriggerDriveSync,
  onOpenDriveConfig,
  onImportLocalFile,
  onDeleteBook
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [manageMode, setManageMode] = useState(false)

  const sortedBooks = [...books].sort((a, b) => {
    const tA = new Date(progressMap[a.bookUid]?.lastReadAt || a.lastSyncedAt).getTime()
    const tB = new Date(progressMap[b.bookUid]?.lastReadAt || b.lastSyncedAt).getTime()
    return tB - tA
  })

  const heroBook = sortedBooks[0] || null
  const heroProgress = heroBook ? progressMap[heroBook.bookUid] : null

  const getBookChapterIndex = (book: ReaderBook, chapterUid?: string): number => {
    if (!chapterUid) return 0
    let idx = 0
    for (const v of book.volumes) {
      for (const c of v.chapters) {
        if (c.uid === chapterUid) return idx
        idx += 1
      }
    }
    return 0
  }

  return (
    <div className="flex h-full flex-col bg-[#F4F2EE] text-[#18191C]">
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,.txt,.md,.markdown"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImportLocalFile(f)
          e.target.value = ''
        }}
      />

      {/* Top Native-Like App Bar */}
      <header className="safe-pt flex shrink-0 items-center justify-between px-5 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#18191C] shadow-sm">
            <svg viewBox="0 0 32 32" className="h-5 w-5">
              <path
                d="M9 10L16 23L23 10"
                fill="none"
                stroke="#F4F2EE"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="16" cy="8.5" r="2.3" fill="#E89B2D" />
            </svg>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <h1 className="text-base font-bold tracking-tight text-slate-900">叙事经纬</h1>
              <span className="rounded-full bg-[#18191C] px-2 py-0.5 text-[9px] font-semibold text-amber-300">
                v{APP_VERSION}
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              {books.length > 0
                ? `${books.length} 部离线就绪 · 番茄沉浸翻页`
                : '直连 Google Drive 只读缓存'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isSyncing}
            onClick={onTriggerDriveSync}
            className="flex items-center gap-1.5 rounded-full bg-[#18191C] px-3.5 py-2 text-xs font-semibold text-amber-300 shadow-sm active:scale-95 disabled:opacity-60"
          >
            {isSyncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{isSyncing ? '同步中' : '同步云盘'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDriveConfig}
            title="同步配置与热更新中心"
            className="relative flex h-9 w-9 items-center justify-center rounded-full border border-black/5 bg-white text-slate-600 shadow-xs active:bg-slate-100"
          >
            <Settings2 className="h-4 w-4" />
            {availableUpdate && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
            )}
          </button>
        </div>
      </header>

      {/* One-Tap Hot Update Banner */}
      {availableUpdate && (
        <div className="mx-5 mb-3 shrink-0">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300/90 bg-amber-50 px-3.5 py-2.5 shadow-xs">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>发现新版本 v{availableUpdate.version}</span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-amber-800/80">
                {availableUpdate.notes || '保留本地书架与登录状态，免重装一键热更新'}
              </p>
            </div>
            <button
              type="button"
              disabled={applyingUpdate}
              onClick={onApplyHotUpdate}
              className="shrink-0 rounded-full bg-[#18191C] px-3 py-1.5 text-[11px] font-bold text-amber-300 active:scale-95 disabled:opacity-60"
            >
              {applyingUpdate ? '更新中…' : '立即热更'}
            </button>
          </div>
        </div>
      )}

      {/* Live Sync Progress Banner */}
      {syncState && (
        <div className="mx-5 mb-3 shrink-0">
          <div
            className={`rounded-2xl px-3.5 py-2.5 text-xs shadow-xs ${
              syncState.phase === 'error'
                ? 'border border-rose-200 bg-rose-50 text-rose-700'
                : syncState.phase === 'done'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'bg-[#18191C] text-white'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">{syncState.message}</span>
              {syncState.phase === 'done' && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              )}
            </div>
            {(syncState.phase === 'downloading' || syncState.phase === 'scanning') &&
              syncState.total > 0 && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15">
                  <div
                    style={{
                      width: `${Math.min(100, Math.round((syncState.current / syncState.total) * 100))}%`
                    }}
                    className="h-full rounded-full bg-amber-400 transition-all duration-200"
                  />
                </div>
              )}
          </div>
        </div>
      )}

      {/* Main Scrollable Shelf Content */}
      <main className="no-scrollbar flex-1 overflow-y-auto px-5 pb-24">
        {books.length === 0 ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-[28px] border border-black/5 bg-white p-6 text-center shadow-sm">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-3xl bg-amber-50 text-amber-600">
                <BookOpen className="h-7 w-7" />
              </div>
              <h2 className="text-base font-bold text-slate-900">把电脑里的稿子装进口袋</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                连上 Google Drive 后，一键把{' '}
                <code className="rounded bg-[#F4F2EE] px-1.5 py-0.5 font-mono text-[11px]">
                  VerloomSync
                </code>{' '}
                里的全部作品拉到手机本地缓存，断网也能顺滑左右翻页读。
              </p>

              <div className="mt-6 space-y-2.5">
                <button
                  type="button"
                  onClick={driveConfig.clientId ? onTriggerDriveSync : onOpenDriveConfig}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#18191C] py-3 text-xs font-bold text-amber-300 shadow-sm active:scale-[0.98]"
                >
                  <CloudDownload className="h-4 w-4" />
                  {driveConfig.clientId
                    ? '立即同步 Google Drive 书库'
                    : '连接 Google Drive（5 分钟只读配置）'}
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-[#FAF9F6] py-3 text-xs font-semibold text-slate-700 active:bg-slate-100"
                >
                  <FolderUp className="h-4 w-4 text-amber-600" />
                  先试手感：导入本地 Verloom .zip 冷备包 / .txt
                </button>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
              <WifiOff className="h-3.5 w-3.5" />
              <span>所有章节均存在手机浏览器离线库，地铁飞机上也能秒开</span>
            </div>
          </div>
        ) : (
          <div className="space-y-5 pt-1">
            {/* Hero Resume Reading Card */}
            {heroBook && (
              <div
                onClick={() => onOpenBook(heroBook)}
                className="relative flex cursor-pointer items-center gap-4 overflow-hidden rounded-[24px] bg-[#18191C] p-4 text-white shadow-md active:scale-[0.99]"
              >
                <div className="h-[104px] w-[78px] shrink-0 overflow-hidden rounded-xl border border-white/10 shadow-md">
                  {heroBook.coverDataUrl ? (
                    <img
                      src={heroBook.coverDataUrl}
                      alt={heroBook.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      style={{ background: pickGradient(heroBook.bookUid) }}
                      className="flex h-full w-full flex-col justify-between p-2"
                    >
                      <span className="text-[7px] font-bold tracking-widest text-amber-300/80">
                        VERLOOM
                      </span>
                      <span className="line-clamp-3 text-[11px] font-bold leading-snug">
                        {heroBook.title}
                      </span>
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-medium text-amber-300/90">
                    {heroProgress ? '继续上次阅读' : '准备开读'}
                  </div>
                  <h2 className="mt-0.5 truncate text-base font-bold tracking-tight">
                    《{heroBook.title}》
                  </h2>
                  <p className="mt-1 truncate text-xs text-slate-300">
                    {heroProgress?.chapterTitle ||
                      heroBook.volumes.find((v) => v.chapters.length > 0)?.chapters[0]?.title ||
                      '暂无章节'}
                  </p>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">
                      {heroProgress
                        ? `第 ${getBookChapterIndex(heroBook, heroProgress.chapterUid) + 1} / ${heroBook.chapterCount} 章`
                        : `共 ${heroBook.chapterCount} 章 · ${formatWordCount(heroBook.totalWords)}`}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold text-slate-950">
                      <Play className="h-3 w-3 fill-current" />
                      开读
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Section Header */}
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                我的离线书架（{sortedBooks.length}）
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="font-semibold text-amber-700 active:opacity-70"
                >
                  + 导入 .zip / .txt
                </button>
                <button
                  type="button"
                  onClick={() => setManageMode((v) => !v)}
                  className={`font-medium ${manageMode ? 'text-rose-600' : 'text-slate-400'}`}
                >
                  {manageMode ? '完成' : '管理'}
                </button>
              </div>
            </div>

            {/* 3-Column 3:4 Book Cover Wall */}
            <div className="grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-4 md:grid-cols-5">
              {sortedBooks.map((book) => {
                const prog = progressMap[book.bookUid]
                const chIdx = getBookChapterIndex(book, prog?.chapterUid)
                const pct =
                  book.chapterCount > 0 && prog
                    ? Math.round(((chIdx + 1) / book.chapterCount) * 100)
                    : 0

                return (
                  <div
                    key={book.bookUid}
                    onClick={() => !manageMode && onOpenBook(book)}
                    className="group relative flex cursor-pointer flex-col"
                  >
                    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm transition active:scale-95">
                      {book.coverDataUrl ? (
                        <img
                          src={book.coverDataUrl}
                          alt={book.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          style={{ background: pickGradient(book.bookUid) }}
                          className="relative flex h-full w-full flex-col justify-between p-2.5 text-white"
                        >
                          <div className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-white/10" />
                          <span className="text-[7px] font-semibold tracking-widest text-amber-300/80">
                            VERLOOM
                          </span>
                          <div className="line-clamp-3 text-xs font-bold leading-snug">
                            {book.title}
                          </div>
                          <span className="truncate text-[9px] text-white/60">
                            {book.author || '本地作品'}
                          </span>
                        </div>
                      )}

                      <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[8px] font-semibold text-white backdrop-blur-xs">
                        {book.source === 'drive' ? '云盘' : '本地'}
                      </span>

                      {manageMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteBook(book)
                          }}
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-rose-500 text-white shadow-md active:scale-90"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <h3 className="mt-2 line-clamp-2 text-xs font-bold leading-snug text-slate-800">
                      {book.title}
                    </h3>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400">
                      <span>{book.chapterCount} 章</span>
                      {pct > 0 && <span className="font-mono text-amber-700">{pct}%</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Floating Hint Pill */}
      {books.length > 0 && (
        <div className="safe-pb pointer-events-none fixed inset-x-0 bottom-0 flex justify-center px-5 pb-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-black/5 bg-white/90 px-4 py-1.5 text-[10px] text-slate-500 shadow-lg backdrop-blur-md">
            <Cloud className="h-3 w-3 text-amber-500" />
            <span>
              {driveConfig.lastSyncedAt
                ? `上次同步：${new Date(driveConfig.lastSyncedAt).toLocaleString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })}`
                : '离线缓存安全存于本机 · 随时畅读'}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
