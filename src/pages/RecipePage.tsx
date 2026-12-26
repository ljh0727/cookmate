import { useState } from 'react'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock3, Pencil, ShoppingBasket, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { copyDefaultRecipe, deleteRecipe, getRecipe } from '../db/repo'
import { formatDate } from '../lib/utils'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { RecipeWarning } from '../components/RecipeWarning'
import { RecipeSketch } from '../components/RecipeSketch'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useToast } from '../components/Toast'

function Gallery({ images, title, category }: { images: Blob[]; title: string; category: string }) {
  const [selected, setCurrent] = useState(0)
  const current = Math.min(selected, Math.max(0, images.length - 1))
  const url = useObjectUrl(images[current])
  if (!images.length) {
    return <div className="flex h-36 items-center justify-center rounded-2xl bg-wash sm:h-44"><RecipeSketch category={category} className="w-40 text-primary/80" /></div>
  }
  return (
    <div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink sm:aspect-[16/11]">
        {url && <img src={url} alt={`${title}，第 ${current + 1} 张图片`} className="size-full object-contain" />}
        {images.length > 1 && <>
          <button className="icon-button absolute left-3 top-1/2 -translate-y-1/2 bg-surface/90 shadow-sm hover:bg-surface" onClick={() => setCurrent((current - 1 + images.length) % images.length)} aria-label="上一张图片"><ChevronLeft className="size-5" /></button>
          <button className="icon-button absolute right-3 top-1/2 -translate-y-1/2 bg-surface/90 shadow-sm hover:bg-surface" onClick={() => setCurrent((current + 1) % images.length)} aria-label="下一张图片"><ChevronRight className="size-5" /></button>
          <span className="absolute bottom-3 right-3 rounded-full bg-ink/70 px-3 py-1 text-xs text-surface">{current + 1} / {images.length}</span>
        </>}
      </div>
      {images.length > 1 && <div className="mt-2 flex flex-wrap justify-center" aria-label="选择图片">{images.map((_, index) => <button key={index} className={`grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-full`} onClick={() => setCurrent(index)} aria-label={`查看第 ${index + 1} 张图片`} aria-current={index === current}><span className={`size-2 rounded-full transition ${index === current ? 'scale-125 bg-primary' : 'bg-line'}`} /></button>)}</div>}
    </div>
  )
}

export function RecipePage() {
  const { id = '' } = useParams()
  const recipe = useLiveQuery(() => getRecipe(id).then((value) => value ?? null), [id])
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [copying, setCopying] = useState(false)
  const navigate = useNavigate()
  const toast = useToast()

  if (recipe === undefined) return <div className="py-24 text-center text-muted">正在翻开菜谱…</div>
  if (recipe === null) return <div className="py-24 text-center"><h1 className="font-display text-3xl font-bold">这道菜谱不存在</h1><Link to="/" className="btn-primary mt-6">返回首页</Link></div>

  function toggleIngredient(index: number) {
    setChecked((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  async function editDefault() {
    if (!recipe) return
    setCopying(true)
    try {
      const copy = await copyDefaultRecipe(recipe)
      toast('已创建个人版本，原默认菜谱已对你隐藏')
      navigate(`/edit/${copy.id}`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '创建个人版本失败', 'error')
      setCopying(false)
    }
  }

  async function remove() {
    await deleteRecipe(id)
    toast(recipe?.isDefault ? '已隐藏默认菜谱，可在设置中恢复' : '菜谱已删除')
    navigate('/')
  }

  return (
    <article className="mx-auto max-w-4xl">
      <div className="mb-5 flex items-center justify-between">
        <Link to="/" className="btn-secondary min-h-11 border-transparent bg-transparent pl-0 hover:bg-wash"><ArrowLeft className="size-5" />返回</Link>
        <div className="flex gap-2">
          {recipe.isDefault ? <button className="btn-secondary min-h-11" disabled={copying} onClick={() => void editDefault()}><Pencil className="size-4" />{copying ? '创建中…' : '编辑'}</button> : <Link to={`/edit/${id}`} className="btn-secondary min-h-11"><Pencil className="size-4" />编辑</Link>}
          <button className="icon-button border border-line bg-surface text-red-700 hover:bg-red-50" onClick={() => setConfirming(true)} aria-label={recipe.isDefault ? '删除默认菜谱' : '删除菜谱'}><Trash2 className="size-5" /></button>
        </div>
      </div>
      <Gallery key={id} category={recipe.category} images={recipe.images} title={recipe.title} />
      <header className="mt-7 border-b border-line pb-6">
        <div className="flex flex-wrap gap-2">{recipe.isDefault && <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-on-primary">默认菜谱</span>}{recipe.category && <span className="rounded-full bg-wash px-3 py-1 text-xs font-semibold text-primary">{recipe.category}</span>}{recipe.tags.map((tag) => <span key={tag} className="rounded-full border border-line px-3 py-1 text-xs text-muted">#{tag}</span>)}</div>
        <h1 className="mt-4 font-display text-3xl font-black leading-tight sm:text-4xl">{recipe.title}</h1>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Clock3 className="size-4" />更新于 {formatDate(recipe.updatedAt)}</p>
      </header>
      {!recipe.isDefault && <RecipeWarning recipe={recipe} />}
      <div className="mt-7 grid items-start gap-7 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-10">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold"><ShoppingBasket className="size-5 text-primary" />食材清单</h2>
          <p className="mt-1 text-xs text-muted">点一下，标记已经备好的食材</p>
          <ul className="mt-4 divide-y divide-line">
            {recipe.ingredients.map((ingredient, index) => (
              <li key={`${ingredient.name}-${index}`}>
                <button className="flex min-h-14 w-full cursor-pointer items-center gap-3 text-left" onClick={() => toggleIngredient(index)} aria-pressed={checked.has(index)}>
                  <span className={`grid size-6 shrink-0 place-items-center rounded-md border transition ${checked.has(index) ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface'}`}>{checked.has(index) && <Check className="size-4" />}</span>
                  <span className={`flex-1 ${checked.has(index) ? 'text-muted line-through' : ''}`}>{ingredient.name}</span>
                  <span className="max-w-[45%] text-right text-sm text-muted">{ingredient.amount}</span>
                </button>
              </li>
            ))}
          </ul>
          {!recipe.ingredients.length && <p className="mt-4 text-sm text-muted">没有记录食材。</p>}
        </section>
        <section>
          <h2 className="font-display text-2xl font-bold">烹饪步骤</h2>
          <ol className="mt-5 space-y-6">
            {recipe.steps.map((step, index) => <li key={index} className="flex gap-4"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-bold text-on-primary">{index + 1}</span><p className="recipe-prose flex-1 pt-0.5 leading-7">{step}</p></li>)}
          </ol>
          {!recipe.steps.length && <p className="mt-4 text-sm text-muted">没有记录步骤。</p>}
        </section>
      </div>
      {recipe.note && <section className="mt-10 rounded-2xl border border-line bg-wash/60 p-5"><h2 className="font-display text-xl font-bold">厨房小记</h2><p className="recipe-prose mt-2 text-sm leading-7 text-muted">{recipe.note}</p></section>}
      <ConfirmDialog open={confirming} title={`删除“${recipe.title}”？`} description={recipe.isDefault ? '只会从你的账号中隐藏这道默认菜谱，不会影响其他用户。你可以在设置中恢复默认菜谱。' : '删除后将不再出现在菜谱本中。若已开启云同步，这次删除也会同步到其他设备。'} onCancel={() => setConfirming(false)} onConfirm={remove} />
    </article>
  )
}
