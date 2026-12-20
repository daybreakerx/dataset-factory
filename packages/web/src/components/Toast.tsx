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
    <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex flex-col gap-2">
      {toasts.map((t) => {
        const borderColor =
          t.kind === 'ok' ? 'var(--ok)' : t.kind === 'bad' ? 'var(--bad)' : 'var(--acc)'
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-[13px] shadow-lg"
            style={{
              background: 'var(--raise)',
              border: `1px solid ${borderColor}`,
              color: 'var(--t1)',
            }}
          >
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-xs opacity-60 hover:opacity-100"
              aria-label="关闭通知"
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}
