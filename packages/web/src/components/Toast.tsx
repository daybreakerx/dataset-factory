export interface ToastItem {
  id: number
  kind: 'info' | 'ok' | 'bad'
  message: string
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[]
  onDismiss: (id: number) => void
}) {
  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-none fixed bottom-7 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onDismiss(t.id)}
          className="toast-pill pointer-events-auto flex items-center gap-2"
        >
          {t.kind === 'bad' && <span className="dot" style={{ color: 'var(--bad)' }} />}
          <span>{t.message}</span>
        </button>
      ))}
    </div>
  )
}
