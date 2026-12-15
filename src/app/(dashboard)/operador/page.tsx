'use client'
import { useEffect, useState } from 'react'

type Categoria = 'URBANO' | 'SABADO' | 'RURAL' | 'RURAL_SENBY'

interface Resumen {
  mes: string
  categorias: { categoria: Categoria; etiqueta: string; cantidad: number; tarifa: number; subtotal: number }[]
  total_pedidos: number
  neto: number
  iva: number
  total: number
  detalle: {
    id: string; orderNumber: string; customerName: string; comuna: string; tienda: string
    status: string; fecha: string; categoria: Categoria; etiqueta: string; tarifa: number
  }[]
}

const COLORES: Record<Categoria, { bg: string; text: string }> = {
  URBANO:      { bg: '#EFF6FF', text: '#1D4ED8' },
  SABADO:      { bg: '#FFFBEB', text: '#92400E' },
  RURAL:       { bg: '#F0FDF4', text: '#166534' },
  RURAL_SENBY: { bg: '#F5F3FF', text: '#5B21B6' },
}
const ESTADOS: Record<string, string> = { RECEIVED: 'En bodega', IN_TRANSIT: 'En ruta', DELIVERED: 'Entregado' }

function getMesActual(): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit' }).format(new Date())
  return p.slice(0, 7)
}
function getMesLabel(mes: string): string {
  const [y, m] = mes.split('-')
  return new Date(parseInt(y), parseInt(m) - 1, 1).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })
}
function fmt(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL')}`
}

const th = { padding: '9px 14px', textAlign: 'left' as const, fontSize: 11, fontWeight: 500, color: '#6B7280', borderBottom: '1px solid #E2E8F0', textTransform: 'uppercase' as const, letterSpacing: '.04em', whiteSpace: 'nowrap' as const }
const td = { padding: '10px 14px', borderBottom: '1px solid #F1F5F9', fontSize: 13 }

export default function OperadorPage() {
  const [mes, setMes] = useState(getMesActual())
  const [data, setData] = useState<Resumen | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState<Categoria | ''>('')

  async function load() {
    setLoading(true); setError('')
    try {
      const res = await fetch(`/api/operador?mes=${mes}`)
      const json = await res.json()
      if (json.ok) setData(json.data); else setError(json.error ?? 'Error al calcular')
    } catch { setError('No se pudo conectar') } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const detalle = data ? data.detalle.filter(d => !filtro || d.categoria === filtro) : []

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 500 }}>Operador</h1>
          <p style={{ fontSize: 13, color: '#6B7280', marginTop: 3 }}>
            Lo que debemos pagar a Envios Now: pedidos escaneados en bodega × tarifa — Neto + IVA (19%)
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="month" value={mes} onChange={e => setMes(e.target.value)}
            style={{ padding: '7px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} />
          <button onClick={load} disabled={loading}
            style={{ padding: '7px 14px', background: '#2563EB', color: 'white', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
            {loading ? '⏳ Calculando...' : '🔍 Buscar'}
          </button>
        </div>
      </div>

      <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: 12, padding: '12px 16px', marginBottom: 16, fontSize: 12, color: '#6B7280', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
        <span><strong style={{ color: COLORES.RURAL.text }}>Rural:</strong> Paine, Pirque, Til Til, Melipilla, Peñaflor, Isla de Maipo, Lampa, Colina, Padre Hurtado (también en sábado)</span>
        <span><strong style={{ color: COLORES.SABADO.text }}>Sábados:</strong> urbanos escaneados en sábado</span>
        <span><strong style={{ color: COLORES.URBANO.text }}>Urbano:</strong> el resto. Las incidencias no se pagan.</span>
      </div>

      {error && <div style={{ background: '#FEF2F2', color: '#B91C1C', padding: 12, borderRadius: 8, fontSize: 13, marginBottom: 16 }}>{error}</div>}

      {data && (
        <>
          <div style={{ background: '#0B1628', borderRadius: 12, padding: '16px 20px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
            <div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,.4)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
                Total a pagar (c/IVA) — {getMesLabel(data.mes)}
              </div>
              <div style={{ fontSize: 32, fontWeight: 700, color: 'white' }}>{fmt(data.total)}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,.5)', marginTop: 4 }}>Neto: {fmt(data.neto)} · IVA: {fmt(data.iva)}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 22, fontWeight: 600, color: '#38BDF8' }}>{data.total_pedidos}</div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,.4)' }}>Pedidos</div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            {data.categorias.map(c => (
              <button key={c.categoria} onClick={() => setFiltro(filtro === c.categoria ? '' : c.categoria)}
                style={{ textAlign: 'left', padding: '12px 16px', borderRadius: 10, background: COLORES[c.categoria].bg, minWidth: 190,
                  border: filtro === c.categoria ? `2px solid ${COLORES[c.categoria].text}` : '2px solid transparent', cursor: 'pointer', fontFamily: 'inherit' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: COLORES[c.categoria].text }}>{c.etiqueta}</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORES[c.categoria].text }}>{c.cantidad} pedidos</div>
                <div style={{ fontSize: 11, color: COLORES[c.categoria].text, opacity: .75 }}>{fmt(c.tarifa)} c/u = {fmt(c.subtotal)}</div>
              </button>
            ))}
          </div>

          <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC' }}>
                    {['Pedido', 'Cliente', 'Comuna', 'Tienda', 'Escaneado', 'Estado', 'Categoría', 'Neto'].map(h => <th key={h} style={th}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {detalle.length === 0 ? (
                    <tr><td colSpan={8} style={{ ...td, textAlign: 'center', color: '#9CA3AF', padding: 32 }}>Sin pedidos en este mes</td></tr>
                  ) : detalle.map((d, i) => (
                    <tr key={d.id} style={{ background: i % 2 === 0 ? 'white' : '#FAFAFA' }}>
                      <td style={{ ...td, fontWeight: 500, color: '#1D4ED8', fontFamily: 'monospace' }}>{d.orderNumber}</td>
                      <td style={td}>{d.customerName}</td>
                      <td style={{ ...td, color: '#6B7280' }}>{d.comuna}</td>
                      <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>{d.tienda}</td>
                      <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>
                        {new Date(d.fecha).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', weekday: 'short', day: '2-digit', month: 'short' })}
                      </td>
                      <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>{ESTADOS[d.status] ?? d.status}</td>
                      <td style={td}>
                        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, fontWeight: 500, background: COLORES[d.categoria].bg, color: COLORES[d.categoria].text }}>{d.etiqueta}</span>
                      </td>
                      <td style={{ ...td, fontWeight: 600 }}>{fmt(d.tarifa)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
