import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BookCopy, Check, Database, Download, Grid2X2, HardDrive, Image, LoaderCircle, Palette, Pencil, Plus, RotateCcw, Rows3, ShieldCheck, Tags, Trash2, Undo2, Upload, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addCategory, addTag, clearAllRecipes, deleteCategory, resetAccountData, restoreDefaults, deleteTag, getMeta, getStats, listCategories, listRecipes, listTags, renameCategory, renameTag, setMeta } from '../db/repo'
import { fileSize } from '../lib/images'
import type { ImportReport } from '../types'
import { useToast } from '../components/Toast'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { TransferNotice } from '../components/RecipeWarning'
import { limits } from '../lib/recipeLimits'
import { AccountSettings } from '../components/AccountSettings'

const THEME_OPTIONS = [
  { id: 'forest', name: '原野绿', description: '自然清新', colors: ['#f5f6f0', '#245840', '#e88b5d'] },
  { id: 'ocean', name: '海盐蓝', description: '清澈安静', colors: ['#f3f7fa', '#37669a', '#e68c61'] },
  { id: 'berry', name: '莓果红', description: '温暖浓郁', colors: ['#fbf5f3', '#863e4c', '#d98d5f'] },
  { id: 'night', name: '深夜黑', description: '柔和护眼', colors: ['#25382f', '#8bc7a4', '#e0a276'] },
  { id: 'citrus', name: '金桔橙', description: '明亮开胃', colors: ['#f4f7ef', '#a74d20', '#39745a'] },
  { id: 'sakura', name: '樱花粉', description: '轻盈温柔', colors: ['#fbf5f7', '#a54468', '#4b8067'] },
  { id: 'wisteria', name: '紫藤紫', description: '安静雅致', colors: ['#f7f5fa', '#604b8f', '#b8784c'] },
  { id: 'graphite', name: '石墨灰', description: '克制专注', colors: ['#272b2d', '#c3cccf', '#d7a365'] },
] as const

function TaxonomyManager({ kind }: { kind: 'category' | 'tag' }) {
  const isCategory = kind === 'category'
  const items = useLiveQuery(() => isCategory ? listCategories() : listTags(), [isCategory]) ?? []
  const recipes = useLiveQuery(() => listRecipes(), []) ?? []
  const [input, setInput] = useState('')
  const [editing, setEditing] = useState<string>()
  const [editName, setEditName] = useState('')
  const [deleting, setDeleting] = useState<string>()
  const toast = useToast()
  const current = items.find((item) => item.id === deleting)

  async function run(action: () => Promise<void>, success: string) {
    try {
      await action()
      toast(success)
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    await run(() => isCategory ? addCategory(input) : addTag(input), `${isCategory ? '分类' : '标签'}已添加`)
    setInput('')
  }

  return (
    <div>
      <form className="flex gap-2" onSubmit={add}>
        <input className="field" value={input} onChange={(event) => setInput(event.target.value)} placeholder={`新${isCategory ? '分类' : '标签'}名称`} maxLength={30} />
        <button className="btn-primary shrink-0 px-4" type="submit" disabled={!input.trim()}><Plus className="size-4" />添加</button>
      </form>
      <ul className="mt-4 divide-y divide-line">
        {items.map((item) => <li key={item.id} className="flex min-h-16 items-center gap-2 py-2">
          {editing === item.id ? <>
            <input className="field min-h-10" value={editName} onChange={(event) => setEditName(event.target.value)} aria-label={`修改${item.name}名称`} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void run(() => isCategory ? renameCategory(item.id, editName) : renameTag(item.id, editName), '名称已更新'); setEditing(undefined) } }} />
            <button className="icon-button text-primary" onClick={() => { void run(() => isCategory ? renameCategory(item.id, editName) : renameTag(item.id, editName), '名称已更新'); setEditing(undefined) }} aria-label="保存名称"><Check className="size-5" /></button>
            <button className="icon-button" onClick={() => setEditing(undefined)} aria-label="取消编辑"><X className="size-5" /></button>
          </> : <>
            <span className="min-w-0 flex-1 font-medium">{item.name}</span>
            <span className="shrink-0 rounded-full bg-wash px-2.5 py-1 text-xs text-muted">{recipes.filter((recipe) => isCategory ? recipe.category === item.name : recipe.tags.includes(item.name)).length} 道</span>
            <button className="icon-button text-primary" onClick={() => { setEditing(item.id); setEditName(item.name) }} aria-label={`重命名${item.name}`}><Pencil className="size-4" /></button>
            <button className="icon-button text-red-700 hover:bg-red-50" onClick={() => setDeleting(item.id)} aria-label={`删除${item.name}`}><Trash2 className="size-4" /></button>
          </>}
        </li>)}
      </ul>
      {!items.length && <p className="py-8 text-center text-sm text-muted">还没有{isCategory ? '分类' : '标签'}，在上方添加一个吧。</p>}
      <ConfirmDialog open={Boolean(deleting)} title={`删除${isCategory ? '分类' : '标签'}“${current?.name ?? ''}”？`} description={isCategory ? '其中的个人菜谱不会被删除，它们会变为“未分类”。' : '个人菜谱上的这个标签会被移除，菜谱本身保留。'} onCancel={() => setDeleting(undefined)} onConfirm={() => { if (deleting) void run(() => isCategory ? deleteCategory(deleting) : deleteTag(deleting), '已删除'); setDeleting(undefined) }} />
    </div>
  )
}

export function SettingsPage() {
  const stats = useLiveQuery(() => getStats(), [])
  const lastBackupAt = useLiveQuery(() => getMeta<number>('lastBackupAt', 0), [])
  const theme = useLiveQuery(() => getMeta('theme', 'forest'), [])
  const density = useLiveQuery(() => getMeta('density', 'comfortable'), [])
  const [taxonomy, setTaxonomy] = useState<'category' | 'tag'>('category')
  const [backupBusy, setBackupBusy] = useState(false)
  const [importProgress, setImportProgress] = useState('')
  const [report, setReport] = useState<ImportReport>()
  const [clearing, setClearing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [persistent, setPersistent] = useState<boolean>()
  const fileInput = useRef<HTMLInputElement>(null)
  const toast = useToast()

  useEffect(() => {
    if (navigator.storage?.persisted) void navigator.storage.persisted().then(setPersistent)
  }, [])

  async function exportData() {
    setBackupBusy(true)
    try {
      const { createBackup } = await import('../lib/backup')
      await createBackup()
      toast(stats?.incompatibleCount || stats?.longLabels ? 'ZIP 已导出，存在超限内容，当前无法导入恢复' : '完整备份已生成')
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') toast(error.message, 'error')
    } finally {
      setBackupBusy(false)
    }
  }

  async function importData(file?: File) {
    if (!file) return
    setBackupBusy(true)
    setReport(undefined)
    setImportProgress('正在校验备份…')
    try {
      const { readBackup } = await import('../lib/backup')
      const result = await readBackup(file, (current, total) => setImportProgress(`正在处理图片 ${current} / ${total}`))
      setReport(result)
      toast('备份已导入本机，开启云同步后才会上传')
    } catch (error) {
      toast(`${error instanceof Error ? error.message : '导入失败'}，已保留原有数据`, 'error')
    } finally {
      setBackupBusy(false)
      setImportProgress('')
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function protectStorage() {
    if (!navigator.storage?.persist) return
    const granted = await navigator.storage.persist()
    setPersistent(granted)
    toast(granted ? '已请求浏览器持久保护本地数据' : '浏览器暂未授予持久存储，请定期导出 ZIP 备份', granted ? 'success' : 'error')
  }

  return (
    <div className="mx-auto max-w-3xl">
      <p className="page-kicker">你的内容，由你掌握</p>
      <h1 className="page-title">设置与数据</h1>
      <p className="page-description">管理这台设备上的菜谱、账号安全与云端同步。</p>
      <section className="mt-7 grid grid-cols-3 overflow-hidden rounded-3xl border border-line bg-surface shadow-card" aria-label="本地数据统计">
        {[{ icon: BookCopy, value: stats?.recipes ?? '—', label: '道菜谱' }, { icon: Image, value: stats?.images ?? '—', label: '张图片' }, { icon: HardDrive, value: stats ? fileSize(stats.bytes) : '—', label: '图片占用' }].map(({ icon: Icon, value, label }) => <div key={label} className="border-r border-line p-4 text-center last:border-r-0 sm:p-5"><Icon className="mx-auto size-5 text-primary" strokeWidth={1.6} /><p className="mt-2 font-display text-xl font-bold sm:text-2xl">{value}</p><p className="mt-1 text-xs text-muted">{label}</p></div>)}
      </section>

      <section className="settings-section">
        <div className="settings-heading"><span className="settings-icon"><Palette className="size-5" /></span><div><h2>外观与版式</h2><p>八套配色与两种内容密度，保存在当前账号空间</p></div></div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {THEME_OPTIONS.map((option) => <button key={option.id} className={`theme-option ${theme === option.id ? 'theme-option-active' : ''}`} onClick={() => void setMeta('theme', option.id)} aria-pressed={theme === option.id}>
            <span className="theme-preview" style={{ backgroundColor: option.colors[0] }}>
              <span className="theme-preview-header" style={{ backgroundColor: option.colors[1] }} />
              <span className="theme-preview-title" style={{ backgroundColor: option.colors[1] }} />
              <span className="theme-preview-accent" style={{ backgroundColor: option.colors[2] }} />
            </span>
            <span className="mt-3 flex items-center justify-between text-sm font-semibold"><span>{option.name}</span>{theme === option.id && <Check className="size-4 text-primary" />}</span><span className="block text-xs text-muted">{option.description}</span>
          </button>)}
        </div>
        <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div><h3 className="text-sm font-semibold">内容密度</h3><p className="mt-1 text-xs text-muted">紧凑模式会减少卡片间距与设置区留白</p></div>
          <div className="grid grid-cols-2 rounded-2xl bg-wash p-1" role="group" aria-label="内容密度">
            <button className={`density-option ${density === 'comfortable' ? 'density-option-active' : ''}`} onClick={() => void setMeta('density', 'comfortable')} aria-pressed={density === 'comfortable'}><Rows3 className="size-4" />舒适</button>
            <button className={`density-option ${density === 'compact' ? 'density-option-active' : ''}`} onClick={() => void setMeta('density', 'compact')} aria-pressed={density === 'compact'}><Grid2X2 className="size-4" />紧凑</button>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-heading"><span className="settings-icon"><Database className="size-5" /></span><div><h2>备份与恢复</h2><p>完整 ZIP，独立于云同步</p></div></div>
        <p className="mt-4 text-sm leading-6 text-muted">备份包含当前账号的个人菜谱、分类标签和压缩图片。导入内容会进入待同步队列，失败时恢复导入前的数据。</p>
        <p className="mt-2 text-xs text-muted">上次备份：{lastBackupAt ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(lastBackupAt) : '尚未备份'}</p>
        {stats && (stats.incompatibleCount > 0 || stats.longLabels) && <TransferNotice>
          <p className="font-semibold">可以导出，但当前整份 ZIP 无法导入恢复</p>
          {stats.incompatibleCount > 0 && <p>有 {stats.incompatibleCount} 道菜谱超限，可能影响云同步。请先检查“{stats.firstIncompatibleTitle}”。</p>}
          {stats.longLabels && <p>分类或标签库中有名称超过 {limits.label} 字，请在下方管理区调整。</p>}
        </TransferNotice>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn-primary px-2 sm:px-5" onClick={() => void exportData()} disabled={backupBusy}>{backupBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}导出备份</button>
          <button className="btn-secondary px-2 sm:px-4" onClick={() => fileInput.current?.click()} disabled={backupBusy}><Upload className="size-4" />导入备份</button>
          <input ref={fileInput} type="file" accept=".zip,application/zip" className="sr-only" onChange={(event) => void importData(event.target.files?.[0])} />
        </div>
        {importProgress && <p className="mt-3 text-sm text-primary" role="status">{importProgress}</p>}
        {report && <div className="mt-4 rounded-2xl bg-wash p-4 text-sm" role="status"><p className="font-semibold text-primary">导入完成</p><p className="mt-1 text-muted">新增 {report.added} 道，更新 {report.updated} 道，保留较新 {report.skipped} 道，恢复 {report.images} 张图片。</p></div>}
      </section>

      <section className="settings-section">
        <div className="settings-heading"><span className="settings-icon"><Tags className="size-5" /></span><div><h2>分类与标签</h2><p>整理你的味道档案</p></div></div>
        <div className="mt-5 flex gap-1 rounded-2xl bg-wash p-1" role="tablist" aria-label="分类或标签管理">
          <button role="tab" aria-selected={taxonomy === 'category'} className={`min-h-11 flex-1 cursor-pointer rounded-xl text-sm font-medium transition ${taxonomy === 'category' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setTaxonomy('category')}>分类管理</button>
          <button role="tab" aria-selected={taxonomy === 'tag'} className={`min-h-11 flex-1 cursor-pointer rounded-xl text-sm font-medium transition ${taxonomy === 'tag' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setTaxonomy('tag')}>标签管理</button>
        </div>
        <div className="mt-5"><TaxonomyManager key={taxonomy} kind={taxonomy} /></div>
      </section>

      <section className="settings-section">
        <div className="settings-heading"><span className="settings-icon"><ShieldCheck className="size-5" /></span><div><h2>账号与可选云同步</h2><p>Cloudflare Pages · D1 · 独立账号空间</p></div></div>
        <div className="mt-5"><AccountSettings /></div>
      </section>

      <section className="settings-section">
        <div className="settings-heading"><span className="settings-icon"><ShieldCheck className="size-5" /></span><div><h2>隐私与本地数据</h2><p>默认不上传，清理和恢复都由你确认</p></div></div>
        <p className="mt-4 text-sm leading-6 text-muted">只有登录并开启同步后，菜谱和图片才会上传。清空操作会隐藏默认菜谱，个人菜谱的删除状态也会在同步时传到其他设备。</p>
        {persistent === false && <button className="btn-secondary mt-4" onClick={() => void protectStorage()}><HardDrive className="size-4" />请求浏览器持久存储保护</button>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => { void restoreDefaults().then(() => toast('默认菜谱已恢复，联网后同步到其他设备')) }}><Undo2 className="size-4" />恢复默认菜谱</button>
          <button className="btn-secondary text-red-700" onClick={() => setResetting(true)}><RotateCcw className="size-4" />重置账号</button>
          <button className="btn-secondary text-red-700" onClick={() => setClearing(true)}><Trash2 className="size-4" />清空本机菜谱</button>
        </div>
      </section>
      <footer className="mt-8 text-center text-xs text-muted">CookMate 2.1 · 离线优先的私人菜谱本</footer>
      <ConfirmDialog open={resetting} title="重置这个账号？" description="将清空当前账号的个人菜谱与草稿，并恢复全部默认菜谱。账号和登录状态保留；联网后，其他设备上的个人菜谱也会被删除。建议先导出备份。" confirmLabel="确认重置账号" onCancel={() => setResetting(false)} onConfirm={() => { void resetAccountData().then(() => toast('账号已重置，正在同步恢复默认菜谱')); setResetting(false) }} />
      <ConfirmDialog open={clearing} title="清空全部菜谱？" description="个人菜谱和本机草稿将被删除，默认菜谱将隐藏。开启同步后，其他设备上的个人菜谱也会删除。分类、标签和设置保留。建议先导出 ZIP 备份。" confirmLabel="全部清空" onCancel={() => setClearing(false)} onConfirm={() => { void clearAllRecipes().then(() => toast('本机菜谱已清空')); setClearing(false) }} />
    </div>
  )
}
