import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BookshelfScreen } from './components/BookshelfScreen'
import { DriveConfigModal } from './components/DriveConfigModal'
import { PAPER_THEMES, ReaderScreen } from './components/ReaderScreen'
import { syncVerloomFromGoogleDrive } from './services/googleDrive'
import { applyHotUpdateNow, checkForHotUpdate } from './services/hotUpdate'
import {
  deleteBookAndCache,
  listAllBooks,
  listAllProgress,
  readDriveConfig,
  readReaderSettings,
  saveDriveConfig,
  saveReaderSettings,
  saveReadingProgress
} from './services/storage'
import { importLocalFileToLibrary } from './services/zipImport'
import type {
  DriveSyncConfig,
  ReaderBook,
  ReaderSettings,
  ReadingProgress,
  RemoteVersionInfo,
  SyncProgressState
} from './types/reader'

export const App: React.FC = () => {
  const [books, setBooks] = useState<ReaderBook[]>([])
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>({})
  const [activeBookUid, setActiveBookUid] = useState<string | null>(null)
  const [settings, setSettings] = useState<ReaderSettings>(() => readReaderSettings())
  const [driveConfig, setDriveConfig] = useState<DriveSyncConfig>(() => readDriveConfig())

  const [driveModalOpen, setDriveModalOpen] = useState(false)
  const [syncState, setSyncState] = useState<SyncProgressState | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  // Hot Update State
  const [availableUpdate, setAvailableUpdate] = useState<RemoteVersionInfo | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null)
  const [applyingUpdate, setApplyingUpdate] = useState(false)
  const lastAutoCheckRef = useRef<number>(0)

  const refreshLibrary = useCallback(async () => {
    const [loadedBooks, loadedProg] = await Promise.all([listAllBooks(), listAllProgress()])
    setBooks(loadedBooks)
    setProgressMap(loadedProg)
  }, [])

  useEffect(() => {
    void refreshLibrary()
  }, [refreshLibrary])

  const performHotUpdateCheck = useCallback(async (manual: boolean) => {
    if (!manual) {
      const now = Date.now()
      if (now - lastAutoCheckRef.current < 60_000) return
      lastAutoCheckRef.current = now
    }
    if (manual) {
      setCheckingUpdate(true)
      setUpdateStatusMsg(null)
    }
    const res = await checkForHotUpdate()
    if (res.hasUpdate && res.remote) {
      setAvailableUpdate(res.remote)
      if (manual) setUpdateStatusMsg(`发现新版本 v${res.remote.version}`)
    } else if (manual) {
      setAvailableUpdate(null)
      setUpdateStatusMsg(res.error || '当前已是最新版本，无需更新')
    }
    if (manual) {
      setCheckingUpdate(false)
    }
  }, [])

  // Silent hot-update check on startup & when returning to the app
  useEffect(() => {
    void performHotUpdateCheck(false)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void performHotUpdateCheck(false)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [performHotUpdateCheck])

  const handleApplyHotUpdate = useCallback(async () => {
    setApplyingUpdate(true)
    await applyHotUpdateNow()
  }, [])

  // Keep mobile status bar theme-color seamlessly blended with bookshelf / reading paper
  useEffect(() => {
    const meta = document.getElementById('meta-theme-color')
    if (!meta) return
    if (activeBookUid) {
      const paper = PAPER_THEMES[settings.paperTheme] || PAPER_THEMES.tomato
      meta.setAttribute('content', paper.bg)
    } else {
      meta.setAttribute('content', '#F4F2EE')
    }
  }, [activeBookUid, settings.paperTheme])

  const handleChangeSettings = useCallback((next: ReaderSettings) => {
    setSettings(next)
    saveReaderSettings(next)
  }, [])

  const handleSaveProgress = useCallback((prog: ReadingProgress) => {
    setProgressMap((prev) => ({ ...prev, [prog.bookUid]: prog }))
    void saveReadingProgress(prog)
  }, [])

  const runDriveSync = useCallback(
    async (cfgOverride?: DriveSyncConfig) => {
      const cfg = cfgOverride || driveConfig
      if (!cfg.clientId.trim()) {
        setDriveModalOpen(true)
        return
      }
      setIsSyncing(true)
      try {
        await syncVerloomFromGoogleDrive(cfg.clientId, cfg.syncFolderName, (st) => {
          setSyncState(st)
        })
        const updatedCfg: DriveSyncConfig = {
          ...cfg,
          lastSyncedAt: new Date().toISOString()
        }
        saveDriveConfig(updatedCfg)
        setDriveConfig(updatedCfg)
        await refreshLibrary()
        window.setTimeout(() => {
          setSyncState((prev) => (prev?.phase === 'done' ? null : prev))
        }, 4200)
      } catch (err) {
        setSyncState({
          phase: 'error',
          message: err instanceof Error ? err.message : '同步失败，请稍后重试',
          current: 0,
          total: 0
        })
      } finally {
        setIsSyncing(false)
      }
    },
    [driveConfig, refreshLibrary]
  )

  const handleSaveDriveConfig = (next: DriveSyncConfig, triggerSyncAfter: boolean) => {
    const merged: DriveSyncConfig = { ...driveConfig, ...next }
    saveDriveConfig(merged)
    setDriveConfig(merged)
    setDriveModalOpen(false)
    if (triggerSyncAfter) {
      void runDriveSync(merged)
    }
  }

  const handleImportLocalFile = async (file: File) => {
    setSyncState({
      phase: 'scanning',
      message: `正在导入本地文件：${file.name}…`,
      current: 0,
      total: 1
    })
    try {
      const imported = await importLocalFileToLibrary(file)
      await refreshLibrary()
      setSyncState({
        phase: 'done',
        message: `已离线导入《${imported.title}》（共 ${imported.chapterCount} 章）`,
        current: 1,
        total: 1
      })
      window.setTimeout(() => {
        setSyncState((prev) => (prev?.phase === 'done' ? null : prev))
      }, 3600)
    } catch (err) {
      setSyncState({
        phase: 'error',
        message: err instanceof Error ? err.message : '导入失败',
        current: 0,
        total: 0
      })
    }
  }

  const handleDeleteBook = async (book: ReaderBook) => {
    if (!window.confirm(`确定移除《${book.title}》的手机离线缓存吗？（不会影响 Google Drive 原稿）`)) {
      return
    }
    await deleteBookAndCache(book.bookUid)
    await refreshLibrary()
  }

  const activeBook = activeBookUid ? books.find((b) => b.bookUid === activeBookUid) || null : null

  return (
    <div className="h-full w-full overflow-hidden">
      {activeBook ? (
        <ReaderScreen
          book={activeBook}
          initialProgress={progressMap[activeBook.bookUid] || null}
          settings={settings}
          onChangeSettings={handleChangeSettings}
          onSaveProgress={handleSaveProgress}
          onBack={() => setActiveBookUid(null)}
        />
      ) : (
        <BookshelfScreen
          books={books}
          progressMap={progressMap}
          driveConfig={driveConfig}
          syncState={syncState}
          isSyncing={isSyncing}
          availableUpdate={availableUpdate}
          applyingUpdate={applyingUpdate}
          onApplyHotUpdate={() => void handleApplyHotUpdate()}
          onOpenBook={(book) => setActiveBookUid(book.bookUid)}
          onTriggerDriveSync={() => void runDriveSync()}
          onOpenDriveConfig={() => setDriveModalOpen(true)}
          onImportLocalFile={(file) => void handleImportLocalFile(file)}
          onDeleteBook={(book) => void handleDeleteBook(book)}
        />
      )}

      <DriveConfigModal
        open={driveModalOpen}
        config={driveConfig}
        availableUpdate={availableUpdate}
        checkingUpdate={checkingUpdate}
        updateStatusMsg={updateStatusMsg}
        applyingUpdate={applyingUpdate}
        onCheckUpdate={() => void performHotUpdateCheck(true)}
        onApplyHotUpdate={() => void handleApplyHotUpdate()}
        onSave={handleSaveDriveConfig}
        onClose={() => setDriveModalOpen(false)}
      />
    </div>
  )
}
