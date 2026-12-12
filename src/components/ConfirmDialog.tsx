import { useEffect, useRef } from 'react'
import { CircleAlert, X } from 'lucide-react'

interface Props {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ open, title, description, confirmLabel = '确认删除', onConfirm, onCancel }: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    confirmRef.current?.focus()
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open, onCancel])
  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel()
    }}>
      <section className="w-full max-w-sm rounded-2xl bg-surface p-6 shadow-float" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description">
        <div className="flex items-start justify-between">
          <span className="rounded-full bg-red-50 p-2 text-red-700"><CircleAlert className="size-6" /></span>
          <button className="icon-button -mr-2 -mt-2" onClick={onCancel} aria-label="关闭对话框"><X className="size-5" /></button>
        </div>
        <h2 id="confirm-title" className="mt-4 font-display text-2xl font-bold">{title}</h2>
        <p id="confirm-description" className="mt-2 text-sm text-muted">{description}</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button className="btn-secondary" onClick={onCancel}>再想想</button>
          <button ref={confirmRef} className="btn-primary bg-red-700 text-red-50 hover:bg-red-800" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  )
}
