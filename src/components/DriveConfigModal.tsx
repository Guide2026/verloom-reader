import React, { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react'
import { APP_BUILD_ID, APP_VERSION } from '../services/hotUpdate'
import type { DriveSyncConfig, RemoteVersionInfo } from '../types/reader'

interface DriveConfigModalProps {
  open: boolean
  config: DriveSyncConfig
  availableUpdate: RemoteVersionInfo | null
  checkingUpdate: boolean
  updateStatusMsg: string | null
  applyingUpdate: boolean
  onCheckUpdate: () => void
  onApplyHotUpdate: () => void
  onSave: (next: DriveSyncConfig, triggerSyncAfter: boolean) => void
  onClose: () => void
}

export const DriveConfigModal: React.FC<DriveConfigModalProps> = ({
  open,
  config,
  availableUpdate,
  checkingUpdate,
  updateStatusMsg,
  applyingUpdate,
  onCheckUpdate,
  onApplyHotUpdate,
  onSave,
  onClose
}) => {
  const [clientId, setClientId] = useState(config.clientId)
  const [syncFolderName, setSyncFolderName] = useState(config.syncFolderName || 'VerloomSync')
  const [showGuide, setShowGuide] = useState(!config.clientId)
  const [copiedOrigin, setCopiedOrigin] = useState(false)

  useEffect(() => {
    if (open) {
      setClientId(config.clientId)
      setSyncFolderName(config.syncFolderName || 'VerloomSync')
    }
  }, [open, config.clientId, config.syncFolderName])

  if (!open) return null

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(currentOrigin)
      setCopiedOrigin(true)
      window.setTimeout(() => setCopiedOrigin(false), 1800)
    } catch {
      // ignore
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="safe-pb flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-[#FAF9F6] text-[#18191C] shadow-2xl sm:rounded-[28px]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/5 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#18191C] text-amber-400">
              <Cloud className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold">同步配置与热更新中心</h2>
              <p className="text-[11px] text-slate-500">
                直连 Google Drive 只读同步 · 支持免重装一键热更新
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 active:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Hot Update Panel */}
          <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <div className="font-bold text-slate-900">
                    当前版本 v{APP_VERSION}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    构建号：{APP_BUILD_ID}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={checkingUpdate || applyingUpdate}
                onClick={onCheckUpdate}
                className="flex items-center gap-1 rounded-full border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-800 active:scale-95 disabled:opacity-50"
              >
                {checkingUpdate ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>{checkingUpdate ? '检查中' : '检查更新'}</span>
              </button>
            </div>

            {availableUpdate ? (
              <div className="mt-3 rounded-xl bg-white p-3 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-amber-800">
                    发现新版本 v{availableUpdate.version}
                  </span>
                  <button
                    type="button"
                    disabled={applyingUpdate}
                    onClick={onApplyHotUpdate}
                    className="rounded-full bg-[#18191C] px-3 py-1 text-[11px] font-bold text-amber-300 active:scale-95 disabled:opacity-60"
                  >
                    {applyingUpdate ? '更新中…' : '立即热更新'}
                  </button>
                </div>
                {availableUpdate.notes && (
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                    {availableUpdate.notes}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  {updateStatusMsg || '推送改动到 GitHub 后点检查更新即可秒级热更，免重装、不丢书。'}
                </span>
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={onApplyHotUpdate}
                  className="shrink-0 font-semibold text-amber-700 underline active:opacity-70"
                >
                  {applyingUpdate ? '刷新中…' : '强制刷新'}
                </button>
              </div>
            )}
          </div>

          {/* Drive Read-Only Notice */}
          <div className="flex items-start gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/75 p-3 text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div className="leading-relaxed">
              <strong>绝对安全只读</strong>：本阅读器仅申请 Google Drive <strong>只读权限</strong>
              （<code className="font-mono text-[10px]">drive.readonly</code>），绝不会修改或删除你网盘里的任何稿件。
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                Google OAuth Client ID（只需填一次，热更新后永久保留）
              </label>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="例如：1234567890-xxxx.apps.googleusercontent.com"
                className="w-full rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-xs text-slate-800 outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                网盘同步文件夹名称（与电脑版 Verloom 一致）
              </label>
              <input
                type="text"
                value={syncFolderName}
                onChange={(e) => setSyncFolderName(e.target.value)}
                placeholder="VerloomSync"
                className="w-full rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* Collapsible 5-minute Setup Helper */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left font-semibold text-slate-700"
            >
              <span className="flex items-center gap-1.5">
                <HelpCircle className="h-4 w-4 text-amber-500" />
                5 分钟免费获取 Client ID 步骤清单
              </span>
              {showGuide ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {showGuide && (
              <div className="space-y-2.5 border-t border-slate-100 px-4 py-3 text-[11px] leading-relaxed text-slate-600">
                <div className="rounded-xl bg-[#F4F2EE] p-2.5">
                  <div className="mb-1 text-[10px] font-semibold text-slate-500">
                    第 4 步「Authorized JavaScript origins」直接填下面这个网址：
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[11px] font-bold text-slate-900">
                      {currentOrigin}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyOrigin()}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-[#18191C] px-2.5 py-1 text-[10px] font-semibold text-amber-300"
                    >
                      {copiedOrigin ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedOrigin ? '已复制' : '复制网址'}
                    </button>
                  </div>
                </div>

                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>
                    电脑打开{' '}
                    <a
                      href="https://console.cloud.google.com/"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-amber-700 underline"
                    >
                      Google Cloud Console
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    ，新建免费项目（如 <code className="font-mono">Verloom-Reader</code>）。
                  </li>
                  <li>
                    顶部搜索 <strong>Google Drive API</strong>，点蓝色 <strong>启用 (Enable)</strong>。
                  </li>
                  <li>
                    左侧进 <strong>Google Auth Platform → 受众 (Audience)</strong>：选 <strong>External</strong>，在 <strong>Test users</strong> 添加你自己的 Gmail 邮箱（自用免审核）。
                  </li>
                  <li>
                    左侧进 <strong>客户端 (Clients) → 创建客户端 → Web 应用</strong>，在 <strong>已获授权的 JavaScript 来源</strong> 粘贴上方网址。
                  </li>
                  <li>
                    复制生成的 <code className="font-mono">.apps.googleusercontent.com</code> 粘贴到上方输入框即可。
                  </li>
                </ol>
              </div>
            )}
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex shrink-0 items-center gap-2.5 border-t border-black/5 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={() =>
              onSave(
                {
                  clientId: clientId.trim(),
                  syncFolderName: syncFolderName.trim() || 'VerloomSync'
                },
                false
              )
            }
            className="flex-1 rounded-full border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 active:bg-slate-50"
          >
            仅保存配置
          </button>
          <button
            type="button"
            disabled={!clientId.trim()}
            onClick={() =>
              onSave(
                {
                  clientId: clientId.trim(),
                  syncFolderName: syncFolderName.trim() || 'VerloomSync'
                },
                true
              )
            }
            className="flex-[1.4] rounded-full bg-[#18191C] py-2.5 text-xs font-semibold text-amber-300 shadow-sm active:opacity-90 disabled:opacity-40"
          >
            保存并立即同步云端
          </button>
        </div>
      </div>
    </div>
  )
}
