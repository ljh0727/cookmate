import { useEffect, useState } from 'react'
import { Check, Chrome, CloudOff, Download, Ellipsis, HardDrive, Plus, Share, ShieldCheck, Smartphone } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import noodles from '../noodles.webp'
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
    // The first visit also offers direct navigation to the editor and other tabs.
    void setMeta('guideSeen', true).catch(() => toast('引导状态保存失败，请检查浏览器存储', 'error'))
  }, [toast])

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
    navigate('/', { replace: params.has('first'), state: { guideCompleted: true } })
  }

  async function install() {
    if (!installPrompt) return
    setInstallPrompt(null)
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') {
      toast('CookMate 已添加到主屏幕')
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section className="hero-panel sm:!p-8">
        <img className="hero-dish max-sm:!top-4 max-sm:!h-28" src={noodles} alt="" width="1000" height="528" />
        <div className="relative sm:w-[56%]">
          <span className="page-kicker flex items-center gap-2"><Smartphone className="size-4" />安装指南</span>
          <h1 className="mt-3 font-display text-2xl font-black leading-tight sm:text-4xl">把菜谱本<br />装进口袋里</h1>
          <p className="mt-6 text-sm leading-6 text-muted sm:mt-3">添加到主屏幕，断网也能查看和记录菜谱。无需应用商店。</p>
          {params.has('first') && <button className="btn-primary mt-4 min-h-11" onClick={finish}>打开我的菜谱本</button>}
        </div>
      </section>
      <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
        {[{ icon: HardDrive, title: '本地保存', text: '数据留在设备中' }, { icon: CloudOff, title: '离线可用', text: '无网络也能烹饪' }, { icon: ShieldCheck, title: '隐私优先', text: '默认不上传内容' }].map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-line bg-surface p-3 text-center sm:p-5"><Icon className="mx-auto size-6 text-primary" strokeWidth={1.6} /><h2 className="mt-2 text-sm font-bold">{title}</h2><p className="mt-1 hidden text-xs text-muted sm:block">{text}</p></div>)}
      </div>

      <section className="mt-5 overflow-hidden shadow-card rounded-3xl border border-line bg-surface">
        <div className="grid grid-cols-2 border-b border-line" role="tablist" aria-label="选择手机系统">
          <button role="tab" aria-selected={platform === 'ios'} className={`min-h-14 cursor-pointer text-sm sm:text-base font-semibold transition ${platform === 'ios' ? 'bg-primary text-on-primary' : 'hover:bg-wash'}`} onClick={() => setPlatform('ios')}>iPhone · Safari</button>
          <button role="tab" aria-selected={platform === 'android'} className={`min-h-14 cursor-pointer text-sm sm:text-base font-semibold transition ${platform === 'android' ? 'bg-primary text-on-primary' : 'hover:bg-wash'}`} onClick={() => setPlatform('android')}>Android · Chrome</button>
        </div>
        <div className="p-5 sm:p-6">
          <h2 className="font-display text-xl font-bold sm:text-2xl">三步添加到主屏幕</h2>
          <ol className="mt-5 space-y-5">
            {(platform === 'ios' ? [
              { icon: Share, title: '打开 Safari 的分享菜单', text: '使用 Safari 打开本站，轻点浏览器底部的分享按钮。' },
              { icon: Plus, title: '找到“添加到主屏幕”', text: '在分享菜单中向下滑动，找到“添加到主屏幕”。' },
              { icon: Check, title: '轻点“添加”', text: '名称保持 CookMate，轻点右上角“添加”即可。' },
            ] : [
              { icon: Chrome, title: '使用 Chrome 打开本站', text: '首次打开需要联网，以便保存应用和页面资源。' },
              { icon: Ellipsis, title: '打开浏览器菜单', text: '轻点右上角的三个点，选择“添加到主屏幕”或“安装应用”。' },
              { icon: Download, title: '确认安装', text: '轻点“添加”或“安装”，之后就能从主屏幕直接打开。' },
            ]).map(({ icon: Icon, title, text }, index) => <li key={title} className="flex gap-3 sm:gap-4"><div className="relative grid size-10 sm:size-12 shrink-0 place-items-center rounded-2xl bg-wash text-primary"><Icon className="size-5" /><span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-primary text-[10px] font-bold text-on-primary">{index + 1}</span></div><div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-muted">{text}</p></div></li>)}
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
