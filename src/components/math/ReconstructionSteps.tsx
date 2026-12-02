import type { ReconstructionOutcome } from '../../types/measurement'
import { fmt, fmtSeconds } from '../../utils/format'

/** The intermediate values behind one reconstruction, as returned by the algorithms. */
export function ReconstructionSteps({ outcome }: { outcome: Extract<ReconstructionOutcome, { ok: true }> }) {
  const d = outcome.detail
  if (d.method === 'lagrange') {
    return (
      <table className="num w-full text-sm">
        <thead className="text-left text-muted">
          <tr>
            <th className="font-sans font-semibold">i</th>
            <th className="text-right font-sans font-semibold">x<sub>i</sub> (s)</th>
            <th className="text-right font-sans font-semibold">y<sub>i</sub> (ms)</th>
            <th className="text-right font-sans font-semibold">L<sub>i</sub>(x)</th>
            <th className="text-right font-sans font-semibold">y<sub>i</sub>·L<sub>i</sub>(x)</th>
          </tr>
        </thead>
        <tbody>
          {d.basis.map((b) => (
            <tr key={b.i} className="border-t border-line">
              <td>{b.i}</td>
              <td className="text-right">{fmtSeconds(b.xi)}</td>
              <td className="text-right">{fmt(b.yi, 1)}</td>
              <td className="text-right">{fmt(b.basisValue, 5)}</td>
              <td className="text-right">{fmt(b.term, 4)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-line font-semibold">
            <td colSpan={3} className="font-sans">P(x) = Σ yᵢ·Lᵢ(x)</td>
            <td className="text-right">Σ Lᵢ = {fmt(d.basis.reduce((s, b) => s + b.basisValue, 0), 5)}</td>
            <td className="text-right text-estimate-ink">{fmt(d.value, 4)}</td>
          </tr>
        </tbody>
      </table>
    )
  }
  return (
    <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
      <div>
        <p className="font-semibold">Coefficients from the divided-difference table</p>
        <ul className="num mt-1 space-y-0.5">
          {d.coefficients.map((a, k) => (
            <li key={k}>
              a<sub>{k}</sub> = f[x<sub>0</sub>…x<sub>{k}</sub>] = {fmt(a, 6)}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-semibold">Nested evaluation at x = {fmtSeconds(d.x)}</p>
        <ul className="num mt-1 space-y-0.5">
          {d.nested.map((s) => (
            <li key={s.k}>
              b<sub>{s.k}</sub> = {s.multiplier === null ? `a${s.k}` : `${fmt(s.coefficient, 4)} + (${fmt(s.multiplier, 2)})·b${s.k + 1}`} = {fmt(s.accumulated, 4)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
