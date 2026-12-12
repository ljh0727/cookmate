import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Ban, BookOpen, CheckCircle2, ChevronRight, CirclePlus, Database, Download, Eye, HardDrive, History, LoaderCircle, MailQuestion, RefreshCw, ShieldCheck, Star, StarOff, Trash2, UserCheck, UserRound, Users, UserX, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSyncSettings } from '../db/repo'
import { createAdminUser, deleteAdminRecipe, deleteAdminUser, getAdminAudit, getAdminRecipes, getAdminRegistration, getStorageStats, listAdminDefaults, listAdminUsers, migrateStorage, publishAdminDefault, reviewRegistration, removeAdminDefault, setAdminUserBanned, setRegistrationOpen } from '../sync/admin'
import { exportAllRecipes, exportCloudBackup } from '../lib/adminBackup'
import { formatDate, formatShortDate } from '../lib/utils'
import type { AdminAuditEntry, AdminRecipe, AdminUser, RegistrationRequest } from '../types'
import type { StorageStats } from '../sync/admin'
import { fileSize } from '../lib/images'
import { useToast } from '../components/Toast'
import { ConfirmDialog } from '../components/ConfirmDialog'

function RecipeDialog({ recipe, loading, onClose, onPublish, onDelete }: { recipe?: AdminRecipe; loading: boolean; onClose: () => void; onPublish: () => void; onDelete: () => void }) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-float sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="admin-recipe-title">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0"><p className="text-xs text-muted">{recipe ? `${recipe.ownerUsername} · ${recipe.ownerEmail}` : '正在读取菜谱'}</p><h2 id="admin-recipe-title" className="mt-1 font-display text-3xl font-bold">{recipe?.title ?? '加载中…'}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="关闭菜谱详情"><X className="size-5" /></button>
        </div>
        {loading ? <div className="grid min-h-48 place-items-center text-muted"><LoaderCircle className="size-6 animate-spin" /></div> : recipe && <div className="mt-6">
          {recipe.images.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{recipe.images.map((image, index) => <img key={index} src={image} alt={`${recipe.title} 第 ${index + 1} 张`} className="aspect-square w-full rounded-xl object-cover" />)}</div>}
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <section><h3 className="font-display text-xl font-bold">食材</h3><ul className="mt-3 divide-y divide-line">{recipe.ingredients.map((item, index) => <li key={index} className="flex justify-between gap-4 py-2 text-sm"><span>{item.name}</span><span className="text-muted">{item.amount}</span></li>)}</ul></section>
            <section><h3 className="font-display text-xl font-bold">步骤</h3><ol className="mt-3 space-y-3">{recipe.steps.map((step, index) => <li key={index} className="flex gap-3 text-sm"><span className="font-bold text-primary">{index + 1}.</span><span>{step}</span></li>)}</ol></section>
          </div>
          {recipe.note && <section className="mt-6 rounded-xl bg-wash p-4"><h3 className="font-semibold">厨房小记</h3><p className="recipe-prose mt-2 text-sm text-muted">{recipe.note}</p></section>}
          <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5"><button className="btn-primary" onClick={onPublish}><Star className="size-4" />设为默认菜谱</button><button className="btn-secondary text-red-700" onClick={onDelete}><Trash2 className="size-4" />删除此菜谱</button></div>
        </div>}
      </section>
    </div>
  )
}

export function AdminPage() {
  const settings = useLiveQuery(() => getSyncSettings(), [])
  const toast = useToast()
  const [tab, setTab] = useState<'users' | 'recipes' | 'defaults' | 'security'>('users')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [registrationOpen, setRegistrationOpenState] = useState(true)
  const [registrationRequests, setRegistrationRequests] = useState<RegistrationRequest[]>([])
  const [recipes, setRecipes] = useState<AdminRecipe[]>([])
  const [defaults, setDefaults] = useState<AdminRecipe[]>([])
  const [recipeTotal, setRecipeTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState('')
  const [deleting, setDeleting] = useState<AdminUser>()
  const [deletingRecipe, setDeletingRecipe] = useState<AdminRecipe>()
  const [selectedId, setSelectedId] = useState<string>()
  const [selectedRecipe, setSelectedRecipe] = useState<AdminRecipe>()
  const [detailLoading, setDetailLoading] = useState(false)
  const [newUser, setNewUser] = useState({ username: '', email: '', password: '' })
  const [removeUserDefaults, setRemoveUserDefaults] = useState(true)
  const [auditEntries, setAuditEntries] = useState<AdminAuditEntry[]>([])
  const [cloudExporting, setCloudExporting] = useState(false)
  const [storage, setStorage] = useState<StorageStats>()
  const [migrating, setMigrating] = useState(false)
  const [migrationProgress, setMigrationProgress] = useState('')
  const apiUrl = settings?.apiUrl ?? ''
  const token = settings?.token ?? ''
  const isAdmin = Boolean(settings?.token && settings.username === 'admin')

  const loadUsers = useCallback(async () => {
    if (!apiUrl || !token) return
    const response = await listAdminUsers(apiUrl, token)
    setUsers(response.users)
  }, [apiUrl, token])

  const loadRecipes = useCallback(async (append = false) => {
    if (!apiUrl || !token) return
    setLoading(true)
    try {
      const response = await getAdminRecipes(apiUrl, token, { offset: append ? nextOffset : 0, limit: 20 })
      setRecipes((current) => append ? [...current, ...response.recipes] : response.recipes)
      setRecipeTotal(response.total)
      setNextOffset(response.nextOffset)
    } catch (error) {
      toast(error instanceof Error ? error.message : '菜谱读取失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [apiUrl, token, nextOffset, toast])

  const loadDefaults = useCallback(async () => {
    if (!apiUrl || !token) return
    const response = await listAdminDefaults(apiUrl, token)
    setDefaults(response.defaults)
  }, [apiUrl, token])

  const loadRegistration = useCallback(async () => {
    if (!apiUrl || !token) return
    const response = await getAdminRegistration(apiUrl, token)
    setRegistrationOpenState(response.registrationOpen)
    setRegistrationRequests(response.requests)
  }, [apiUrl, token])

  const loadAudit = useCallback(async () => {
    if (!apiUrl || !token) return
    const response = await getAdminAudit(apiUrl, token)
    setAuditEntries(response.entries)
  }, [apiUrl, token])

  const loadStorage = useCallback(async () => {
    if (!apiUrl || !token) return
    const response = await getStorageStats(apiUrl, token)
    setStorage(response.storage)
  }, [apiUrl, token])

  useEffect(() => {
    if (isAdmin) {
      void loadUsers().catch((error: unknown) => toast(error instanceof Error ? error.message : '账号读取失败', 'error'))
      void loadRegistration().catch((error: unknown) => toast(error instanceof Error ? error.message : '注册设置读取失败', 'error'))
    }
  }, [isAdmin, loadUsers, loadRegistration, toast])
  useEffect(() => { if (isAdmin && tab === 'recipes') void loadRecipes() }, [isAdmin, tab])
  useEffect(() => {
    if (isAdmin && tab === 'defaults') void loadDefaults().catch((error: unknown) => toast(error instanceof Error ? error.message : '默认菜谱读取失败', 'error'))
  }, [isAdmin, tab, loadDefaults, toast])
  useEffect(() => {
    if (isAdmin && tab === 'security') void Promise.all([loadAudit(), loadStorage()]).catch((error: unknown) => toast(error instanceof Error ? error.message : '安全与存储信息读取失败', 'error'))
  }, [isAdmin, tab, loadAudit, loadStorage, toast])

  async function addUser(event: FormEvent) {
    event.preventDefault()
    setLoading(true)
    try {
      await createAdminUser(apiUrl, token, newUser.username, newUser.email, newUser.password)
      setNewUser({ username: '', email: '', password: '' })
      await loadUsers()
      toast('账号已创建并通过验证，可以直接登录')
    } catch (error) {
      toast(error instanceof Error ? error.message : '创建失败', 'error')
    } finally {
      setLoading(false)
    }
  }

  async function toggleBan(user: AdminUser) {
    try {
      await setAdminUserBanned(apiUrl, token, user.email, !user.disabled_at)
      await loadUsers()
      toast(user.disabled_at ? `${user.username} 已解封` : `${user.username} 已封禁`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    }
  }

  async function removeUser() {
    if (!deleting) return
    try {
      await deleteAdminUser(apiUrl, token, deleting.email, removeUserDefaults)
      toast(`${deleting.username} 及其云端数据已删除`)
      setDeleting(undefined)
      await loadUsers()
      if (tab === 'recipes') await loadRecipes()
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    }
  }

  async function viewRecipe(recipe: AdminRecipe) {
    setSelectedId(recipe.id)
    setSelectedRecipe(undefined)
    setDetailLoading(true)
    try {
      const response = await getAdminRecipes(apiUrl, token, { id: recipe.id, ownerEmail: recipe.ownerEmail })
      setSelectedRecipe(response.recipes[0])
    } catch (error) {
      toast(error instanceof Error ? error.message : '详情读取失败', 'error')
    } finally {
      setDetailLoading(false)
    }
  }

  async function publishDefault() {
    if (!selectedRecipe) return
    try {
      await publishAdminDefault(apiUrl, token, selectedRecipe.id, selectedRecipe.ownerEmail)
      await loadDefaults()
      toast(`“${selectedRecipe.title}”已设为所有用户的默认菜谱`)
      setSelectedId(undefined)
    } catch (error) {
      toast(error instanceof Error ? error.message : '发布失败', 'error')
    }
  }

  async function removeDefault(recipe: AdminRecipe) {
    try {
      await removeAdminDefault(apiUrl, token, recipe.id)
      await loadDefaults()
      toast(`已移除“${recipe.title}”的默认状态，原菜谱仍保留`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '移除失败', 'error')
    }
  }

  async function removeRecipe() {
    if (!deletingRecipe) return
    try {
      await deleteAdminRecipe(apiUrl, token, deletingRecipe.id, deletingRecipe.ownerEmail)
      toast(`已删除“${deletingRecipe.title}”及其关联默认副本`)
      setDeletingRecipe(undefined)
      setSelectedId(undefined)
      await loadRecipes()
      await loadDefaults()
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    }
  }

  async function toggleRegistration() {
    try {
      const response = await setRegistrationOpen(apiUrl, token, !registrationOpen)
      setRegistrationOpenState(response.registrationOpen)
      toast(response.registrationOpen ? '自助注册已开放' : '自助注册已关闭，新注册仅进入申请列表')
    } catch (error) {
      toast(error instanceof Error ? error.message : '注册开关设置失败', 'error')
    }
  }

  async function reviewRequest(request: RegistrationRequest, approved: boolean) {
    try {
      await reviewRegistration(apiUrl, token, request.email, approved)
      await Promise.all([loadUsers(), loadRegistration()])
      toast(approved ? `已通过 ${request.username}，首次登录需邮箱验证` : `已拒绝 ${request.username} 的注册申请`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '审核失败', 'error')
    }
  }

  async function exportAll() {
    setExporting(true)
    try {
      const count = await exportAllRecipes(apiUrl, token, (done, total) => setExportProgress(`正在整理 ${done} / ${total} 道菜谱及图片`))
      toast(`全量备份已生成，共 ${count} 道菜谱`)
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') toast(error.message, 'error')
    } finally {
      setExporting(false)
      setExportProgress('')
    }
  }

  async function exportCloud() {
    setCloudExporting(true)
    try {
      const rows = await exportCloudBackup(apiUrl, token)
      toast(`完整云端备份已生成，共 ${rows} 条数据库记录`)
      await loadAudit()
    } catch (error) {
      toast(error instanceof Error ? error.message : '云端备份失败', 'error')
    } finally {
      setCloudExporting(false)
    }
  }

  async function optimizeStorage() {
    setMigrating(true)
    let total = 0
    try {
      while (true) {
        const result = await migrateStorage(apiUrl, token)
        total += result.migrated
        setStorage(result)
        setMigrationProgress(`已优化 ${total} 张旧图片，剩余 ${result.legacyImages} 张`)
        if (!result.migrated || !result.legacyImages) break
      }
      toast(total ? `图片存储优化完成，共处理 ${total} 张旧图片` : '所有图片已经使用二进制去重存储')
      await loadAudit()
    } catch (error) {
      toast(error instanceof Error ? error.message : '存储优化失败，可稍后继续', 'error')
    } finally {
      setMigrating(false)
    }
  }

  if (settings === undefined) return <div className="py-24 text-center text-muted">正在验证管理员身份…</div>
  if (!isAdmin) return <div className="py-24 text-center"><ShieldCheck className="mx-auto size-12 text-primary" /><h1 className="mt-4 font-display text-3xl font-bold">最高管理员专属页面</h1><p className="mt-2 text-sm text-muted">请先在设置页使用 admin 登录。</p><Link to="/settings" className="btn-primary mt-6">前往登录</Link></div>

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/settings" className="btn-secondary min-h-11 border-transparent bg-transparent pl-0 hover:bg-wash"><ArrowLeft className="size-4" />返回设置</Link>
      <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="flex items-center gap-2 text-sm font-medium text-primary"><ShieldCheck className="size-4" />最高管理员后台</p><h1 className="mt-1 font-display text-4xl font-black">账号与全部菜谱</h1><p className="mt-2 text-sm text-muted">管理云端账号，查看并迁移所有用户的菜谱。</p></div>
        <button className="btn-primary" onClick={() => void exportAll()} disabled={exporting}>{exporting ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}导出全部菜谱 ZIP</button>
      </div>
      {exportProgress && <p className="mt-3 text-sm text-primary" role="status">{exportProgress}</p>}
      <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button className={`rounded-2xl border p-4 text-left transition ${tab === 'users' ? 'border-primary bg-wash' : 'border-line bg-surface'}`} onClick={() => setTab('users')}><Users className="size-5 text-primary" /><p className="mt-2 font-display text-2xl font-bold">{users.length}</p><p className="text-xs text-muted">云端账号</p></button>
        <button className={`rounded-2xl border p-4 text-left transition ${tab === 'recipes' ? 'border-primary bg-wash' : 'border-line bg-surface'}`} onClick={() => setTab('recipes')}><BookOpen className="size-5 text-primary" /><p className="mt-2 font-display text-2xl font-bold">{recipeTotal}</p><p className="text-xs text-muted">全部有效菜谱</p></button>
        <button className={`rounded-2xl border p-4 text-left transition ${tab === 'defaults' ? 'border-primary bg-wash' : 'border-line bg-surface'}`} onClick={() => setTab('defaults')}><Star className="size-5 text-primary" /><p className="mt-2 font-display text-2xl font-bold">{defaults.length}</p><p className="text-xs text-muted">默认菜谱</p></button>
        <button className={`rounded-2xl border p-4 text-left transition ${tab === 'security' ? 'border-primary bg-wash' : 'border-line bg-surface'}`} onClick={() => setTab('security')}><History className="size-5 text-primary" /><p className="mt-2 font-display text-2xl font-bold">{auditEntries.length || '—'}</p><p className="text-xs text-muted">审计与备份</p></button>
      </div>

      {tab === 'users' ? <div className="mt-6 space-y-6">
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4"><div><h2 className="flex items-center gap-2 font-display text-xl font-bold"><MailQuestion className="size-5 text-primary" />注册渠道与申请</h2><p className="mt-1 text-xs text-muted">{registrationOpen ? '开放时通过邮箱验证码自助注册。' : '关闭后不发送注册邮件，申请必须由管理员审核。'}</p></div><button type="button" role="switch" aria-checked={registrationOpen} aria-label="开放自助注册" onClick={() => void toggleRegistration()} className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition ${registrationOpen ? 'bg-primary' : 'bg-line'}`}><span className={`absolute left-1 top-1 block size-6 rounded-full bg-surface shadow transition-transform ${registrationOpen ? 'translate-x-6' : 'translate-x-0'}`} /></button></div>
          {registrationRequests.length > 0 && <ul className="mt-5 divide-y divide-line border-t border-line">{registrationRequests.map((request) => <li key={request.email} className="py-4 sm:flex sm:items-center sm:gap-3"><div className="min-w-0 flex-1"><h3 className="font-semibold">{request.username}</h3><p className="break-all text-xs text-muted">{request.email}</p><p className="mt-1 text-xs text-muted">申请于 {formatDate(request.requested_at)} · 审核前无法登录</p></div><div className="mt-3 flex gap-2 sm:mt-0"><button className="btn-primary min-h-11 px-3 text-sm" onClick={() => void reviewRequest(request, true)}><UserCheck className="size-4" />通过</button><button className="btn-secondary min-h-11 px-3 text-sm text-red-700" onClick={() => void reviewRequest(request, false)}><UserX className="size-4" />拒绝</button></div></li>)}</ul>}
          {!registrationRequests.length && <p className="mt-4 text-xs text-muted">当前没有待审核申请。</p>}
        </section>
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold"><CirclePlus className="size-5 text-primary" />添加账号</h2><p className="mt-1 text-xs text-muted">管理员创建的账号自动通过邮箱验证，无需接收验证码。</p>
          <form onSubmit={addUser} className="mt-5 grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">用户名<input className="field mt-1.5" value={newUser.username} onChange={(event) => setNewUser({ ...newUser, username: event.target.value })} minLength={2} maxLength={24} required /></label>
            <label className="text-sm font-medium">邮箱<input className="field mt-1.5" type="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} required /></label>
            <label className="text-sm font-medium">初始密码<input className="field mt-1.5" type="password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" title="7–15 位，同时包含英文字母和数字" required /></label>
            <button className="btn-primary sm:col-span-3" disabled={loading}><CirclePlus className="size-4" />创建已验证账号</button>
          </form>
        </section>
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line p-4 sm:px-5"><h2 className="font-display text-xl font-bold">账号列表</h2><button className="icon-button" onClick={() => void loadUsers()} aria-label="刷新账号列表"><RefreshCw className="size-4" /></button></div>
          <ul className="divide-y divide-line">
            {users.map((user) => <li key={user.email} className="p-4 sm:flex sm:items-center sm:gap-4 sm:px-5">
              <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${user.disabled_at ? 'bg-red-50 text-red-700' : 'bg-wash text-primary'}`}><UserRound className="size-5" /></span>
              <div className="mt-3 min-w-0 flex-1 sm:mt-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{user.username}</h3>{user.username === 'admin' && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] text-on-primary">最高管理员</span>}{user.disabled_at && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] text-red-700">已封禁</span>}{!user.verified_at && <span className="rounded-full bg-wash px-2 py-0.5 text-[10px] text-primary">待首次邮箱验证</span>}</div><p className="truncate text-xs text-muted">{user.email}</p><p className="mt-1 text-xs text-muted">{user.recipe_count} 道菜谱 · 创建于 {formatShortDate(user.created_at)}</p></div>
              {user.username !== 'admin' && <div className="mt-3 flex gap-2 sm:mt-0"><button className="btn-secondary min-h-11 px-3 text-sm" onClick={() => void toggleBan(user)}>{user.disabled_at ? <CheckCircle2 className="size-4" /> : <Ban className="size-4" />}{user.disabled_at ? '解封' : '封禁'}</button><button className="icon-button text-red-700 hover:bg-red-50" onClick={() => setDeleting(user)} aria-label={`删除账号 ${user.username}`}><Trash2 className="size-4" /></button></div>}
            </li>)}
          </ul>
        </section>
      </div> : tab === 'security' ? <div className="mt-6 space-y-6">
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-3"><HardDrive className="mt-1 size-6 shrink-0 text-primary" /><div><h2 className="font-display text-xl font-bold">图片存储优化</h2><p className="mt-1 text-sm leading-6 text-muted">新图片使用 WebP 与 D1 二进制内容，相同图片和默认副本只保存一份。旧图片可分批迁移，过程中仍可正常使用。</p></div></div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-wash p-3"><p className="text-xs text-muted">去重图片</p><p className="mt-1 font-display text-xl font-bold">{storage?.uniqueImages ?? '—'} 张</p></div>
            <div className="rounded-xl bg-wash p-3"><p className="text-xs text-muted">二进制占用</p><p className="mt-1 font-display text-xl font-bold">{storage ? fileSize(storage.binaryBytes) : '—'}</p></div>
            <div className="rounded-xl bg-wash p-3"><p className="text-xs text-muted">待迁移旧图</p><p className="mt-1 font-display text-xl font-bold">{storage?.legacyImages ?? '—'} 张</p></div>
            <div className="rounded-xl bg-wash p-3"><p className="text-xs text-muted">菜谱文字</p><p className="mt-1 font-display text-xl font-bold">{storage ? fileSize(storage.recipeTextBytes) : '—'}</p></div>
          </div>
          {migrationProgress && <p className="mt-4 text-sm text-primary" role="status">{migrationProgress}</p>}
          <button className="btn-primary mt-5" onClick={() => void optimizeStorage()} disabled={migrating || storage?.legacyImages === 0}>{migrating ? <LoaderCircle className="size-4 animate-spin" /> : <HardDrive className="size-4" />}{storage?.legacyImages === 0 ? '图片存储已完成优化' : '优化旧图片存储'}</button>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-3"><Database className="mt-1 size-6 shrink-0 text-primary" /><div><h2 className="font-display text-xl font-bold">完整云端备份</h2><p className="mt-1 text-sm leading-6 text-muted">导出全部 D1 表，包括账号哈希、菜谱图片、默认库、注册申请、设置和审计日志。备份包含敏感信息，请离线加密保存。</p></div></div>
          <button className="btn-primary mt-5" onClick={() => void exportCloud()} disabled={cloudExporting}>{cloudExporting ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}下载完整云端 ZIP</button>
        </section>
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line p-4 sm:px-5"><div><h2 className="font-display text-xl font-bold">管理员审计日志</h2><p className="text-xs text-muted">记录最近 100 项审核、账号、内容和备份操作</p></div><button className="icon-button" onClick={() => void loadAudit()} aria-label="刷新审计日志"><RefreshCw className="size-4" /></button></div>
          <ul className="divide-y divide-line">{auditEntries.map((entry) => <li key={entry.id} className="p-4 sm:px-5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-sm font-semibold text-primary">{entry.action}</span><time className="text-xs text-muted">{formatDate(entry.created_at)}</time></div><p className="mt-1 break-all text-xs text-muted">{entry.actor_email} · {entry.target_type} · {entry.target_id}</p></li>)}</ul>
          {!auditEntries.length && <p className="py-16 text-center text-sm text-muted">还没有审计记录。</p>}
        </section>
      </div> : tab === 'defaults' ? <section className="mt-6 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line p-4 sm:px-5"><h2 className="font-display text-xl font-bold">默认菜谱库</h2><p className="text-xs text-muted">发布时使用独立副本，移除默认不会删除原菜谱</p></div>
        <ul className="divide-y divide-line">{defaults.map((recipe) => <li key={recipe.id} className="flex items-center gap-3 p-4 sm:px-5"><Star className="size-5 shrink-0 text-primary" /><div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{recipe.title}</h3><p className="truncate text-xs text-muted">来源：{recipe.ownerUsername} · {recipe.imageCount} 张图片</p></div><button className="btn-secondary min-h-11 px-3 text-sm" onClick={() => void removeDefault(recipe)}><StarOff className="size-4" />移除默认</button></li>)}</ul>
        {!defaults.length && <p className="py-16 text-center text-sm text-muted">还没有默认菜谱。打开“全部菜谱”的详情即可发布。</p>}
      </section> : <section className="mt-6 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line p-4 sm:px-5"><div><h2 className="font-display text-xl font-bold">全部菜谱</h2><p className="text-xs text-muted">按用户归属显示，可查看完整内容与图片</p></div><button className="icon-button" onClick={() => void loadRecipes()} aria-label="刷新全部菜谱"><RefreshCw className="size-4" /></button></div>
        <ul className="divide-y divide-line">
          {recipes.map((recipe) => <li key={`${recipe.ownerEmail}-${recipe.id}`}><button className="flex min-h-20 w-full cursor-pointer items-center gap-3 p-4 text-left transition hover:bg-wash sm:px-5" onClick={() => void viewRecipe(recipe)}>
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-wash text-primary"><BookOpen className="size-5" /></span><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{recipe.title}</span><span className="mt-1 block truncate text-xs text-muted">{recipe.ownerUsername} · {recipe.imageCount} 张图片 · {formatDate(recipe.updatedAt)}</span></span><Eye className="size-4 shrink-0 text-muted" /><ChevronRight className="size-4 shrink-0 text-muted" />
          </button></li>)}
        </ul>
        {!recipes.length && !loading && <p className="py-16 text-center text-sm text-muted">云端还没有菜谱。</p>}
        {loading && <p className="py-6 text-center text-sm text-muted"><LoaderCircle className="mr-2 inline size-4 animate-spin" />正在读取…</p>}
        {nextOffset > 0 && <button className="btn-secondary m-4 w-[calc(100%-2rem)]" disabled={loading} onClick={() => void loadRecipes(true)}>加载更多</button>}
      </section>}
      <ConfirmDialog open={Boolean(deleting)} title={`永久删除账号“${deleting?.username ?? ''}”？`} description={`将同时删除 ${deleting?.email ?? ''} 的 ${deleting?.recipe_count ?? 0} 道云端菜谱及全部图片。此操作无法撤销，建议先导出完整云端备份。`} confirmLabel="永久删除" onCancel={() => setDeleting(undefined)} onConfirm={() => void removeUser()}>
        <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl bg-wash p-3 text-sm"><input type="checkbox" className="mt-1 size-4 accent-primary" checked={removeUserDefaults} onChange={(event) => setRemoveUserDefaults(event.target.checked)} /><span>同时撤下该用户发布的默认菜谱。取消勾选则转交最高管理员继续维护。</span></label>
      </ConfirmDialog>
      {selectedId && <RecipeDialog recipe={selectedRecipe} loading={detailLoading} onClose={() => setSelectedId(undefined)} onPublish={() => void publishDefault()} onDelete={() => setDeletingRecipe(selectedRecipe)} />}
      <ConfirmDialog open={Boolean(deletingRecipe)} title={`删除“${deletingRecipe?.title ?? ''}”？`} description="将删除原用户的云端菜谱和图片，并移除由它发布的默认副本。删除状态会同步到该用户的其他设备，用于清理不良内容。" confirmLabel="删除不良内容" onCancel={() => setDeletingRecipe(undefined)} onConfirm={() => void removeRecipe()} />
    </div>
  )
}
