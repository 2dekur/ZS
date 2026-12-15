import React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { ChevronLeft, Minus, Square, X } from 'lucide-react'
import { canGoBackAtom, backAtom } from '../store/player'
import { useT } from '../i18n'
import { ZsLogo } from './ZsMix'
import { useXmas } from '../theme'
import noelIcon from '../../build/icon-noel.svg'

// The Zsound wordmark: Inter display weight, tight tracking, ZS blue gradient. Text stays sharp at any scale.
function Wordmark() {
  const xmas = useXmas()
  return (
    <span role="img" aria-label="Zsound" className="flex items-center gap-2">
      {/* The app icon in small: gradient Z glowing on a night tile (same design as build/icon.svg). */}
      {xmas ? <img src={noelIcon} alt="" className="w-[26px] h-[26px] -mx-0.5" /> : <span
        className="w-[22px] h-[22px] rounded-[7px] flex items-center justify-center"
        style={{ background: 'radial-gradient(circle at 20% 85%, #2a5bf0cc, transparent 70%), radial-gradient(circle at 90% 10%, #7a5cff99, transparent 65%), linear-gradient(135deg, #121a44, #05081a)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)' }}
      >
        <ZsLogo className="w-[13px] h-[13px] text-[#9cc4ff]" />
      </span>}
      <span className="wordmark text-[19px] font-bold leading-none">Zsound</span>
    </span>
  )
}

function WinBtn({ onClick, label, className = '', children }: { onClick: () => void; label: string; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`titlebar-no-drag w-11 h-10 flex items-center justify-center text-zs-muted hover:text-zs-text hover:bg-white/[0.06] transition-colors ${className}`}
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
          className="ml-3 w-7 h-7 rounded-full flex items-center justify-center text-zs-muted hover:text-zs-text hover:bg-white/[0.07] active:scale-95 transition disabled:opacity-30 disabled:pointer-events-none"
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
