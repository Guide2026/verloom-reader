import type { RemoteVersionInfo } from '../types/reader'

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.0'
export const APP_BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev'
export const APP_RELEASE_NOTES = typeof __RELEASE_NOTES__ !== 'undefined' ? __RELEASE_NOTES__ : ''

export interface HotUpdateCheckResult {
  hasUpdate: boolean
  remote: RemoteVersionInfo | null
  error?: string
}

export async function checkForHotUpdate(): Promise<HotUpdateCheckResult> {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache'
      }
    })
    if (!res.ok) {
      return { hasUpdate: false, remote: null, error: `检查更新失败（HTTP ${res.status}）` }
    }
    const remote = (await res.json()) as Partial<RemoteVersionInfo>
    if (!remote || typeof remote.buildId !== 'string' || typeof remote.version !== 'string') {
      return { hasUpdate: false, remote: null, error: '远端版本清单格式异常' }
    }

    const info: RemoteVersionInfo = {
      version: remote.version,
      buildId: remote.buildId,
      builtAt: remote.builtAt || '',
      notes: remote.notes || ''
    }

    const hasUpdate = Boolean(APP_BUILD_ID && info.buildId !== APP_BUILD_ID)
    return { hasUpdate, remote: info }
  } catch {
    return {
      hasUpdate: false,
      remote: null,
      error: '当前离线或无法连接 GitHub，待联网后再试'
    }
  }
}

/**
 * Performs an instant PWA hot update:
 * - Clears ONLY static HTML/JS/CSS caches & unregisters stale Service Worker
 * - NEVER touches IndexedDB (books, chapters, covers, reading progress) or localStorage (Client ID, settings)
 * - Reloads cleanly into the latest deployed build without reinstalling the home-screen icon!
 */
export async function applyHotUpdateNow(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys()
      await Promise.all(keys.map((k) => window.caches.delete(k)))
    }
  } catch {
    // ignore
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((r) => r.unregister()))
    }
  } catch {
    // ignore
  }

  const nextUrl = new URL(window.location.href)
  nextUrl.searchParams.set('_u', Date.now().toString(36))
  window.location.replace(nextUrl.toString())
}
