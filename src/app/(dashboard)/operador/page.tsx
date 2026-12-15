'use client'
import { useEffect, useState } from 'react'
import { conciliarConNow, type FilaNow } from '@/lib/services/operador.service'

type Categoria = 'URBANO' | 'SABADO' | 'RURAL' | 'RURAL_SENBY'

interface Resumen {
  mes: string
  categorias: { categoria: Categoria; etiqueta: string; cantidad: number; tarifa: number; subtotal: number }[]
  total_pedidos: number
  neto: number
  iva: number
  total: number
  detalle: {
    id: string; orderNumber: string; externalId: string | null; customerName: string; comuna: string; tienda: string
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
  const [filasNow, setFilasNow] = useState<FilaNow[] | null>(null)
  const [archivoNow, setArchivoNow] = useState('')
  const [errorNow, setErrorNow] = useState('')

  async function cargarExcelNow(file: File) {
    setErrorNow('')
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer())
      const nombre = wb.SheetNames.find(n => {
        const h = (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 })[0] ?? []) as unknown[]
        return h.includes('ID EXTERNO') && h.includes('CÓDIGO')
      })
      if (!nombre) throw new Error("No encontré una hoja con las columnas 'CÓDIGO' e 'ID EXTERNO'")
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[nombre], { raw: false })
      setFilasNow(rows.map(r => ({
        codigo: String(r['CÓDIGO'] ?? ''), idExterno: String(r['ID EXTERNO'] ?? ''),
        precio: Number(String(r['OBSERVACIONES'] ?? '').replace(/\D/g, '')) || 0,
        comuna: String(r['COMUNA'] ?? ''), fecha: String(r['FECHA'] ?? ''),
      })))
      setArchivoNow(file.name)
    } catch (e: any) { setFilasNow(null); setErrorNow(e.message ?? 'No se pudo leer el Excel') }
  }

  const conc = data && filasNow ? (() => {
    const r = conciliarConNow(data.detalle, filasNow)
    const ids = new Set(r.soloSendflowIds)
    const soloSf = data.detalle.filter(d => ids.has(d.id))
    return {
      soloSf, soloNow: r.soloNow, coinciden: r.coinciden,
      netoSf: soloSf.reduce((a, d) => a + d.tarifa, 0),
      netoNow: filasNow.reduce((a, f) => a + f.precio, 0),
      netoSoloNow: r.soloNow.reduce((a, f) => a + f.precio, 0),
    }
  })() : null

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
        <span><strong style={{ color: COLORES.RURAL.text }}>Rural:</strong> Paine, Pirque, Til Til, Melipilla, Peñaflor, Isla de Maipo, Lampa, Colina, Padre Hurtado, San José de Maipo, Buin (también en sábado)</span>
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

          <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: 12, padding: '14px 16px', marginTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Comparar con el Excel de Now</div>
                <div style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>
                  Sube el Excel que te envió el operador y te muestro qué pedidos cuenta SendFlow que Now no cobró, y al revés.
                </div>
              </div>
              <label style={{ padding: '7px 14px', background: '#0B1628', color: 'white', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                ⬆ {archivoNow ? 'Cambiar Excel' : 'Subir Excel de Now'}
                <input type="file" accept=".xlsx,.xls" style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; if (f) cargarExcelNow(f); e.target.value = '' }} />
              </label>
            </div>
            {errorNow && <div style={{ background: '#FEF2F2', color: '#B91C1C', padding: 10, borderRadius: 8, fontSize: 13, marginTop: 10 }}>{errorNow}</div>}

            {conc && filasNow && (
              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                  {[
                    { t: 'Now cobró', v: `${filasNow.length} pedidos`, s: `neto ${fmt(conc.netoNow)}`, bg: '#F8FAFC', c: '#0B1628' },
                    { t: 'SendFlow cuenta', v: `${data.total_pedidos} pedidos`, s: `neto ${fmt(data.neto)}`, bg: '#F8FAFC', c: '#0B1628' },
                    { t: 'Calzan', v: `${conc.coinciden}`, s: archivoNow, bg: '#F0FDF4', c: '#166534' },
                    { t: 'Solo en SendFlow', v: `${conc.soloSf.length} pedidos`, s: `${fmt(conc.netoSf)} de más`, bg: '#FFFBEB', c: '#92400E' },
                    { t: 'Solo en Now', v: `${conc.soloNow.length} pedidos`, s: `${fmt(conc.netoSoloNow)} que SendFlow no tiene`, bg: '#EFF6FF', c: '#1D4ED8' },
                  ].map(k => (
                    <div key={k.t} style={{ background: k.bg, borderRadius: 10, padding: '10px 14px', minWidth: 170 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: k.c }}>{k.t}</div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: k.c }}>{k.v}</div>
                      <div style={{ fontSize: 11, color: k.c, opacity: .75 }}>{k.s}</div>
                    </div>
                  ))}
                </div>

                <div style={{ fontSize: 12, fontWeight: 600, color: '#92400E', marginBottom: 6 }}>SendFlow los cuenta, Now no los cobró</div>
                <div style={{ overflowX: 'auto', maxHeight: 340, border: '1px solid #E2E8F0', borderRadius: 8, marginBottom: 14 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
                    <thead><tr style={{ background: '#F8FAFC' }}>{['Pedido', 'Tienda', 'Comuna', 'Escaneado', 'Estado', 'Neto'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>
                      {conc.soloSf.length === 0 ? (
                        <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: '#9CA3AF' }}>Ninguno</td></tr>
                      ) : conc.soloSf.map(d => (
                        <tr key={d.id}>
                          <td style={{ ...td, fontFamily: 'monospace', color: '#1D4ED8' }}>{d.orderNumber}</td>
                          <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>{d.tienda}</td>
                          <td style={{ ...td, color: '#6B7280' }}>{d.comuna}</td>
                          <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>{new Date(d.fecha).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', weekday: 'short', day: '2-digit', month: 'short' })}</td>
                          <td style={{ ...td, fontSize: 12, color: '#6B7280' }}>{ESTADOS[d.status] ?? d.status}</td>
                          <td style={{ ...td, fontWeight: 600 }}>{fmt(d.tarifa)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ fontSize: 12, fontWeight: 600, color: '#1D4ED8', marginBottom: 6 }}>Now los cobró, SendFlow no los tiene</div>
                <div style={{ overflowX: 'auto', maxHeight: 280, border: '1px solid #E2E8F0', borderRadius: 8 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
                    <thead><tr style={{ background: '#F8FAFC' }}>{['Código Now', 'ID externo', 'Fecha', 'Comuna', 'Neto'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>
                      {conc.soloNow.length === 0 ? (
                        <tr><td colSpan={5} style={{ ...td, textAlign: 'center', color: '#9CA3AF' }}>Ninguno</td></tr>
                      ) : conc.soloNow.map((f, i) => (
                        <tr key={f.codigo + i}>
                          <td style={{ ...td, fontFamily: 'monospace' }}>{f.codigo}</td>
                          <td style={{ ...td, color: '#6B7280' }}>{f.idExterno || '—'}</td>
                          <td style={{ ...td, color: '#6B7280' }}>{f.fecha}</td>
                          <td style={{ ...td, color: '#6B7280' }}>{f.comuna}</td>
                          <td style={{ ...td, fontWeight: 600 }}>{fmt(f.precio)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
