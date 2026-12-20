import { useEffect } from 'react'

interface ConfirmModalProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = '确认',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])

  if (!open) return null

  return (
    <>
      <button
        type="button"
        className="mask z-50 border-0 p-0"
        onClick={onCancel}
        aria-label="关闭确认弹窗"
      />
      <dialog
        open
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="modal-card m-0"
      >
        <h3 id="confirm-modal-title" className="text-[16px] font-semibold">
          {title}
        </h3>
        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--t2)]">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-pri'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  )
}
