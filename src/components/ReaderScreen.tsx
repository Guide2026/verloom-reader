import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  List,
  Minus,
  Moon,
  Plus,
  Sun,
  Type,
  X
} from 'lucide-react'
import type {
  CachedChapterContent,
  FontFamilyPreset,
  PaperTheme,
  ReaderBook,
  ReaderChapterEntry,
  ReaderSettings,
  ReadingProgress
} from '../types/reader'
import { getCachedChapter } from '../services/storage'
import { bodyToReaderParagraphs } from '../utils/markdown'

interface ReaderScreenProps {
  book: ReaderBook
  initialProgress: ReadingProgress | null
  settings: ReaderSettings
  onChangeSettings: (next: ReaderSettings) => void
  onSaveProgress: (progress: ReadingProgress) => void
  onBack: () => void
}

interface BatteryManagerLike {
  level: number
  addEventListener?: (type: string, listener: () => void) => void
  removeEventListener?: (type: string, listener: () => void) => void
}

export const PAPER_THEMES: Record<
  PaperTheme,
  {
    label: string
    bg: string
    ink: string
    muted: string
    hudBg: string
    hudBorder: string
    swatch: string
    isDark: boolean
  }
> = {
  tomato: {
    label: '番茄羊皮',
    bg: '#E8E3CF',
    ink: '#1E1B16',
    muted: '#8E8875',
    hudBg: 'rgba(236,231,212,0.97)',
    hudBorder: 'rgba(30,27,22,0.09)',
    swatch: '#E8E3CF',
    isDark: false
  },
  cream: {
    label: '暖米纸',
    bg: '#F5EFE2',
    ink: '#2B251D',
    muted: 'rgba(43,37,29,0.50)',
    hudBg: 'rgba(250,247,240,0.97)',
    hudBorder: 'rgba(43,37,29,0.08)',
    swatch: '#F5EFE2',
    isDark: false
  },
  white: {
    label: '纯净晨纸',
    bg: '#FAF9F6',
    ink: '#1C1E22',
    muted: 'rgba(28,30,34,0.46)',
    hudBg: 'rgba(255,255,255,0.97)',
    hudBorder: 'rgba(15,23,42,0.08)',
    swatch: '#FFFFFF',
    isDark: false
  },
  sage: {
    label: '松烟护眼',
    bg: '#E0ECE0',
    ink: '#1E2E22',
    muted: '#6E8372',
    hudBg: 'rgba(229,240,229,0.97)',
    hudBorder: 'rgba(30,46,34,0.09)',
    swatch: '#DCEAD9',
    isDark: false
  },
  midnight: {
    label: '曜石夜间',
    bg: '#121417',
    ink: '#C9CED8',
    muted: 'rgba(201,206,216,0.46)',
    hudBg: 'rgba(24,26,31,0.97)',
    hudBorder: 'rgba(255,255,255,0.09)',
    swatch: '#181A1F',
    isDark: true
  }
}

const FONT_CLASS: Record<FontFamilyPreset, string> = {
  sans: 'font-sans',
  serif: 'font-serif',
  kai: 'font-kai'
}

const COLUMN_GAP = 32

export const ReaderScreen: React.FC<ReaderScreenProps> = ({
  book,
  initialProgress,
  settings,
  onChangeSettings,
  onSaveProgress,
  onBack
}) => {
  const flatChapters = useMemo<ReaderChapterEntry[]>(() => {
    const list: ReaderChapterEntry[] = []
    for (const v of book.volumes) {
      for (const c of v.chapters) {
        list.push(c)
      }
    }
    return list
  }, [book])

  const initialChapterIndex = useMemo(() => {
    if (!initialProgress?.chapterUid) return 0
    const found = flatChapters.findIndex((c) => c.uid === initialProgress.chapterUid)
    return found >= 0 ? found : 0
  }, [flatChapters, initialProgress?.chapterUid])

  const [chapterIndex, setChapterIndex] = useState(initialChapterIndex)
  const [chapterData, setChapterData] = useState<CachedChapterContent | null>(null)
  const [loadingChapter, setLoadingChapter] = useState(true)

  // Drift-free paginated viewport state
  const viewportMeasureRef = useRef<HTMLDivElement | null>(null)
  const columnsRef = useRef<HTMLDivElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(240, Math.floor(window.innerWidth - 48)) : 340
  )
  const [pageStride, setPageStride] = useState<number>(() =>
    typeof window !== 'undefined'
      ? Math.max(240, Math.floor(window.innerWidth - 48)) + COLUMN_GAP
      : 372
  )
  const [pageIndex, setPageIndex] = useState(initialProgress?.pageIndex || 0)
  const [totalPages, setTotalPages] = useState(1)
  const [dragOffsetX, setDragOffsetX] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  const pendingPageTargetRef = useRef<'first' | 'last' | number>(initialProgress?.pageIndex || 0)
  const lastLightThemeRef = useRef<PaperTheme>(
    settings.paperTheme === 'midnight' ? 'tomato' : settings.paperTheme
  )

  // HUD & Drawers
  const [hudVisible, setHudVisible] = useState(false)
  const [activeSheet, setActiveSheet] = useState<'none' | 'toc' | 'style'>('none')
  const [tocReversed, setTocReversed] = useState(false)
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  )
  const [batteryPct, setBatteryPct] = useState<number | null>(null)

  // Touch gesture tracking
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null)
  const touchLockedHorizontalRef = useRef<boolean | null>(null)

  const currentChapterMeta = flatChapters[chapterIndex] || null
  const theme = PAPER_THEMES[settings.paperTheme] || PAPER_THEMES.tomato

  // Clock updater
  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }))
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // Optional native battery indicator (Tomato-style minimal footer icon on supported devices)
  useEffect(() => {
    let mounted = true
    let batteryObj: BatteryManagerLike | null = null
    const handleLevel = () => {
      if (mounted && batteryObj) {
        setBatteryPct(Math.round(Math.max(0, Math.min(1, batteryObj.level)) * 100))
      }
    }
    const navWithBattery = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>
    }
    if (typeof navWithBattery.getBattery === 'function') {
      navWithBattery
        .getBattery()
        .then((bat) => {
          if (!mounted) return
          batteryObj = bat
          handleLevel()
          bat.addEventListener?.('levelchange', handleLevel)
        })
        .catch(() => {})
    }
    return () => {
      mounted = false
      batteryObj?.removeEventListener?.('levelchange', handleLevel)
    }
  }, [])

  // Load chapter text from local IndexedDB
  useEffect(() => {
    if (!currentChapterMeta) {
      setChapterData(null)
      setLoadingChapter(false)
      return
    }
    let cancelled = false
    setLoadingChapter(true)
    void getCachedChapter(book.bookUid, currentChapterMeta.uid).then((res) => {
      if (cancelled) return
      setChapterData(
        res || {
          key: `${book.bookUid}::${currentChapterMeta.uid}`,
          bookUid: book.bookUid,
          chapterUid: currentChapterMeta.uid,
          title: currentChapterMeta.title,
          body: '',
          wordCount: 0
        }
      )
      setLoadingChapter(false)
    })
    return () => {
      cancelled = true
    }
  }, [book.bookUid, currentChapterMeta])

  const paragraphs = useMemo(
    () => bodyToReaderParagraphs(chapterData?.body || ''),
    [chapterData?.body]
  )

  // Step 1: Sync exact integer page width from outer padded measure container
  const syncViewportWidth = useCallback(() => {
    const measureEl = viewportMeasureRef.current
    if (!measureEl || settings.turnMode !== 'paged') return
    const measured = Math.max(240, Math.floor(measureEl.getBoundingClientRect().width))
    setViewportWidth((prev) => (prev === measured ? prev : measured))
  }, [settings.turnMode])

  // Step 2: Recompute totalPages & self-calibrating subpixel-exact column stride
  const recomputePagination = useCallback(() => {
    const measureEl = viewportMeasureRef.current
    const cols = columnsRef.current
    if (!measureEl || !cols || settings.turnMode !== 'paged') return

    const exactW = Math.max(240, Math.floor(measureEl.getBoundingClientRect().width))
    if (exactW !== viewportWidth) {
      setViewportWidth(exactW)
      return
    }

    const nominalStride = exactW + COLUMN_GAP
    const rawPages = Math.max(1, Math.round((cols.scrollWidth + COLUMN_GAP) / nominalStride))

    // Self-calibrate against browser DPR rounding so page 20/50/200 NEVER drifts or clips!
    let calibratedStride = nominalStride
    if (rawPages > 1) {
      const derived = (cols.scrollWidth + COLUMN_GAP) / rawPages
      if (Math.abs(derived - nominalStride) < 4) {
        calibratedStride = derived
      }
    }

    setPageStride(calibratedStride)
    setTotalPages(rawPages)

    const target = pendingPageTargetRef.current
    if (target === 'last') {
      setPageIndex(rawPages - 1)
      pendingPageTargetRef.current = 'first'
    } else if (target === 'first') {
      setPageIndex((prev) => Math.min(prev, rawPages - 1))
    } else if (typeof target === 'number') {
      setPageIndex(Math.max(0, Math.min(target, rawPages - 1)))
      pendingPageTargetRef.current = 'first'
    }
  }, [settings.turnMode, viewportWidth])

  useLayoutEffect(() => {
    if (settings.turnMode !== 'paged' || loadingChapter) return
    syncViewportWidth()
    const raf1 = window.requestAnimationFrame(() => {
      recomputePagination()
      window.requestAnimationFrame(recomputePagination)
    })
    return () => window.cancelAnimationFrame(raf1)
  }, [
    loadingChapter,
    chapterData?.key,
    viewportWidth,
    settings.turnMode,
    settings.fontSize,
    settings.lineHeight,
    settings.paragraphGap,
    settings.indentFirstLine,
    settings.fontFamily,
    syncViewportWidth,
    recomputePagination
  ])

  useEffect(() => {
    const measureEl = viewportMeasureRef.current
    if (!measureEl || typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(() => {
      syncViewportWidth()
      window.requestAnimationFrame(recomputePagination)
    })
    obs.observe(measureEl)
    return () => obs.disconnect()
  }, [syncViewportWidth, recomputePagination])

  // Restore scroll ratio in scroll mode when switching chapter
  useEffect(() => {
    if (settings.turnMode !== 'scroll' || loadingChapter) return
    const sc = scrollContainerRef.current
    if (!sc) return
    if (
      initialProgress &&
      currentChapterMeta &&
      initialProgress.chapterUid === currentChapterMeta.uid &&
      initialProgress.scrollRatio > 0
    ) {
      window.requestAnimationFrame(() => {
        sc.scrollTop = Math.round(
          initialProgress.scrollRatio * Math.max(0, sc.scrollHeight - sc.clientHeight)
        )
      })
    } else {
      sc.scrollTop = 0
    }
  }, [settings.turnMode, loadingChapter, currentChapterMeta?.uid])

  // Persist reading progress smoothly
  useEffect(() => {
    if (!currentChapterMeta || loadingChapter) return
    const timer = window.setTimeout(() => {
      const sc = scrollContainerRef.current
      const scrollRatio =
        settings.turnMode === 'scroll' && sc && sc.scrollHeight > sc.clientHeight
          ? sc.scrollTop / (sc.scrollHeight - sc.clientHeight)
          : totalPages > 1
            ? pageIndex / (totalPages - 1)
            : 0
      onSaveProgress({
        bookUid: book.bookUid,
        chapterUid: currentChapterMeta.uid,
        chapterTitle: currentChapterMeta.title,
        pageIndex,
        scrollRatio: Math.max(0, Math.min(1, scrollRatio)),
        lastReadAt: new Date().toISOString()
      })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [
    book.bookUid,
    currentChapterMeta,
    loadingChapter,
    pageIndex,
    totalPages,
    settings.turnMode,
    onSaveProgress
  ])

  const jumpToChapter = useCallback(
    (nextIdx: number, pageTarget: 'first' | 'last' = 'first') => {
      if (nextIdx < 0 || nextIdx >= flatChapters.length) return
      pendingPageTargetRef.current = pageTarget
      setPageIndex(0)
      setChapterIndex(nextIdx)
    },
    [flatChapters.length]
  )

  const goNextPage = useCallback(() => {
    if (pageIndex < totalPages - 1) {
      setPageIndex((p) => p + 1)
    } else if (chapterIndex < flatChapters.length - 1) {
      jumpToChapter(chapterIndex + 1, 'first')
    }
  }, [pageIndex, totalPages, chapterIndex, flatChapters.length, jumpToChapter])

  const goPrevPage = useCallback(() => {
    if (pageIndex > 0) {
      setPageIndex((p) => p - 1)
    } else if (chapterIndex > 0) {
      jumpToChapter(chapterIndex - 1, 'last')
    }
  }, [pageIndex, chapterIndex, jumpToChapter])

  // Keyboard navigation when testing on Mac / desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeSheet !== 'none') {
        if (e.key === 'Escape') setActiveSheet('none')
        return
      }
      if (settings.turnMode === 'paged') {
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
          e.preventDefault()
          setHudVisible(false)
          goNextPage()
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault()
          setHudVisible(false)
          goPrevPage()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeSheet, settings.turnMode, goNextPage, goPrevPage])

  // Touch handlers for Tomato-style horizontal swipe & 3-zone tap
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    const t = e.touches[0]
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() }
    touchLockedHorizontalRef.current = null
    setIsDragging(false)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (settings.turnMode !== 'paged' || !touchStartRef.current || e.touches.length !== 1) return
    if (hudVisible || activeSheet !== 'none') return
    const t = e.touches[0]
    const dx = t.clientX - touchStartRef.current.x
    const dy = t.clientY - touchStartRef.current.y

    if (touchLockedHorizontalRef.current === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      touchLockedHorizontalRef.current = Math.abs(dx) >= Math.abs(dy)
    }
    if (touchLockedHorizontalRef.current) {
      setIsDragging(true)
      const atStart = chapterIndex === 0 && pageIndex === 0 && dx > 0
      const atEnd =
        chapterIndex === flatChapters.length - 1 && pageIndex === totalPages - 1 && dx < 0
      setDragOffsetX(atStart || atEnd ? dx * 0.25 : dx)
    }
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    const wasHorizontal = touchLockedHorizontalRef.current
    touchLockedHorizontalRef.current = null

    if (settings.turnMode === 'paged' && wasHorizontal) {
      const threshold = Math.min(72, viewportWidth * 0.16)
      const dx = dragOffsetX
      setIsDragging(false)
      setDragOffsetX(0)
      if (dx < -threshold) {
        goNextPage()
      } else if (dx > threshold) {
        goPrevPage()
      }
      return
    }

    setIsDragging(false)
    setDragOffsetX(0)

    if (!start || !e.changedTouches[0]) return
    const endT = e.changedTouches[0]
    const moveDist = Math.hypot(endT.clientX - start.x, endT.clientY - start.y)
    if (moveDist > 12) return

    handleZoneTap(endT.clientX)
  }

  const handleZoneTap = (clientX: number) => {
    if (activeSheet !== 'none') {
      setActiveSheet('none')
      return
    }
    if (hudVisible) {
      setHudVisible(false)
      return
    }

    const w = window.innerWidth
    if (settings.turnMode === 'scroll') {
      setHudVisible(true)
      return
    }

    if (clientX < w * 0.3) {
      goPrevPage()
    } else if (clientX > w * 0.7) {
      goNextPage()
    } else {
      setHudVisible(true)
    }
  }

  const handleDesktopClick = (e: React.MouseEvent) => {
    if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return
    handleZoneTap(e.clientX)
  }

  const toggleDayNight = () => {
    if (settings.paperTheme === 'midnight') {
      onChangeSettings({ ...settings, paperTheme: lastLightThemeRef.current || 'tomato' })
    } else {
      lastLightThemeRef.current = settings.paperTheme
      onChangeSettings({ ...settings, paperTheme: 'midnight' })
    }
  }

  const translateX = -(pageIndex * pageStride) + dragOffsetX
  const bookPct =
    flatChapters.length > 0
      ? Math.round(
          ((chapterIndex + (pageIndex + 1) / Math.max(1, totalPages)) / flatChapters.length) * 100
        )
      : 0

  return (
    <div
      style={{ backgroundColor: theme.bg, color: theme.ink }}
      className="relative flex h-full w-full flex-col overflow-hidden select-none transition-colors duration-200"
    >
      {/* Top Tomato-Style Minimalist Header Line (px-6 = 6% airy margin) */}
      <div
        style={{ color: theme.muted }}
        className="safe-pt flex shrink-0 items-center justify-between px-6 pb-2 text-[12px]"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onBack()
          }}
          className="flex max-w-[78%] items-center gap-0.5 text-left active:opacity-60"
        >
          <ChevronLeft className="h-3.5 w-3.5 shrink-0 opacity-80" />
          <span className="truncate">{currentChapterMeta?.title || book.title}</span>
        </button>
        <span className="shrink-0 font-mono text-[11px] tabular-nums">
          {chapterIndex + 1}/{flatChapters.length}
        </span>
      </div>

      {/* Reading Canvas */}
      {settings.turnMode === 'paged' ? (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onClick={handleDesktopClick}
          className="relative flex min-h-0 flex-1 px-6 py-1"
        >
          {/* Inner measure box locks exact integer CSS pixel width -> 0.00px column drift */}
          <div ref={viewportMeasureRef} className="h-full w-full min-w-0">
            <div
              style={{ width: `${viewportWidth}px` }}
              className="mx-auto h-full overflow-hidden"
            >
              {loadingChapter ? (
                <div className="flex h-full items-center justify-center text-xs opacity-50">
                  正在打开章节…
                </div>
              ) : (
                <div
                  ref={columnsRef}
                  style={{
                    width: `${viewportWidth}px`,
                    minWidth: `${viewportWidth}px`,
                    maxWidth: `${viewportWidth}px`,
                    columnWidth: `${viewportWidth}px`,
                    columnGap: `${COLUMN_GAP}px`,
                    fontSize: `${settings.fontSize}px`,
                    lineHeight: settings.lineHeight,
                    transform: `translate3d(${translateX}px, 0, 0)`,
                    transition: isDragging
                      ? 'none'
                      : 'transform 250ms cubic-bezier(0.22, 1, 0.36, 1)'
                  }}
                  className={`vlr-paged-columns ${FONT_CLASS[settings.fontFamily]}`}
                >
                  {/* Chapter Title Header on Page 1 */}
                  <h1
                    style={{
                      fontSize: `${Math.round(settings.fontSize * 1.22)}px`,
                      marginBottom: `${Math.round(settings.paragraphGap * 1.35)}px`
                    }}
                    className="font-bold leading-snug tracking-tight"
                  >
                    {currentChapterMeta?.title || '未命名章节'}
                  </h1>

                  {paragraphs.length === 0 ? (
                    <p className="text-sm opacity-50">本章暂无正文内容。</p>
                  ) : (
                    paragraphs.map((p, idx) =>
                      p.kind === 'divider' ? (
                        <div
                          key={idx}
                          style={{
                            marginBottom: `${settings.paragraphGap}px`,
                            color: theme.muted
                          }}
                          className="w-full py-2 text-center text-xs tracking-[0.5em]"
                        >
                          · · ·
                        </div>
                      ) : (
                        <p
                          key={idx}
                          style={{
                            marginBottom: `${settings.paragraphGap}px`,
                            textIndent: settings.indentFirstLine ? '2em' : '0'
                          }}
                        >
                          {p.text}
                        </p>
                      )
                    )
                  )}

                  {/* Full-width end-of-chapter stamp keeps final column box exact width */}
                  <div
                    style={{ color: theme.muted }}
                    className="w-full pt-4 text-center text-xs"
                  >
                    {chapterIndex < flatChapters.length - 1
                      ? '— 本章完 · 继续左滑或点右侧进入下一章 —'
                      : '— 已读到最新章节 —'}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Smooth Vertical Scroll Mode */
        <div
          ref={scrollContainerRef}
          onClick={handleDesktopClick}
          className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-3"
        >
          <div
            style={{
              fontSize: `${settings.fontSize}px`,
              lineHeight: settings.lineHeight
            }}
            className={`mx-auto max-w-2xl pb-14 ${FONT_CLASS[settings.fontFamily]}`}
          >
            <h1
              style={{
                fontSize: `${Math.round(settings.fontSize * 1.24)}px`,
                marginBottom: `${Math.round(settings.paragraphGap * 1.35)}px`
              }}
              className="font-bold leading-snug"
            >
              {currentChapterMeta?.title || '未命名章节'}
            </h1>

            {paragraphs.map((p, idx) =>
              p.kind === 'divider' ? (
                <div
                  key={idx}
                  style={{ marginBottom: `${settings.paragraphGap}px`, color: theme.muted }}
                  className="py-3 text-center text-xs tracking-[0.5em]"
                >
                  · · ·
                </div>
              ) : (
                <p
                  key={idx}
                  style={{
                    marginBottom: `${settings.paragraphGap}px`,
                    textIndent: settings.indentFirstLine ? '2em' : '0'
                  }}
                  className="text-justify"
                >
                  {p.text}
                </p>
              )
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-10 flex items-center gap-3 pt-4"
            >
              <button
                type="button"
                disabled={chapterIndex <= 0}
                onClick={() => jumpToChapter(chapterIndex - 1, 'first')}
                style={{ borderColor: theme.hudBorder }}
                className="flex-1 rounded-full border py-3 text-xs font-semibold disabled:opacity-35"
              >
                上一章
              </button>
              <button
                type="button"
                disabled={chapterIndex >= flatChapters.length - 1}
                onClick={() => jumpToChapter(chapterIndex + 1, 'first')}
                className="flex-1 rounded-full bg-[#18191C] py-3 text-xs font-semibold text-amber-300 disabled:opacity-35"
              >
                下一章
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Tomato-Style Minimalist Status Footer */}
      <div
        style={{ color: theme.muted }}
        className="safe-pb flex shrink-0 items-center justify-between px-6 pt-2 text-[11px] tabular-nums"
      >
        <span className="font-mono">
          {settings.turnMode === 'paged' ? `${pageIndex + 1}/${totalPages}` : '滚动模式'}
        </span>
        <div className="flex items-center gap-2.5 font-mono">
          <span>全书 {bookPct}%</span>
          <span>{clockText}</span>
          {batteryPct !== null && (
            <span
              title={`电量 ${batteryPct}%`}
              className="inline-flex items-center"
              aria-label={`电量 ${batteryPct}%`}
            >
              <span className="relative inline-flex h-[10px] w-[19px] items-center rounded-[2.5px] border border-current p-[1px]">
                <span
                  style={{ width: `${Math.max(12, batteryPct)}%` }}
                  className="h-full rounded-[1px] bg-current opacity-85"
                />
              </span>
              <span className="ml-[1px] inline-block h-[4px] w-[1.5px] rounded-r-[1px] bg-current opacity-80" />
            </span>
          )}
        </div>
      </div>

      {/* ==================== FLOATING TOP HUD ==================== */}
      <div
        style={{
          backgroundColor: theme.hudBg,
          borderColor: theme.hudBorder,
          color: theme.ink
        }}
        className={`safe-pt fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b px-4 pb-3 backdrop-blur-md transition-transform duration-200 ${
          hudVisible ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold active:opacity-70"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>书架</span>
        </button>

        <div className="max-w-[55%] truncate text-center text-xs font-bold">
          《{book.title}》
        </div>

        <button
          type="button"
          onClick={toggleDayNight}
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium active:opacity-70"
        >
          {theme.isDark ? (
            <>
              <Sun className="h-4 w-4 text-amber-400" />
              <span>日间</span>
            </>
          ) : (
            <>
              <Moon className="h-4 w-4" />
              <span>夜间</span>
            </>
          )}
        </button>
      </div>

      {/* ==================== FLOATING BOTTOM HUD ==================== */}
      <div
        style={{
          backgroundColor: theme.hudBg,
          borderColor: theme.hudBorder,
          color: theme.ink
        }}
        className={`safe-pb fixed inset-x-0 bottom-0 z-30 border-t px-5 pt-3.5 backdrop-blur-md transition-transform duration-200 ${
          hudVisible && activeSheet === 'none' ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        {/* Chapter Quick Stepper + Slider */}
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            disabled={chapterIndex <= 0}
            onClick={() => jumpToChapter(chapterIndex - 1, 'first')}
            className="shrink-0 text-xs font-semibold disabled:opacity-35"
          >
            上一章
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(0, flatChapters.length - 1)}
            value={chapterIndex}
            onChange={(e) => jumpToChapter(Number(e.target.value), 'first')}
            className="h-1.5 flex-1 cursor-pointer accent-amber-500"
          />

          <button
            type="button"
            disabled={chapterIndex >= flatChapters.length - 1}
            onClick={() => jumpToChapter(chapterIndex + 1, 'first')}
            className="shrink-0 text-xs font-semibold disabled:opacity-35"
          >
            下一章
          </button>
        </div>

        {/* 3 Main Action Tabs */}
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setActiveSheet('toc')}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 active:bg-black/5"
          >
            <List className="h-5 w-5" />
            <span>目录</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet('style')}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 active:bg-black/5"
          >
            <Type className="h-5 w-5" />
            <span>排版纸色</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeSettings({
                ...settings,
                turnMode: settings.turnMode === 'paged' ? 'scroll' : 'paged'
              })
            }}
            className="flex flex-col items-center gap-1 rounded-xl py-1.5 active:bg-black/5"
          >
            <BookOpen className="h-5 w-5" />
            <span>{settings.turnMode === 'paged' ? '左右翻页' : '上下滚动'}</span>
          </button>
        </div>
      </div>

      {/* ==================== SHEET 1: TABLE OF CONTENTS DRAWER ==================== */}
      {activeSheet === 'toc' && (
        <div
          onClick={() => setActiveSheet('none')}
          className="fixed inset-0 z-40 flex bg-black/40 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: theme.hudBg, color: theme.ink }}
            className="safe-pt safe-pb flex h-full w-[82%] max-w-sm flex-col shadow-2xl"
          >
            <div
              style={{ borderColor: theme.hudBorder }}
              className="flex shrink-0 items-center justify-between border-b px-4 pb-3"
            >
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold">《{book.title}》</h3>
                <p style={{ color: theme.muted }} className="text-[10px]">
                  共 {flatChapters.length} 章
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTocReversed((v) => !v)}
                  className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium active:bg-black/10"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" />
                  {tocReversed ? '倒序' : '正序'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSheet('none')}
                  className="rounded-full p-1.5 opacity-60"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2">
              {(() => {
                const ordered = tocReversed
                  ? [...flatChapters].map((c, idx) => ({ c, idx })).reverse()
                  : flatChapters.map((c, idx) => ({ c, idx }))
                let lastVolUid = ''

                return ordered.map(({ c, idx }) => {
                  const showVolHeader = c.volumeUid !== lastVolUid
                  lastVolUid = c.volumeUid
                  const active = idx === chapterIndex

                  return (
                    <React.Fragment key={c.uid}>
                      {showVolHeader && (
                        <div
                          style={{ color: theme.muted }}
                          className="sticky top-0 z-10 px-2 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm"
                        >
                          {c.volumeTitle}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          jumpToChapter(idx, 'first')
                          setActiveSheet('none')
                          setHudVisible(false)
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 text-left text-xs transition ${
                          active
                            ? 'bg-amber-500/15 font-bold text-amber-600'
                            : 'active:bg-black/5'
                        }`}
                      >
                        <span className="truncate">{c.title}</span>
                        {active && <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    </React.Fragment>
                  )
                })
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SHEET 2: TOMATO TYPOGRAPHY & PAPER SHEET ==================== */}
      {activeSheet === 'style' && (
        <div
          onClick={() => setActiveSheet('none')}
          className="fixed inset-0 z-40 flex items-end bg-black/30"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: theme.hudBg,
              color: theme.ink,
              borderColor: theme.hudBorder
            }}
            className="safe-pb w-full space-y-4 rounded-t-[28px] border-t px-5 pt-5 shadow-2xl"
          >
            {/* 5 Tomato Paper Themes */}
            <div>
              <div style={{ color: theme.muted }} className="mb-2 text-[11px] font-semibold">
                护眼纸色
              </div>
              <div className="grid grid-cols-5 gap-2">
                {(Object.keys(PAPER_THEMES) as PaperTheme[]).map((key) => {
                  const p = PAPER_THEMES[key]
                  const active = settings.paperTheme === key
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, paperTheme: key })}
                      style={{ backgroundColor: p.swatch, color: p.ink }}
                      className={`rounded-2xl border py-2.5 text-[10px] font-semibold transition ${
                        active
                          ? 'border-amber-500 ring-2 ring-amber-400/50'
                          : 'border-black/10'
                      }`}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Font Size, Line Height & Paragraph Gap */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div style={{ color: theme.muted }} className="mb-1.5 text-[11px] font-semibold">
                  字号
                </div>
                <div
                  style={{ borderColor: theme.hudBorder }}
                  className="flex items-center justify-between rounded-2xl border px-1.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        fontSize: Math.max(15, settings.fontSize - 1)
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] font-bold">{settings.fontSize}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        fontSize: Math.min(26, settings.fontSize + 1)
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <div style={{ color: theme.muted }} className="mb-1.5 text-[11px] font-semibold">
                  行距
                </div>
                <div
                  style={{ borderColor: theme.hudBorder }}
                  className="flex items-center justify-between rounded-2xl border px-1.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        lineHeight: Number(Math.max(1.5, settings.lineHeight - 0.1).toFixed(1))
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] font-bold">
                    {settings.lineHeight.toFixed(1)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        lineHeight: Number(Math.min(2.4, settings.lineHeight + 0.1).toFixed(1))
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <div style={{ color: theme.muted }} className="mb-1.5 text-[11px] font-semibold">
                  段距
                </div>
                <div
                  style={{ borderColor: theme.hudBorder }}
                  className="flex items-center justify-between rounded-2xl border px-1.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        paragraphGap: Math.max(8, settings.paragraphGap - 2)
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] font-bold">{settings.paragraphGap}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        paragraphGap: Math.min(30, settings.paragraphGap + 2)
                      })
                    }
                    className="rounded-xl p-1 active:bg-black/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Font Style + Indent */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'sans', label: '清爽黑体' },
                    { id: 'serif', label: '纸书宋体' },
                    { id: 'kai', label: '雅致楷体' }
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChangeSettings({ ...settings, fontFamily: f.id })}
                    className={`rounded-full px-3 py-1.5 font-semibold transition ${
                      settings.fontFamily === f.id
                        ? 'bg-[#18191C] text-amber-300'
                        : 'bg-black/5 opacity-75'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  onChangeSettings({ ...settings, indentFirstLine: !settings.indentFirstLine })
                }
                className={`rounded-full px-3 py-1.5 font-semibold ${
                  settings.indentFirstLine
                    ? 'bg-amber-500/20 text-amber-700'
                    : 'bg-black/5 opacity-70'
                }`}
              >
                首行缩进：{settings.indentFirstLine ? '开' : '关'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
