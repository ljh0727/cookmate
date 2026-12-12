import { useEffect, useState } from 'react'
import { Check, Chrome, CloudOff, Download, Ellipsis, HardDrive, Plus, Share, ShieldCheck, Smartphone } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { setMeta } from '../db/repo'
import { useToast } from '../components/Toast'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function GuidePage() {
  const [platform, setPlatform] = useState<'ios' | 'android'>(() => /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'android')
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', capture)
    return () => window.removeEventListener('beforeinstallprompt', capture)
  }, [])

  async function finish() {
    await setMeta('guideSeen', true)
    navigate('/', { state: { guideCompleted: true } })
  }

  async function install() {
    if (!installPrompt) return
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') {
      toast('CookMate 已添加到主屏幕')
      setInstallPrompt(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="text-center sm:text-left">
        <span className="inline-flex items-center gap-2 rounded-full bg-wash px-3 py-1.5 text-xs font-semibold text-primary"><Smartphone className="size-4" />像 App 一样，随时打开</span>
        <h1 className="mt-5 font-display text-4xl font-black leading-tight sm:text-5xl">你的厨房手册，<br className="sm:hidden" />装进口袋里。</h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-muted sm:mx-0 sm:text-base">CookMate 无需应用商店。添加到主屏幕后，即使地铁里、厨房中没有网络，也能查看和记录菜谱。</p>
      </div>
      <div className="mt-8 grid grid-cols-3 gap-3">
        {[{ icon: HardDrive, title: '本地保存', text: '数据留在设备中' }, { icon: CloudOff, title: '离线可用', text: '无网络也能烹饪' }, { icon: ShieldCheck, title: '隐私优先', text: '默认不上传内容' }].map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-line bg-surface p-3 text-center sm:p-5"><Icon className="mx-auto size-6 text-primary" strokeWidth={1.6} /><h2 className="mt-2 text-sm font-bold">{title}</h2><p className="mt-1 hidden text-xs text-muted sm:block">{text}</p></div>)}
      </div>

      <section className="mt-8 overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="grid grid-cols-2 border-b border-line" role="tablist" aria-label="选择手机系统">
          <button role="tab" aria-selected={platform === 'ios'} className={`min-h-14 cursor-pointer font-semibold transition ${platform === 'ios' ? 'bg-primary text-surface' : 'hover:bg-wash'}`} onClick={() => setPlatform('ios')}>iPhone · Safari</button>
          <button role="tab" aria-selected={platform === 'android'} className={`min-h-14 cursor-pointer font-semibold transition ${platform === 'android' ? 'bg-primary text-surface' : 'hover:bg-wash'}`} onClick={() => setPlatform('android')}>Android · Chrome</button>
        </div>
        <div className="p-5 sm:p-8">
          <h2 className="font-display text-2xl font-bold">三步添加到主屏幕</h2>
          <ol className="mt-6 space-y-6">
            {(platform === 'ios' ? [
              { icon: Share, title: '打开 Safari 的分享菜单', text: '使用 Safari 打开本站，轻点浏览器底部的分享按钮。' },
              { icon: Plus, title: '找到“添加到主屏幕”', text: '在分享菜单中向下滑动，找到“添加到主屏幕”。' },
              { icon: Check, title: '轻点“添加”', text: '名称保持 CookMate，轻点右上角“添加”即可。' },
            ] : [
              { icon: Chrome, title: '使用 Chrome 打开本站', text: '首次打开需要联网，以便保存应用和页面资源。' },
              { icon: Ellipsis, title: '打开浏览器菜单', text: '轻点右上角的三个点，选择“添加到主屏幕”或“安装应用”。' },
              { icon: Download, title: '确认安装', text: '轻点“添加”或“安装”，之后就能从主屏幕直接打开。' },
            ]).map(({ icon: Icon, title, text }, index) => <li key={title} className="flex gap-4"><div className="relative grid size-12 shrink-0 place-items-center rounded-2xl bg-wash text-primary"><Icon className="size-5" /><span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-primary text-[10px] font-bold text-surface">{index + 1}</span></div><div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-muted">{text}</p></div></li>)}
          </ol>
          {platform === 'android' && installPrompt && <button className="btn-primary mt-7 w-full" onClick={install}><Download className="size-5" />直接安装 CookMate</button>}
        </div>
      </section>
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {!params.has('first') && <button className="btn-secondary" onClick={() => navigate(-1)}>返回</button>}
        <button className="btn-primary" onClick={finish}><Check className="size-5" />知道了，打开我的菜谱本</button>
      </div>
    </div>
  )
}
