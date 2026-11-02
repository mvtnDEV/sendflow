'use client'
import { useEffect, useState } from 'react'

interface RetiroDia {
  dia: string
  retiros: { punto: string; pedidos: number; tiendas: string[] }[]
  total: number
}
interface DataRetiros {
  mes: string
  dias: RetiroDia[]
  porPunto: { punto: string; retiros: number; pedidos: number }[]
  totalRetiros: number
  totalPedidos: number
}

function getMesActual(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
function getMesLabel(mes: string): string {
  const [year, month] = mes.split('-')
  return new Date(parseInt(year), parseInt(month) - 1, 1).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })
}
function fmt(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL')}`
}
function fmtDia(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: 'short' })
}

export default function RetirosPage() {
  const [mes,     setMes]     = useState(getMesActual())
  const [valor,   setValor]   = useState('')
  const [data,    setData]    = useState<DataRetiros | null>(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState('')

  async function load() {
    setLoading(true); setError('')
    try {
      const res  = await fetch(`/api/retiros?mes=${mes}`)
      const json = await res.json()
      if (json.ok) setData(json.data)
      else setError(json.error ?? 'Error cargando retiros')
    } catch {
      setError('Error de conexión')
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const valorNum = Number(valor) || 0

  async function exportarExcel() {
    if (!data) return
    const XLSX = await import('xlsx')
    const resumen = [
      ['RETIROS', getMesLabel(data.mes), '', ''],
      ['Valor por retiro:', valorNum, '', ''],
      ['', '', '', ''],
      ['Punto de retiro', 'Retiros', 'Pedidos', 'Total'],
      ...data.porPunto.map(p => [p.punto, p.retiros, p.pedidos, p.retiros * valorNum]),
      ['', '', '', ''],
      ['TOTAL', data.totalRetiros, data.totalPedidos, data.totalRetiros * valorNum],
    ]
    const detalle = data.dias.flatMap(d =>
      d.retiros.map(r => ({
        'Fecha': d.dia,
        'Punto de retiro': r.punto,
        'Tiendas': r.tiendas.join(', '),
        'Pedidos': r.pedidos,
        'Valor': valorNum,
      })),
    )
    const wsResumen = XLSX.utils.aoa_to_sheet(resumen)
    wsResumen['!cols'] = [{ wch: 36 }, { wch: 12 }, { wch: 12 }, { wch: 14 }]
    const wsDetalle = XLSX.utils.json_to_sheet(detalle)
    wsDetalle['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 40 }, { wch: 10 }, { wch: 12 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen')
    XLSX.utils.book_append_sheet(wb, wsDetalle, 'Detalle')
    XLSX.writeFile(wb, `retiros_${data.mes}.xlsx`)
  }

  const th = { padding:'9px 14px', textAlign:'left' as const, fontSize:11, fontWeight:500, color:'#6B7280', borderBottom:'1px solid #E2E8F0', textTransform:'uppercase' as const, letterSpacing:'.04em' }
  const td = { padding:'10px 14px', borderBottom:'1px solid #F1F5F9', fontSize:13 }

  return (
    <div>
      <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:20, flexWrap:'wrap', gap:10 }}>
        <div>
          <h1 style={{ fontSize:20, fontWeight:500 }}>Retiros</h1>
          <p style={{ fontSize:13, color:'#6B7280', marginTop:3 }}>
            Un retiro = un punto de retiro distinto en un mismo día (las tiendas que comparten punto cuentan 1)
          </p>
        </div>
        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <input type="month" value={mes} onChange={e => setMes(e.target.value)}
            style={{ padding:'7px 12px', border:'1px solid #E2E8F0', borderRadius:8, fontSize:13, fontFamily:'inherit' }} />
          <input type="number" min="0" value={valor} onChange={e => setValor(e.target.value)} placeholder="Valor por retiro"
            style={{ padding:'7px 12px', border:'1px solid #E2E8F0', borderRadius:8, fontSize:13, fontFamily:'inherit', width:140 }} />
          <button onClick={load} disabled={loading}
            style={{ padding:'7px 14px', background:'#2563EB', color:'white', border:'none', borderRadius:8, fontSize:13, fontWeight:500, cursor:'pointer' }}>
            {loading ? '⏳ Cargando...' : '🔍 Buscar'}
          </button>
          {data && data.totalRetiros > 0 && (
            <button onClick={exportarExcel}
              style={{ padding:'7px 14px', background:'#16A34A', color:'white', border:'none', borderRadius:8, fontSize:13, fontWeight:500, cursor:'pointer' }}>
              ⬇ Excel
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ background:'#FFF1F2', border:'1px solid #FECDD3', color:'#9F1239', borderRadius:8, padding:'10px 14px', fontSize:13, marginBottom:16 }}>{error}</div>
      )}

      {data && (
        <>
          <div style={{ background:'#0B1628', borderRadius:12, padding:'16px 20px', marginBottom:20, display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:16 }}>
            <div>
              <div style={{ fontSize:11, color:'rgba(255,255,255,.4)', textTransform:'uppercase', letterSpacing:'.06em', marginBottom:4 }}>
                Retiros — {getMesLabel(data.mes)}
              </div>
              <div style={{ fontSize:32, fontWeight:700, color:'white' }}>{data.totalRetiros}</div>
              <div style={{ fontSize:12, color:'rgba(255,255,255,.5)', marginTop:4 }}>
                {valorNum > 0 ? `${data.totalRetiros} × ${fmt(valorNum)} = ${fmt(data.totalRetiros * valorNum)}` : 'Ingresa el valor por retiro para ver el total a pagar'}
              </div>
            </div>
            <div style={{ textAlign:'center' }}>
              <div style={{ fontSize:22, fontWeight:600, color:'#38BDF8' }}>{data.totalPedidos}</div>
              <div style={{ fontSize:11, color:'rgba(255,255,255,.4)' }}>Pedidos retirados</div>
            </div>
          </div>

          {data.totalRetiros === 0 ? (
            <div style={{ background:'white', border:'1px solid #E2E8F0', borderRadius:12, padding:48, textAlign:'center', color:'#6B7280', fontSize:13 }}>
              Sin retiros en este mes
            </div>
          ) : (
            <div style={{ display:'grid', gap:16, gridTemplateColumns:'repeat(auto-fit, minmax(340px, 1fr))', alignItems:'start' }}>
              <div style={{ background:'white', border:'1px solid #E2E8F0', borderRadius:12, overflow:'hidden' }}>
                <div style={{ padding:'12px 16px', fontWeight:500, fontSize:14, borderBottom:'1px solid #F1F5F9' }}>Por punto de retiro</div>
                <table style={{ width:'100%', borderCollapse:'collapse' }}>
                  <thead><tr style={{ background:'#F8FAFC' }}>
                    <th style={th}>Punto</th><th style={th}>Retiros</th><th style={th}>Pedidos</th>{valorNum > 0 && <th style={th}>Total</th>}
                  </tr></thead>
                  <tbody>
                    {data.porPunto.map(p => (
                      <tr key={p.punto}>
                        <td style={td}>{p.punto}</td>
                        <td style={{ ...td, fontWeight:600 }}>{p.retiros}</td>
                        <td style={{ ...td, color:'#6B7280' }}>{p.pedidos}</td>
                        {valorNum > 0 && <td style={{ ...td, color:'#16A34A', fontWeight:600 }}>{fmt(p.retiros * valorNum)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ background:'white', border:'1px solid #E2E8F0', borderRadius:12, overflow:'hidden' }}>
                <div style={{ padding:'12px 16px', fontWeight:500, fontSize:14, borderBottom:'1px solid #F1F5F9' }}>Por día</div>
                <table style={{ width:'100%', borderCollapse:'collapse' }}>
                  <thead><tr style={{ background:'#F8FAFC' }}>
                    <th style={th}>Día</th><th style={th}>Retiros</th><th style={th}>Puntos</th>
                  </tr></thead>
                  <tbody>
                    {data.dias.map(d => (
                      <tr key={d.dia}>
                        <td style={{ ...td, whiteSpace:'nowrap' }}>{fmtDia(d.dia)}</td>
                        <td style={{ ...td, fontWeight:600 }}>{d.total}</td>
                        <td style={{ ...td, fontSize:12, color:'#6B7280' }}>{d.retiros.map(r => `${r.punto} (${r.pedidos})`).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
