import { useEffect, useState } from 'react'
import { Check, CirclePlus, Cloud, CloudOff, KeyRound, LoaderCircle, LogOut, Mail, RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { activateAccount, getMeta, getSyncPendingCount, getSyncSettings, setMeta } from '../db/repo'
import { changePassword, configureSmtp, flushPendingLogouts, loginAccount, registerAccount, requestPasswordReset, resetPassword, revokeLogoutToken, syncNow, testSmtp, verifyAccount } from '../sync/client'
import { DEFAULT_SYNC_API_URL } from '../config'
import type { SyncSettings } from '../types'
import { formatDate } from '../lib/utils'
import { useToast } from './Toast'

export function AccountSettings() {
  const saved = useLiveQuery(() => getSyncSettings(), [])
  const pendingCount = useLiveQuery(() => getSyncPendingCount(), []) ?? 0
  const lastSyncAt = useLiveQuery(() => getMeta<number>('lastSyncAt', 0), [])
  const syncError = useLiveQuery(() => getMeta<string>('lastSyncError', ''), [])
  const [form, setForm] = useState<SyncSettings>({ enabled: false, apiUrl: DEFAULT_SYNC_API_URL, username: '', email: '', token: '' })
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [mailPassword, setMailPassword] = useState('')
  const [code, setCode] = useState('')
  const [awaitingCode, setAwaitingCode] = useState(false)
  const [awaitingApproval, setAwaitingApproval] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' })
  const toast = useToast()

  useEffect(() => { if (saved) setForm({ ...saved, apiUrl: saved.apiUrl || DEFAULT_SYNC_API_URL }) }, [saved])
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  async function finishAuth(result: { token: string; email: string; username: string }) {
    await flushPendingLogouts()
    const switching = await activateAccount({ ...form, ...result, enabled: true })
    setPassword('')
    setCode('')
    setAwaitingCode(false)
    setAwaitingApproval(false)
    if (switching) {
      window.location.reload()
      return
    }
    window.setTimeout(() => void syncNow(), 0)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请稍后重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function login() {
    await run(async () => {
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
    })
  }

  async function register() {
    await run(async () => {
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
    })
  }

  async function verify() {
    await run(async () => {
      const result = await verifyAccount(form.apiUrl, form.email, code)
      await finishAuth(result)
      toast('邮箱验证成功，已开启同步')
    })
  }

  async function forgot() {
    await run(async () => {
      await requestPasswordReset(form.apiUrl, form.email)
      setForgotSent(true)
      setResendIn(60)
      setCode('')
      toast('如果账号存在，重置验证码会发送到对应邮箱')
    })
  }

  async function reset() {
    await run(async () => {
      await resetPassword(form.apiUrl, form.email, code, newPassword)
      toast('密码已重置，其他设备的登录状态已失效，请使用新密码登录')
      setIdentifier(form.email)
      setPassword('')
      setNewPassword('')
      setCode('')
      setForgotSent(false)
      setMode('login')
    })
  }

  async function updatePassword() {
    if (passwords.next !== passwords.confirm) {
      toast('两次输入的新密码不一致', 'error')
      return
    }
    await run(async () => {
      const result = await changePassword(form.apiUrl, form.token, passwords.current, passwords.next)
      await setMeta('syncSettings', { ...form, ...result, enabled: true })
      setPasswords({ current: '', next: '', confirm: '' })
      toast('密码已修改，其他设备需要重新登录')
    })
  }

  async function toggle(enabled: boolean) {
    await setMeta('syncSettings', { ...form, enabled })
    toast(enabled ? '云同步已开启' : '云同步已关闭，本地数据不受影响')
    if (enabled) void syncNow()
  }

  async function manualSync() {
    setSyncing(true)
    const success = await syncNow()
    setSyncing(false)
    if (success) toast('同步完成，本机与云端已核对')
    else toast(await getMeta('lastSyncError', '同步已排队或暂时不可用'), 'error')
  }

  async function logout() {
    const revoked = await revokeLogoutToken(form.apiUrl, form.token)
    await setMeta('syncSettings', { ...form, token: '', enabled: false })
    setPassword('')
    setAwaitingCode(false)
    setAwaitingApproval(false)
    toast(revoked ? '已退出云同步并撤销当前令牌，本地菜谱仍保留在这个账号空间' : '已退出本机；当前令牌会在联网后自动撤销', revoked ? 'success' : 'error')
  }

  if (!saved) return <p className="py-8 text-center text-sm text-muted">正在读取同步设置…</p>
  return (
    <div>
      <div className="flex items-start justify-between gap-4 rounded-2xl bg-wash/70 p-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-semibold">{form.token ? <Cloud className="size-5 shrink-0 text-primary" /> : <CloudOff className="size-5 shrink-0 text-muted" />}<span className="truncate">{form.token ? form.username || form.email : '尚未连接云账号'}</span></h3>
          {form.token && <p className="mt-1 truncate text-xs text-muted">{form.email}</p>}
          <p className="mt-1 text-xs text-muted">{form.token ? `${pendingCount} 条待同步 · ${lastSyncAt ? `上次同步 ${formatDate(lastSyncAt)}` : '尚未完成首次同步'}` : '登录后可在这台设备与其他设备间同步'}</p>
          {syncError && <p className="mt-2 text-xs leading-5 text-red-700" role="alert">{syncError}</p>}
        </div>
        {form.token && <button type="button" role="switch" aria-checked={form.enabled} aria-label="云同步开关" onClick={() => void toggle(!form.enabled)} className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition ${form.enabled ? 'bg-primary' : 'bg-line'}`}><span className={`absolute left-1 top-1 block size-6 rounded-full bg-surface shadow transition-transform ${form.enabled ? 'translate-x-6' : 'translate-x-0'}`} /></button>}
      </div>

      {!form.token && <div className="mt-5">
        <div className="mb-5 grid grid-cols-2 rounded-xl bg-wash p-1" role="tablist" aria-label="登录或注册">
          <button role="tab" aria-selected={mode !== 'register'} className={`min-h-11 cursor-pointer rounded-lg text-sm font-medium ${mode !== 'register' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => { setMode('login'); setAwaitingCode(false) }}>账号登录</button>
          <button role="tab" aria-selected={mode === 'register'} className={`min-h-11 cursor-pointer rounded-lg text-sm font-medium ${mode === 'register' ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`} onClick={() => setMode('register')}>创建账号</button>
        </div>
        {mode === 'forgot' ? <form onSubmit={(event) => { event.preventDefault(); void (forgotSent ? reset() : forgot()) }} className="space-y-3">
          <div><h3 className="font-display text-xl font-bold">找回密码</h3><p className="mt-1 text-xs leading-5 text-muted">通过注册邮箱接收 6 位验证码。重置后，所有旧登录状态都会失效。</p></div>
          <label className="block text-sm font-medium">注册邮箱<input className="field mt-1.5" type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required disabled={forgotSent} /></label>
          {forgotSent && <>
            <label className="block text-sm font-medium">邮箱验证码<input className="field mt-1.5 text-center font-mono text-2xl tracking-[0.35em]" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="[0-9]{6}" required autoFocus /></label>
            <label className="block text-sm font-medium">新密码<input className="field mt-1.5" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" title="7–15 位，同时包含英文字母和数字" required /></label>
          </>}
          <button type="submit" className="btn-primary w-full" disabled={busy || (forgotSent && code.length !== 6)}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <KeyRound className="size-4" />}{forgotSent ? '重置密码' : '发送重置验证码'}</button>
          {forgotSent && <button type="button" className="btn-secondary w-full" disabled={busy || resendIn > 0} onClick={() => void forgot()}>{resendIn > 0 ? `${resendIn} 秒后可重新发送` : '重新发送验证码'}</button>}
          <button type="button" className="min-h-11 w-full cursor-pointer text-sm text-primary" onClick={() => { setMode('login'); setForgotSent(false); setCode('') }}>返回账号登录</button>
        </form> : mode === 'login' ? <form onSubmit={(event) => { event.preventDefault(); void login() }} className="space-y-3">
          <label className="block text-sm font-medium">用户名或邮箱<input className="field mt-1.5" autoComplete="username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="用户名 / you@example.com" required /></label>
          <label className="block text-sm font-medium">密码<input className="field mt-1.5" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="7–15 位，包含字母和数字" minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" required /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Cloud className="size-4" />}登录并同步</button>
          <button type="button" className="min-h-11 w-full cursor-pointer text-sm text-primary" onClick={() => { setMode('forgot'); setForgotSent(false); setForm({ ...form, email: identifier.includes('@') ? identifier : form.email }) }}>忘记密码？</button>
        </form> : awaitingApproval ? <div className="rounded-2xl bg-wash p-5 text-center"><ShieldCheck className="mx-auto size-8 text-primary" /><h3 className="mt-3 font-display text-xl font-bold">注册申请已提交</h3><p className="mt-2 break-all text-sm text-muted">{form.username} · {form.email}</p><p className="mt-3 text-sm text-muted">管理员已能看到你的申请。审核通过前，账号无法登录；首次登录仍需邮箱验证。</p><button className="btn-secondary mt-4" onClick={() => setAwaitingApproval(false)}>修改申请信息</button></div> : awaitingCode ? <form onSubmit={(event) => { event.preventDefault(); void verify() }} className="space-y-4">
          <div className="rounded-xl bg-wash p-4 text-sm"><p className="font-semibold text-primary">验证码已发送</p><p className="mt-1 break-all text-xs text-muted">{form.email}</p><button type="button" className="mt-2 min-h-11 text-sm text-primary underline underline-offset-4" onClick={() => { setAwaitingCode(false); setCode('') }}>修改注册信息</button></div>
          <label className="block text-sm font-medium">6 位邮箱验证码<input className="field mt-1.5 text-center font-mono text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="[0-9]{6}" required autoFocus /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}验证并开启同步</button>
          <button type="button" className="btn-secondary w-full" disabled={busy || resendIn > 0} onClick={() => void register()}>{resendIn > 0 ? `${resendIn} 秒后可重新发送` : '重新发送验证码'}</button>
        </form> : <form onSubmit={(event) => { event.preventDefault(); void register() }} className="space-y-3">
          <label className="block text-sm font-medium">用户名<input className="field mt-1.5" autoComplete="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="2–24 位，支持中文" minLength={2} maxLength={24} required /></label>
          <label className="block text-sm font-medium">邮箱<input className="field mt-1.5" type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" required /></label>
          <label className="block text-sm font-medium">密码<input className="field mt-1.5" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="7–15 位，包含字母和数字" minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" title="密码须为 7–15 位，并同时包含英文字母和数字" required /></label>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <CirclePlus className="size-4" />}提交注册信息</button>
        </form>}
        <p className="mt-4 text-xs leading-5 text-muted">同步地址已自动配置。每个账号在这台设备上使用独立的数据空间，退出后仍保留本机内容。</p>
      </div>}

      {form.token && <div className="mt-5 space-y-5">
        <div className="flex flex-wrap gap-3"><button className="btn-secondary" onClick={() => void manualSync()} disabled={!form.enabled || syncing}>{syncing ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}立即同步</button><button className="btn-secondary text-red-700" onClick={() => void logout()}><LogOut className="size-4" />退出账号</button></div>
        <form className="border-t border-line pt-5" onSubmit={(event) => { event.preventDefault(); void updatePassword() }}>
          <h3 className="flex items-center gap-2 font-semibold"><KeyRound className="size-5 text-primary" />修改密码</h3><p className="mt-1 text-xs text-muted">需要验证当前密码；成功后其他设备会自动退出。</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <input className="field" type="password" autoComplete="current-password" aria-label="当前密码" placeholder="当前密码" value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} minLength={7} maxLength={15} required />
            <input className="field" type="password" autoComplete="new-password" aria-label="新密码" placeholder="新密码" value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} minLength={7} maxLength={15} pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,15}" required />
            <input className="field" type="password" autoComplete="new-password" aria-label="确认新密码" placeholder="再次输入新密码" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} minLength={7} maxLength={15} required />
          </div>
          <button className="btn-secondary mt-3" type="submit" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <KeyRound className="size-4" />}保存新密码</button>
        </form>
        {form.username === 'admin' && <form className="border-t border-line pt-5" onSubmit={(event) => { event.preventDefault(); void run(async () => { await configureSmtp(form.apiUrl, form.token, mailPassword); setMailPassword(''); toast('163 邮件服务已加密配置') }) }}>
          <label className="block text-sm font-medium">管理员邮件配置<span className="ml-2 text-xs font-normal text-muted">163 SMTP 授权码</span><input className="field mt-1.5" type="password" autoComplete="off" value={mailPassword} onChange={(event) => setMailPassword(event.target.value)} placeholder="仅管理员可见，不会写入 Git" required /></label>
          <div className="mt-3 flex flex-wrap gap-2"><button className="btn-secondary" type="submit" disabled={busy || !mailPassword}><Mail className="size-4" />加密保存发信配置</button><button className="btn-secondary" type="button" disabled={busy} onClick={() => void run(async () => { await testSmtp(form.apiUrl, form.token); toast(`测试验证码已发送至 ${form.email}`) })}><Upload className="size-4" />发送测试验证码</button></div>
        </form>}
      </div>}
    </div>
  )
}
