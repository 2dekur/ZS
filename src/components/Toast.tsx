import { useEffect } from 'react'
import { useAtom } from 'jotai'
import { toastAtom } from '../store/player'
import { useT } from '../i18n'

export default function Toast() {
  const [toast, setToast] = useAtom(toastAtom)
  const t = useT()

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.undo ? 7000 : 2200)
    return () => clearTimeout(timer)
  }, [toast, setToast])

  if (!toast) return null
  return (
    <div key={toast.id} className="fixed inset-x-0 mx-auto w-fit bottom-40 z-50 flex items-center rounded-full text-sm text-zs-text fade-in ctx-menu">
      <span role="status" className="px-4 py-2">{toast.msg}</span>
      {toast.undo && (
        <button type="button" onClick={() => { toast.undo?.(); setToast(null) }} className="mr-1 h-7 px-3 rounded-full font-semibold text-zs-accent-light hover:bg-white/10">
          {t('toast.undo')}
        </button>
      )}
    </div>
  )
}
