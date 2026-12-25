'use client'
import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** QR kód vyrobený priamo v prehliadači: adresa hry neodchádza cudzej službe a funguje aj na slabej wifi. */
export default function Qr({ value, className }: { value: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    const n = qr.getModuleCount()
    let d = ''
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
    return { size: n, path: d }
  }, [value])
  return (
    <svg role="img" aria-label="QR kód na pripojenie do hry" viewBox={`-2 -2 ${size + 4} ${size + 4}`} shapeRendering="crispEdges" className={className}>
      <path d={path} fill="#1b1040" />
    </svg>
  )
}
