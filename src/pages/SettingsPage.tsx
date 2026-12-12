import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BookCopy, Check, ChevronRight, CirclePlus, Cloud, CloudOff, Database, Download, HardDrive, Image, LoaderCircle, LogOut, Palette, Pencil, Plus, RefreshCw, RotateCcw, ShieldCheck, Tags, Trash2, Undo2, Upload, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addCategory, addTag, clearAllRecipes, deleteCategory, resetAccountData, restoreDefaults, deleteTag, getMeta, getStats, getSyncSettings, listCategories, listRecipes, listTags, renameCategory, renameTag, setMeta } from '../db/repo'
import { createBackup, readBackup } from '../lib/backup'
import { fileSize } from '../lib/images'
import { formatDate } from '../lib/utils'
import type { ImportReport, SyncSettings } from '../types'
import { configureSmtp, loginAccount, registerAccount, syncNow, testSmtp, verifyAccount } from '../sync/client'
import { DEFAULT_SYNC_API_URL } from '../config'
import { useToast } from '../components/Toast'
import { ConfirmDialog } from '../components/ConfirmDialog'

const THEME_OPTIONS = [
  { id: 'forest', name: '原野绿', description: '自然清新', colors: ['#f5f6f0', '#245840', '#e88b5d'] },
  { id: 'ocean', name: '海盐蓝', description: '清澈安静', colors: ['#f3f7fa', '#37669a', '#e68c61'] },
  { id: 'berry', name: '莓果红', description: '温暖浓郁', colors: ['#fbf5f3', '#863e4c', '#d98d5f'] },
  { id: 'night', name: '深夜黑', description: '柔和护眼', colors: ['#25382f', '#8bc7a4', '#e0a276'] },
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

  function count(name: string) {
    return recipes.filter((recipe) => isCategory ? recipe.category === name : recipe.tags.includes(name)).length
  }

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
            <span className="flex-1 font-medium">{item.name}</span>
            <span className="rounded-full bg-wash px-2.5 py-1 text-xs text-muted">{count(item.name)} 道</span>
            <button className="icon-button" onClick={() => { setEditing(item.id); setEditName(item.name) }} aria-label={`重命名${item.name}`}><Pencil className="size-4" /></button>
            <button className="icon-button text-red-700 hover:bg-red-50" onClick={() => setDeleting(item.id)} aria-label={`删除${item.name}`}><Trash2 className="size-4" /></button>
          </>}
        </li>)}
      </ul>
      {!items.length && <p className="py-8 text-center text-sm text-muted">还没有{isCategory ? '分类' : '标签'}，在上方添加一个吧。</p>}
      <ConfirmDialog open={Boolean(deleting)} title={`删除${isCategory ? '分类' : '标签'}“${current?.name ?? ''}”？`} description={isCategory ? '其中的菜谱不会被删除，它们会变为“未分类”。' : '所有菜谱上的这个标签都会被移除，菜谱本身保留。'} onCancel={() => setDeleting(undefined)} onConfirm={() => { if (deleting) void run(() => isCategory ? deleteCategory(deleting) : deleteTag(deleting), '已删除'); setDeleting(undefined) }} />
    </div>
  )
}

function CloudSettings() {
  const saved = useLiveQuery(() => getSyncSettings(), [])
  const [form, setForm] = useState<SyncSettings>({ enabled: false, apiUrl: DEFAULT_SYNC_API_URL, username: '', email: '', token: '' })
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [mailPassword, setMailPassword] = useState('')
  const [code, setCode] = useState('')
  const [awaitingCode, setAwaitingCode] = useState(false)
  const [awaitingApproval, setAwaitingApproval] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const [busy, setBusy] = useState(false)
  const lastSyncAt = useLiveQuery(() => getMeta<number>('lastSyncAt', 0), [])
  const syncError = useLiveQuery(() => getMeta<string>('lastSyncError', ''), [])
  const toast = useToast()
  useEffect(() => { if (saved) setForm({ ...saved, apiUrl: saved.apiUrl || DEFAULT_SYNC_API_URL }) }, [saved])
  useEffect(() => {
    if (!awaitingCode || resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [awaitingCode, resendIn])

  async function finishAuth(result: { token: string; email: string; username: string }) {
    await setMeta('syncSettings', { ...form, ...result, enabled: true })
    setPassword('')
    setCode('')
    setAwaitingCode(false)
    setAwaitingApproval(false)
    window.setTimeout(() => void syncNow(), 0)
  }

  async function login() {
    setBusy(true)
    try {
      const result = await loginAccount(form.apiUrl, identifier, password)
      if ('requiresVerification' in result) {
        setForm((current) => ({ ...current, email: result.email, username: result.username }))
        setAwaitingCode(true)
        setResendIn(60)
        toast('首次登录需要邮箱验证，验证码已发送')
        return
      }
      await finishAuth(result)
      toast(`欢迎回来，${result.username}`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '登录失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function register() {
    setBusy(true)
    try {
      const result = await registerAccount(form.apiUrl, form.username, form.email, password)
      if (result.requiresApproval) {
        setAwaitingApproval(true)
        setAwaitingCode(false)
        toast('注册申请已提交，管理员审核前无法登录')
      } else {
        setAwaitingCode(true)
        setResendIn(60)
        setCode('')
        toast(`验证码已发送至 ${form.email}，请查收邮件`)
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '注册失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function verify() {
    setBusy(true)
    try {
      const result = await verifyAccount(form.apiUrl, form.email, code)
      await finishAuth(result)
      toast('邮箱验证成功，账号已创建并开启同步')
    } catch (error) {
      toast(error instanceof Error ? error.message : '验证失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function configureEmail() {
    setBusy(true)
    try {
      await configureSmtp(form.apiUrl, form.token, mailPassword)
      setMailPassword('')
      toast('163 邮件服务已加密配置，可以发送验证码了')
    } catch (error) {
      toast(error instanceof Error ? error.message : '邮件配置失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function testEmail() {
    setBusy(true)
    try {
      await testSmtp(form.apiUrl, form.token)
      toast(`测试验证码已发送至 ${form.email}，请查收`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '测试邮件发送失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function toggle(enabled: boolean) {
    await setMeta('syncSettings', { ...form, enabled })
    toast(enabled ? '云同步已开启' : '云同步已关闭，本地数据不受影响')
    if (enabled) void syncNow()
  }

  async function logout() {
    await setMeta('syncSettings', { ...form, token: '', enabled: false })
    setPassword('')
    setAwaitingCode(false)
    setAwaitingApproval(false)
    toast('已退出云同步账号')
  }

  if (!saved) return <p className="py-8 text-center text-sm text-muted">正在读取同步设置…</p>
  return (
    <div>
      <div className="flex items-start justify-between gap-4 rounded-2xl bg-wash/70 p-4">
        <div className="min-w-0"><h3 className="flex items-center gap-2 font-semibold">{form.token ? <Cloud className="size-5 shrink-0 text-primary" /> : <CloudOff className="size-5 shrink-0 text-muted" />}<span className="truncate">{form.token ? form.username || form.email : '尚未连接云账号'}</span></h3>{form.token && <p className="mt-1 truncate text-xs text-muted">{form.email}</p>}<p className="mt-1 text-xs text-muted">上次同步：{formatDate(lastSyncAt)}</p>{syncError && form.enabled && <p className="mt-1 text-xs text-muted">网络恢复后会自动重试</p>}</div>
        {form.token && <button type="button" role="switch" aria-checked={form.enabled} aria-label="云同步开关" onClick={() => void toggle(!form.enabled)} className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition ${form.enabled ? 'bg-primary' : 'bg-line'}`}><span className={`absolute left-1 top-1 block size-6 rounded-full bg-surface shadow transition-transform ${form.enabled ? 'translate-x-6' : 'translate-x-0'}`} /></button>}
      </div>
      {!form.token && <div className="mt-5">
        <div className="mb-5 grid grid-cols-2 rounded-xl bg-wash p-1" role="tablist" aria-label="登录或注册">
          <button role="tab" aria-selected={mode === 'login'} className={`min-h-11 cursor-pointer rounded-lg text-sm font-medium ${mode === 'login' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => { setMode('login'); setAwaitingCode(false) }}>账号登录</button>
          <button role="tab" aria-selected={mode === 'register'} className={`min-h-11 cursor-pointer rounded-lg text-sm font-medium ${mode === 'register' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setMode('register')}>创建账号</button>
        </div>
        {mode === 'login' ? <form onSubmit={(event) => { event.preventDefault(); void login() }} className="space-y-3">
          <label className="block text-sm font-medium">用户名或邮箱<input className="field mt-1.5" autoComplete="username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="用户名 / you@example.com" required /></label>
          <label className="block text-sm font-medium">密码<input className="field mt-1.5" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="7–15 位，包含字母和数字" minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" required /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Cloud className="size-4" />}登录并同步</button>
        </form> : awaitingApproval ? <div className="rounded-xl bg-wash p-5 text-center"><ShieldCheck className="mx-auto size-8 text-primary" /><h3 className="mt-3 font-display text-xl font-bold">注册申请已提交</h3><p className="mt-2 break-all text-sm text-muted">{form.username} · {form.email}</p><p className="mt-3 text-sm text-muted">管理员已能看到你的申请。审核通过前，账号无法登录；无需输入邮箱验证码。</p><button className="btn-secondary mt-4" onClick={() => setAwaitingApproval(false)}>修改申请信息</button></div> : awaitingCode ? <form onSubmit={(event) => { event.preventDefault(); void verify() }} className="space-y-4">
          <div className="rounded-xl bg-wash p-4 text-sm"><p className="font-semibold text-primary">验证码已发送</p><p className="mt-1 break-all text-xs text-muted">{form.email}</p><button type="button" className="mt-2 min-h-11 text-sm text-primary underline underline-offset-4" onClick={() => { setAwaitingCode(false); setCode('') }}>修改注册信息</button></div>
          <label className="block text-sm font-medium">6 位邮箱验证码<input className="field mt-1.5 text-center font-mono text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="[0-9]{6}" required autoFocus /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}验证并创建账号</button>
          <button type="button" className="btn-secondary w-full" disabled={busy || resendIn > 0} onClick={() => void register()}>{resendIn > 0 ? `${resendIn} 秒后可重新发送` : '重新发送验证码'}</button>
        </form> : <form onSubmit={(event) => { event.preventDefault(); void register() }} className="space-y-3">
          <label className="block text-sm font-medium">用户名<input className="field mt-1.5" autoComplete="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="2–24 位，支持中文" minLength={2} maxLength={24} required /></label>
          <label className="block text-sm font-medium">邮箱<input className="field mt-1.5" type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" required /></label>
          <label className="block text-sm font-medium">密码<input className="field mt-1.5" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="7–15 位，包含字母和数字" minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" title="密码须为 7–15 位，并同时包含英文字母和数字" required /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <CirclePlus className="size-4" />}提交注册信息</button>
        </form>}
        <p className="mt-4 text-xs leading-5 text-muted">同步地址已自动配置。密码经 bcrypt 哈希保存，邮箱验证或管理员审核完成后才会创建账号。</p>
      </div>}
      {form.token && <div className="mt-5">
        <div className="flex flex-wrap gap-3"><button className="btn-secondary" onClick={() => { void syncNow(); toast('已开始同步，稍后可查看同步时间') }} disabled={!form.enabled}><RefreshCw className="size-4" />立即同步</button><button className="btn-secondary text-red-700" onClick={() => void logout()}><LogOut className="size-4" />退出账号</button></div>
        {form.username === 'admin' && <form className="mt-5 border-t border-line pt-5" onSubmit={(event) => { event.preventDefault(); void configureEmail() }}>
          <label className="block text-sm font-medium">管理员邮件配置<span className="ml-2 text-xs font-normal text-muted">163 SMTP 授权码</span><input className="field mt-1.5" type="password" autoComplete="off" value={mailPassword} onChange={(event) => setMailPassword(event.target.value)} placeholder="仅管理员可见，不会写入 Git" required /></label>
          <div className="mt-3 flex flex-wrap gap-2"><button className="btn-secondary" type="submit" disabled={busy || !mailPassword}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}加密保存发信配置</button><button className="btn-secondary" type="button" disabled={busy} onClick={() => void testEmail()}><Upload className="size-4" />发送测试验证码</button></div>
          <p className="mt-2 text-xs leading-5 text-muted">授权码使用 AES-GCM 加密后保存在 D1。配置完成后，所有用户都可通过邮箱验证码注册。</p>
        </form>}
      </div>}
    </div>
  )
}

export function SettingsPage() {
  const stats = useLiveQuery(() => getStats(), [])
  const lastBackupAt = useLiveQuery(() => getMeta<number>('lastBackupAt', 0), [])
  const theme = useLiveQuery(() => getMeta('theme', 'forest'), [])
  const [taxonomy, setTaxonomy] = useState<'category' | 'tag'>('category')
  const [backupBusy, setBackupBusy] = useState(false)
  const [importProgress, setImportProgress] = useState('')
  const [report, setReport] = useState<ImportReport>()
  const [clearing, setClearing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const toast = useToast()

  async function exportData() {
    setBackupBusy(true)
    try {
      await createBackup()
      toast('完整备份已生成')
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
      const result = await readBackup(file, (current, total) => setImportProgress(`正在处理图片 ${current} / ${total}`))
      setReport(result)
      toast('备份导入完成')
    } catch (error) {
      toast(`${error instanceof Error ? error.message : '导入失败'}，已保留原有数据`, 'error')
    } finally {
      setBackupBusy(false)
      setImportProgress('')
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-medium text-primary">你的内容，由你掌握</p>
      <h1 className="mt-1 font-display text-3xl font-black sm:text-4xl">设置与数据</h1>
      <section className="mt-7 grid grid-cols-3 overflow-hidden rounded-2xl border border-line bg-surface" aria-label="本地数据统计">
        {[{ icon: BookCopy, value: stats?.recipes ?? '—', label: '道菜谱' }, { icon: Image, value: stats?.images ?? '—', label: '张图片' }, { icon: HardDrive, value: stats ? fileSize(stats.bytes) : '—', label: '图片占用' }].map(({ icon: Icon, value, label }) => <div key={label} className="border-r border-line p-4 text-center last:border-r-0 sm:p-5"><Icon className="mx-auto size-5 text-primary" strokeWidth={1.6} /><p className="mt-2 font-display text-xl font-bold sm:text-2xl">{value}</p><p className="mt-1 text-xs text-muted">{label}</p></div>)}
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-wash text-primary"><Palette className="size-5" /></span><div><h2 className="font-display text-xl font-bold">界面配色</h2><p className="text-xs text-muted">选择你看着最舒服的厨房色彩</p></div></div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {THEME_OPTIONS.map((option) => <button key={option.id} className={`min-h-24 cursor-pointer rounded-xl border p-3 text-left transition hover:-translate-y-0.5 ${theme === option.id ? 'border-primary bg-wash' : 'border-line bg-surface hover:border-primary'}`} onClick={() => void setMeta('theme', option.id)} aria-pressed={theme === option.id}>
            <span className="flex items-center justify-between"><span className="flex -space-x-1">{option.colors.map((color) => <span key={color} className="size-6 rounded-full border border-surface" style={{ backgroundColor: color }} />)}</span>{theme === option.id && <Check className="size-4 text-primary" />}</span>
            <span className="mt-2 block text-sm font-semibold">{option.name}</span><span className="block text-xs text-muted">{option.description}</span>
          </button>)}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-wash text-primary"><Database className="size-5" /></span><div><h2 className="font-display text-xl font-bold">备份与恢复</h2><p className="text-xs text-muted">完整 ZIP，独立于云同步</p></div></div>
        <p className="mt-4 text-sm leading-6 text-muted">备份包含菜谱 JSON、全部分类标签和原始压缩图片。导入时按更新时间合并，失败会恢复导入前的数据。</p>
        <p className="mt-2 text-xs text-muted">上次备份：{formatDate(lastBackupAt)}</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn-primary" onClick={() => void exportData()} disabled={backupBusy}>{backupBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}导出备份</button>
          <button className="btn-secondary" onClick={() => fileInput.current?.click()} disabled={backupBusy}><Upload className="size-4" />导入备份</button>
          <input ref={fileInput} type="file" accept=".zip,application/zip" className="sr-only" onChange={(event) => void importData(event.target.files?.[0])} />
        </div>
        {importProgress && <p className="mt-3 text-sm text-primary" role="status">{importProgress}</p>}
        {report && <div className="mt-4 rounded-xl bg-wash p-4 text-sm" role="status"><p className="font-semibold text-primary">导入完成</p><p className="mt-1 text-muted">新增 {report.added} 道，更新 {report.updated} 道，保留较新 {report.skipped} 道，恢复 {report.images} 张图片。</p></div>}
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-wash text-primary"><Tags className="size-5" /></span><div><h2 className="font-display text-xl font-bold">分类与标签</h2><p className="text-xs text-muted">整理你的味道档案</p></div></div>
        <div className="mt-5 flex gap-2 rounded-xl bg-wash p-1" role="tablist" aria-label="分类或标签管理">
          <button role="tab" aria-selected={taxonomy === 'category'} className={`min-h-11 flex-1 cursor-pointer rounded-lg text-sm font-medium transition ${taxonomy === 'category' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setTaxonomy('category')}>分类管理</button>
          <button role="tab" aria-selected={taxonomy === 'tag'} className={`min-h-11 flex-1 cursor-pointer rounded-lg text-sm font-medium transition ${taxonomy === 'tag' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setTaxonomy('tag')}>标签管理</button>
        </div>
        <div className="mt-5"><TaxonomyManager key={taxonomy} kind={taxonomy} /></div>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-wash text-primary"><Cloud className="size-5" /></span><div><h2 className="font-display text-xl font-bold">可选云同步</h2><p className="text-xs text-muted">Cloudflare Pages · D1</p></div></div>
        <div className="mt-5"><CloudSettings /></div>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold"><ShieldCheck className="size-5 text-primary" />隐私与本地数据</h2>
        <p className="mt-3 text-sm leading-6 text-muted">未主动登录并开启同步时，应用不会发送菜谱或图片到任何外部服务。清空操作只影响当前设备，已开启同步时会将删除状态同步到云端。</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => { void restoreDefaults().then(() => toast('默认菜谱已恢复，联网后同步到其他设备')) }}><Undo2 className="size-4" />恢复默认菜谱</button>
          <button className="btn-secondary text-red-700 hover:border-red-300 hover:bg-red-50" onClick={() => setResetting(true)}><RotateCcw className="size-4" />重置账号</button>
          <button className="btn-secondary text-red-700 hover:border-red-300 hover:bg-red-50" onClick={() => setClearing(true)}><Trash2 className="size-4" />清空本机菜谱</button>
        </div>
      </section>
      <footer className="mt-8 flex items-center justify-center gap-2 text-xs text-muted">CookMate 1.0.0 <ChevronRight className="size-3" />离线优先的私人菜谱本</footer>
      <ConfirmDialog open={resetting} title="重置这个账号？" description="将清空当前账号的个人菜谱与草稿，并恢复全部默认菜谱。账号和登录状态保留；联网后，其他设备上的个人菜谱也会被删除。建议先导出备份。" confirmLabel="确认重置账号" onCancel={() => setResetting(false)} onConfirm={() => { void resetAccountData().then(() => toast('账号已重置，正在同步恢复默认菜谱')); setResetting(false) }} />
      <ConfirmDialog open={clearing} title="清空全部菜谱？" description="所有菜谱都会从本机移除，建议先导出 ZIP 备份。此操作会保留分类、标签和设置。" confirmLabel="全部清空" onCancel={() => setClearing(false)} onConfirm={() => { void clearAllRecipes().then(() => toast('本机菜谱已清空')); setClearing(false) }} />
    </div>
  )
}
