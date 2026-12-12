import { LogLevel, WorkerMailer } from 'worker-mailer'

interface MailEnv {
  SMTP_USERNAME: string
  SMTP_PASSWORD?: string
  SMTP_HOST?: string
  DB: D1Database
  AUTH_SECRET: string
  RESEND_API_KEY?: string
  RESEND_FROM?: string
}

async function encryptionKey(secret: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

function encodeBytes(value: Uint8Array) {
  let binary = ''
  value.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary)
}

function decodeBytes(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

export async function encryptSmtpPassword(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(secret), new TextEncoder().encode(value))
  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv)
  combined.set(new Uint8Array(encrypted), iv.length)
  return encodeBytes(combined)
}

async function decryptSmtpPassword(value: string, secret: string) {
  const combined = decodeBytes(value)
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(0, 12) }, await encryptionKey(secret), combined.slice(12))
  return new TextDecoder().decode(decrypted)
}

export async function sendVerificationEmail(env: MailEnv, to: string, code: string, purpose: 'verify' | 'reset' = 'verify') {
  const action = purpose === 'reset' ? '重置密码' : '验证账号'
  const text = `你的 CookMate ${action}验证码是 ${code}，10 分钟内有效。如果这不是你的操作，请忽略此邮件。`
  const html = `<div style="max-width:480px;margin:auto;padding:32px;font-family:Arial,'Microsoft YaHei',sans-serif;color:#213c30"><h1 style="font-size:24px">CookMate 账号验证</h1><p>输入下面的验证码，完成${action}：</p><p style="margin:28px 0;font-size:34px;font-weight:bold;letter-spacing:8px;color:#245840">${code}</p><p style="font-size:14px;color:#68776f">验证码 10 分钟内有效。如果这不是你的操作，请忽略此邮件。</p></div>`
  if (env.RESEND_API_KEY) {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.RESEND_FROM || 'CookMate <onboarding@resend.dev>', to: [to], subject: `CookMate ${action}验证码`, text, html }),
    })
    if (!result.ok) throw new Error(`Resend 返回 ${result.status}`)
    return
  }
  if (!env.SMTP_USERNAME) throw new Error('邮件服务尚未配置')
  let password = env.SMTP_PASSWORD
  if (!password) {
    const setting = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('smtp_password').first<{ value: string }>()
    if (setting) password = await decryptSmtpPassword(setting.value, env.AUTH_SECRET)
  }
  if (!password) throw new Error('邮件服务尚未配置')
  await WorkerMailer.send({
    host: env.SMTP_HOST || 'smtp.163.com',
    port: 465,
    secure: true,
    startTls: false,
    authType: 'plain',
    credentials: { username: env.SMTP_USERNAME, password },
    logLevel: LogLevel.NONE,
    socketTimeoutMs: 10000,
    responseTimeoutMs: 10000,
  }, {
    from: { name: 'CookMate 私人菜谱本', email: env.SMTP_USERNAME },
    to,
    subject: `CookMate ${action}验证码`,
    text,
    html,
  })
}
