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
    <dialog
      open
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 p-4"
      style={{ background: 'rgba(0, 0, 0, 0.56)' }}
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="w-full max-w-md rounded-xl p-5 shadow-2xl"
        style={{ background: 'var(--raise)', border: '1px solid var(--line-2)' }}
      >
        <h3
          id="confirm-modal-title"
          className="text-[15px] font-semibold"
          style={{ color: 'var(--t1)' }}
        >
          {title}
        </h3>
        <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--t2)' }}>
          {description}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" className="df-btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className={`df-btn ${danger ? 'df-btn-danger' : 'df-btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}
