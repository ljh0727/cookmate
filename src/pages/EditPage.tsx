import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Check, ClipboardList, ImagePlus, LoaderCircle, NotebookPen, Plus, Save, ShoppingBasket, Trash2, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { addCategory, addTag as addTagToLibrary, getDraft, getRecipe, listCategories, listTags, normalizeRecipeFields, saveDraft, saveRecipe } from '../db/repo'
import { compressImage } from '../lib/images'
import type { Recipe } from '../types'
import { useToast } from '../components/Toast'
import { RecipeWarning } from '../components/RecipeWarning'
import { ImagePreview } from '../components/ImagePreview'

function blankRecipe(id = 'new'): Recipe {
  return {
    id,
    title: '',
    ingredients: [{ name: '', amount: '' }],
    steps: [''],
    category: '',
    tags: [],
    note: '',
    images: [],
    thumbnails: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

export function EditPage() {
  const { id = 'new' } = useParams()
  return <RecipeEditor key={id} id={id} />
}

function RecipeEditor({ id }: { id: string }) {
  const isNew = id === 'new'
  const [recipe, setRecipe] = useState<Recipe>(() => blankRecipe(id))
  const [loading, setLoading] = useState(true)
  const [draftAt, setDraftAt] = useState<number>()
  const [processing, setProcessing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [customCategory, setCustomCategory] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [loadError, setLoadError] = useState('')
  const original = useRef<Recipe>()
  const pending = useRef<Recipe>()
  const categories = useLiveQuery(() => listCategories(), []) ?? []
  const tags = useLiveQuery(() => listTags(), []) ?? []
  const navigate = useNavigate()
  const toast = useToast()

  useEffect(() => {
    let active = true
    Promise.all([getDraft(id), isNew ? Promise.resolve(undefined) : getRecipe(id)]).then(([draft, saved]) => {
      if (!active) return
      if (!isNew && !saved && !draft) {
        setLoadError('这道菜谱不存在')
        return
      }
      const initial = draft?.recipe ?? saved ?? blankRecipe(id)
      original.current = initial
      setRecipe(initial)
      setDraftAt(draft?.updatedAt)
      setLoading(false)
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : '草稿读取失败')
    })
    return () => { active = false }
  }, [id, isNew])

  const flushDraft = useCallback(async () => {
    const draft = pending.current
    if (!draft) return
    pending.current = undefined
    try {
      await saveDraft(draft)
      setDraftAt(Date.now())
    } catch {
      pending.current ??= draft
      toast('草稿未能保存，请检查本机存储空间', 'error')
    }
  }, [toast])

  useEffect(() => {
    if (loading || saving || recipe === original.current) return
    pending.current = recipe
    const timer = window.setTimeout(flushDraft, 700)
    return () => window.clearTimeout(timer)
  }, [recipe, loading, saving, flushDraft])

  useEffect(() => {
    const onHide = () => {
      if (document.hidden) void flushDraft()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      void flushDraft()
    }
  }, [flushDraft])

  function update<K extends keyof Recipe>(key: K, value: Recipe[K]) {
    setRecipe((current) => ({ ...current, [key]: value }))
  }

  function updateIngredient(index: number, key: 'name' | 'amount', value: string) {
    update('ingredients', recipe.ingredients.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item))
  }

  function updateStep(index: number, value: string) {
    update('steps', recipe.steps.map((step, stepIndex) => stepIndex === index ? value : step))
  }

  function moveStep(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= recipe.steps.length) return
    const steps = [...recipe.steps]
    ;[steps[index], steps[target]] = [steps[target], steps[index]]
    update('steps', steps)
  }

  async function addImages(files: FileList | null) {
    if (!files?.length) return
    const remaining = 9 - recipe.images.length
    if (remaining <= 0) {
      toast('每道菜谱最多保存 9 张图片', 'error')
      return
    }
    const selected = Array.from(files).slice(0, remaining)
    if (selected.length < files.length) toast('最多 9 张图片，已只选择前几张', 'error')
    setProcessing(true)
    try {
      const compressed: Blob[] = []
      for (const file of selected) compressed.push(await compressImage(file))
      setRecipe((current) => ({ ...current, images: [...current.images, ...compressed] }))
    } catch (error) {
      toast(error instanceof Error ? error.message : '图片处理失败', 'error')
    } finally {
      setProcessing(false)
    }
  }

  function removeImage(index: number) {
    update('images', recipe.images.filter((_, itemIndex) => itemIndex !== index))
    update('thumbnails', recipe.thumbnails.filter((_, itemIndex) => itemIndex !== index))
  }

  function addTag(value: string) {
    const name = value.trim()
    if (!name || recipe.tags.includes(name)) return
    update('tags', [...recipe.tags, name])
    setTagInput('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!recipe.title.trim()) {
      toast('先给这道菜起个名字吧', 'error')
      return
    }
    if (saving || processing) return
    setSaving(true)
    try {
      await flushDraft()
      const category = recipe.category.trim()
      if (category && !categories.some((item) => item.name === category)) await addCategory(category)
      for (const name of recipe.tags) {
        if (!tags.some((item) => item.name === name)) await addTagToLibrary(name)
      }
      const saved = await saveRecipe(recipe)
      pending.current = undefined
      toast(saved.id !== id && saved.conflictOf ? '检测到其他设备更新，已保留双方内容并保存为冲突副本' : isNew ? '新菜谱已保存到本机' : '修改已保存')
      navigate(`/recipe/${saved.id}`, { replace: true })
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败，请重试', 'error')
      setSaving(false)
    }
  }

  if (loadError) return <div className="py-24 text-center"><h1 className="page-title">{loadError}</h1><Link to="/" className="btn-primary mt-6">返回首页</Link></div>
  if (loading) return <div className="py-24 text-center text-muted">正在准备编辑器…</div>

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link to={isNew ? '/' : `/recipe/${id}`} className="btn-secondary min-h-11 border-transparent bg-transparent pl-0 hover:bg-wash"><ArrowLeft className="size-5" />返回</Link>
        <div className="text-right">
          <p className="text-xs text-muted">{draftAt ? `草稿已自动保存 · ${new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(draftAt)}` : '编辑时自动保存草稿'}</p>
          <button type="submit" className="btn-primary mt-2 min-h-10 px-4 text-sm" disabled={saving || processing}>{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}保存菜谱</button>
        </div>
      </div>
      <header>
        <p className="page-kicker flex items-center gap-2"><NotebookPen className="size-4" />我的菜谱本</p>
        <h1 className="page-title">{isNew ? '记录新菜谱' : '编辑菜谱'}</h1>
      </header>

      <fieldset disabled={saving} className="min-w-0 space-y-6 pt-6">
        <section>
          <label htmlFor="recipe-title" className="section-label">菜谱名称 <span className="text-accent">必填</span></label>
          <input id="recipe-title" className="field h-14 font-display text-xl sm:text-2xl font-bold" value={recipe.title} onChange={(event) => update('title', event.target.value)} placeholder="比如：外婆的番茄炖牛腩" maxLength={80} required />
        </section>

        <section>
          <h2 className="section-label"><ImagePlus className="size-4" />成品与过程照片 <span className="ml-auto font-normal">{recipe.images.length} / 9</span></h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {recipe.images.map((image, index) => <ImagePreview key={`${image.size}-${index}`} image={image} title={recipe.title || '菜谱'} index={index} onRemove={() => removeImage(index)} />)}
            {recipe.images.length < 9 && <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-wash/50 text-primary transition hover:bg-wash ${processing ? 'pointer-events-none opacity-60' : ''}`}>
              {processing ? <LoaderCircle className="size-6 animate-spin" /> : <Plus className="size-7" />}
              <span className="text-xs font-medium">{processing ? '正在压缩…' : '选择或拍照'}</span>
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(event) => { void addImages(event.target.files); event.target.value = '' }} disabled={processing} />
            </label>}
          </div>
          <p className="mt-2 text-xs text-muted">图片仅在本机压缩，长边 1080px，列表自动生成缩略图。</p>
        </section>

        <section>
          <h2 className="section-label"><ShoppingBasket className="size-4" />食材与用量</h2>
          <div className="space-y-2">
            {recipe.ingredients.map((ingredient, index) => <div key={index} className="flex gap-2">
              <input className="field min-w-0 flex-1" value={ingredient.name} onChange={(event) => updateIngredient(index, 'name', event.target.value)} placeholder="食材，如：番茄" aria-label={`第 ${index + 1} 项食材名称`} />
              <input className="field w-24 min-w-0 sm:w-36" value={ingredient.amount} onChange={(event) => updateIngredient(index, 'amount', event.target.value)} placeholder="用量" aria-label={`第 ${index + 1} 项食材用量`} />
              <button type="button" className="icon-button" onClick={() => update('ingredients', recipe.ingredients.filter((_, itemIndex) => itemIndex !== index))} aria-label={`删除第 ${index + 1} 项食材`}><X className="size-4" /></button>
            </div>)}
          </div>
          <button type="button" className="btn-secondary mt-3 min-h-11 w-full border-dashed" onClick={() => update('ingredients', [...recipe.ingredients, { name: '', amount: '' }])}><Plus className="size-4" />添加食材</button>
        </section>

        <section>
          <h2 className="section-label"><ClipboardList className="size-4" />烹饪步骤</h2>
          <div className="space-y-3">
            {recipe.steps.map((step, index) => <div key={index} className="flex gap-3 rounded-2xl border border-line bg-surface p-3">
              <span className="mt-2 grid size-7 shrink-0 place-items-center rounded-full bg-wash font-display text-sm font-bold text-primary">{index + 1}</span>
              <textarea className="min-h-24 min-w-0 flex-1 resize-y bg-transparent py-2 outline-none placeholder:text-muted/70" value={step} onChange={(event) => updateStep(index, event.target.value)} placeholder="这一步要怎么做？" aria-label={`第 ${index + 1} 步`} />
              <div className="flex flex-col">
                <button type="button" className="icon-button size-9 min-h-9" disabled={index === 0} onClick={() => moveStep(index, -1)} aria-label={`上移第 ${index + 1} 步`}><ArrowUp className="size-4" /></button>
                <button type="button" className="icon-button size-9 min-h-9" disabled={index === recipe.steps.length - 1} onClick={() => moveStep(index, 1)} aria-label={`下移第 ${index + 1} 步`}><ArrowDown className="size-4" /></button>
                <button type="button" className="icon-button size-9 min-h-9" onClick={() => update('steps', recipe.steps.filter((_, stepIndex) => stepIndex !== index))} aria-label={`删除第 ${index + 1} 步`}><Trash2 className="size-4" /></button>
              </div>
            </div>)}
          </div>
          <button type="button" className="btn-secondary mt-3 min-h-11 w-full border-dashed" onClick={() => update('steps', [...recipe.steps, ''])}><Plus className="size-4" />添加步骤</button>
        </section>

        <section className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor="recipe-category" className="section-label">分类</label>
            <select id="recipe-category" className="field cursor-pointer" value={customCategory ? '__custom' : recipe.category} onChange={(event) => {
              if (event.target.value === '__custom') { setCustomCategory(true); update('category', '') }
              else { setCustomCategory(false); update('category', event.target.value) }
            }}>
              <option value="">未分类</option>
              {categories.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
              {!customCategory && recipe.category && !categories.some((item) => item.name === recipe.category) && <option value={recipe.category}>{recipe.category}</option>}
              <option value="__custom">＋ 自定义分类</option>
            </select>
            {customCategory && <input className="field mt-2" value={recipe.category} onChange={(event) => update('category', event.target.value)} placeholder="输入新分类名称" aria-label="自定义分类名称" />}
          </div>
          <div>
            <label htmlFor="recipe-tag" className="section-label">标签</label>
            <div className="flex gap-2"><input id="recipe-tag" className="field" value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addTag(tagInput) } }} placeholder="如：快手菜" /><button type="button" className="btn-secondary px-3" onClick={() => addTag(tagInput)} aria-label="添加自定义标签"><Plus className="size-5" /></button></div>
          </div>
        </section>
        <div className="flex flex-wrap gap-2">{tags.filter((tag) => !recipe.tags.includes(tag.name)).map((tag) => <button type="button" key={tag.id} className="chip min-h-9 max-w-full text-xs" onClick={() => addTag(tag.name)}>+ {tag.name}</button>)}{recipe.tags.map((tag) => <button type="button" key={tag} className="chip chip-active min-h-9 max-w-full text-xs" onClick={() => update('tags', recipe.tags.filter((item) => item !== tag))} aria-label={`移除标签 ${tag}`}><Check className="size-3.5" />{tag}<X className="size-3" /></button>)}</div>

        <section>
          <label htmlFor="recipe-note" className="section-label"><NotebookPen className="size-4" />厨房小记</label>
          <textarea id="recipe-note" className="field min-h-32 resize-y py-3" value={recipe.note} onChange={(event) => update('note', event.target.value)} placeholder="火候的诀窍、家人的口味，或这道菜背后的故事…" maxLength={5000} />
        </section>
      </fieldset>
      <RecipeWarning recipe={normalizeRecipeFields(recipe)} />
      <button type="submit" className="btn-primary mt-8 w-full" disabled={saving || processing}>{saving ? <LoaderCircle className="size-5 animate-spin" /> : <Save className="size-5" />}{isNew ? '保存这道新味道' : '保存修改'}</button>
    </form>
  )
}
