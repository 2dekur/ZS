import React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { ChevronLeft, Minus, Square, X } from 'lucide-react'
import { canGoBackAtom, backAtom } from '../store/player'
import { useT } from '../i18n'

// The Zsound wordmark: Inter display weight, tight tracking, ZS blue gradient. Text stays sharp at any scale.
function Wordmark() {
  return (
    <span role="img" aria-label="Zsound" className="wordmark text-[19px] font-bold leading-none">Zsound</span>
  )
}

function WinBtn({ onClick, label, className = '', children }: { onClick: () => void; label: string; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`titlebar-no-drag w-11 h-10 flex items-center justify-center text-zs-muted hover:text-zs-accent-light hover:bg-white/[0.06] transition-colors ${className}`}
    >
      {children}
    </button>
  )
}

export default function Titlebar() {
  const canGoBack = useAtomValue(canGoBackAtom)
  const back = useSetAtom(backAtom)
  const t = useT()
  return (
    <div className="titlebar-drag flex items-center h-11 flex-shrink-0 select-none">
      <div className="titlebar-no-drag flex items-center gap-2 pl-5">
        <Wordmark />
        <button
          type="button"
          title={t('nav.back')}
          aria-label={t('nav.back')}
          disabled={!canGoBack}
          onClick={() => back()}
          className="ml-3 w-7 h-7 rounded-full flex items-center justify-center text-zs-text hover:bg-white/10 disabled:opacity-30"
          style={{ background: 'var(--glass-strong)' }}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 titlebar-drag" />
      <div className="flex items-center">
        <WinBtn label="Minimize" onClick={() => window.zsound.minimize()}><Minus className="w-4 h-4" /></WinBtn>
        <WinBtn label="Maximize" onClick={() => window.zsound.maximize()}><Square className="w-3.5 h-3.5" /></WinBtn>
        <WinBtn label="Close" onClick={() => window.zsound.close()} className="hover:!bg-[#c42b1c] hover:!text-white"><X className="w-4 h-4" /></WinBtn>
      </div>
    </div>
  )
}
