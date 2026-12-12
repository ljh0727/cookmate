import { LogLevel, WorkerMailer } from 'worker-mailer'

interface MailEnv {
  SMTP_USERNAME: string
  SMTP_PASSWORD: string
  SMTP_HOST?: string
  RESEND_API_KEY?: string
  RESEND_FROM?: string
}

export async function sendVerificationEmail(env: MailEnv, to: string, code: string) {
  const text = `你的 CookMate 验证码是 ${code}，10 分钟内有效。如果这不是你的操作，请忽略此邮件。`
  const html = `<div style="max-width:480px;margin:auto;padding:32px;font-family:Arial,'Microsoft YaHei',sans-serif;color:#213c30"><h1 style="font-size:24px">欢迎加入 CookMate</h1><p>输入下面的验证码，完成账号创建：</p><p style="margin:28px 0;font-size:34px;font-weight:bold;letter-spacing:8px;color:#245840">${code}</p><p style="font-size:14px;color:#68776f">验证码 10 分钟内有效。如果这不是你的操作，请忽略此邮件。</p></div>`
  if (env.RESEND_API_KEY) {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.RESEND_FROM || 'CookMate <onboarding@resend.dev>', to: [to], subject: 'CookMate 邮箱验证码', text, html }),
    })
    if (!result.ok) throw new Error(`Resend 返回 ${result.status}`)
    return
  }
  if (!env.SMTP_USERNAME || !env.SMTP_PASSWORD) throw new Error('邮件服务尚未配置')
  await WorkerMailer.send({
    host: env.SMTP_HOST || 'smtp.163.com',
    port: 587,
    secure: false,
    startTls: true,
    authType: 'plain',
    credentials: { username: env.SMTP_USERNAME, password: env.SMTP_PASSWORD },
    logLevel: LogLevel.NONE,
    socketTimeoutMs: 10000,
    responseTimeoutMs: 10000,
  }, {
    from: { name: 'CookMate 私人菜谱本', email: env.SMTP_USERNAME },
    to,
    subject: 'CookMate 邮箱验证码',
    text,
    html,
  })
}
