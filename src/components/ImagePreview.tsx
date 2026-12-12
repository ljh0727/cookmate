import { X } from 'lucide-react'
import { useObjectUrl } from '../hooks/useObjectUrl'

export function ImagePreview({ image, title, index, onRemove }: { image: Blob; title: string; index: number; onRemove: () => void }) {
  const url = useObjectUrl(image)
  return (
    <div className="group relative aspect-square overflow-hidden rounded-2xl bg-wash">
      {url && <img src={url} alt={`${title}，第 ${index + 1} 张`} className="size-full object-cover" />}
      <button type="button" className="icon-button absolute right-1 top-1 size-9 min-h-9 bg-ink/65 text-surface hover:bg-ink" onClick={onRemove} aria-label={`删除第 ${index + 1} 张图片`}><X className="size-4" /></button>
      {index === 0 && <span className="absolute bottom-2 left-2 rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-medium text-primary">封面</span>}
    </div>
  )
}
