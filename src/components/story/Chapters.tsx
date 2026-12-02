import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useRevealOnScroll } from '../../animations/scroll'
import { MODULES } from '../../app/modules'
import { planExperiment, runAccuracyExperiment } from '../../evaluation/comparison/compareMethods'
import { useInView } from '../../hooks/useViewport'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { mergeReconstructions, NODE_COUNT_RANGE, reconstruct, sampleCurve } from '../../reconstruction/reconstruct'
import { computeLiveStats, type LiveRecord } from '../../simulation/networkSimulation/liveEngine'
import { setStory, useStory } from '../../story/storyStore'
import { METHOD_LABELS, METHOD_SHORT_LABELS, METHODS, type InterpolationMethod } from '../../types/interpolation'
import type { Measurement, MissingPattern } from '../../types/measurement'
import { fmt, fmtSeconds } from '../../utils/format'
import { LatencyPlot, type PlotMeasurement } from '../graphs/LatencyPlot'
import { LiveNetwork } from '../network/LiveNetwork'
import { LiveTrace } from '../network/LiveTrace'
import { Tex } from '../typography/Tex'
import { Readout, Segmented, Slider } from '../ui/primitives'

/* The 3D world behind every chapter is the landing's fixed GlobeStage: each chapter is a camera position in it.
   Chapters keep their background transparent and put the interactive explorer on a panel; the sliders write the
   shared story store, which the world reads every frame. */

function Chapter({ n, title, kicker, children }: { n: number; title: string; kicker: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useRevealOnScroll(ref)
  return (
    <section ref={ref} id={`chapter-${n}`} data-chapter={n} aria-label={`Chapter ${n}: ${title}`} className="relative min-h-[150vh] px-5 py-24 sm:px-9 sm:py-32">
      <div className="mx-auto max-w-7xl">
        <div data-reveal className="mb-10 max-w-3xl">
          <div className="eyebrow mb-3">
            Chapter {String(n).padStart(2, '0')} — {title}
          </div>
          <h2 className="display text-[2.4rem] leading-[1.05] sm:text-[3.6rem]">{kicker}</h2>
        </div>
        {children}
      </div>
    </section>
  )
}

function Panel({ intro, children }: { intro: ReactNode; children: ReactNode }) {
  return (
    <div className="world-panel max-w-xl min-w-0 p-5 sm:p-7" data-reveal>
      <p className="mb-6 text-[0.95rem] leading-relaxed text-text-2">{intro}</p>
      <div className="space-y-6">{children}</div>
    </div>
  )
}

function Formula({ tex }: { tex: string }) {
  return (
    <div className="overflow-x-auto border border-line bg-paper px-4 py-4 text-center text-brown">
      <Tex tex={tex} display />
    </div>
  )
}

function DeepLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2 text-[0.7rem] tracking-[0.18em] text-red uppercase hover:text-amber">
      {children} <ArrowRight size={14} aria-hidden />
    </Link>
  )
}

const plotRows = (rows: readonly Measurement[]): PlotMeasurement[] =>
  rows.map((m) => ({ index: m.index, x: m.timestamp, y: m.status === 'reconstructed' ? m.reconstructedPingMs : m.observedPingMs, status: m.status }))

const METHOD_OPTIONS = METHODS.map((m) => ({ value: m, label: METHOD_SHORT_LABELS[m] }))

/* ---------- 2 · network simulation ---------- */
export function ChapterSimulation() {
  const panel = useRef<HTMLDivElement>(null)
  const inView = useInView(panel)
  const reduced = useReducedMotion()
  const loss = useStory((s) => s.loss)
  const [speed, setSpeed] = useState(1)
  const [records, setRecords] = useState<readonly LiveRecord[]>([])
  const stats = computeLiveStats(records)
  return (
    <Chapter n={2} title="Network simulation" kicker="Every second, a probe crosses the network.">
      <div ref={panel}>
        <Panel intro="An echo request leaves the office, crosses the router on the tower and reaches the data centre; the reply comes back on the second fibre. Raise the packet loss and watch more replies fall out of the line in red: each one is a measurement that will never be recorded.">
          <Formula tex={String.raw`\mathrm{RTT}=t_{\text{reply}}-t_{\text{request}}\qquad P(\text{timeout})=p_{\text{loss}}`} />
          <Slider label="Packet loss" value={Math.round(loss * 100)} min={0} max={30} step={1} unit="%" onChange={(v) => setStory({ loss: v / 100 })} testId="story-loss" />
          <div>
            <div className="label mb-2">Probe rate</div>
            <Segmented label="Probe rate" options={[{ value: 1, label: '1×' }, { value: 2, label: '2×' }, { value: 4, label: '4×' }]} value={speed} onChange={setSpeed} />
          </div>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4" data-testid="story-network-readout">
            <Readout label="Latest RTT" value={stats.latest?.rtt == null ? 'timeout' : fmt(stats.latest.rtt, 1)} unit={stats.latest?.rtt == null ? undefined : 'ms'} tone={stats.latest?.rtt == null ? 'text-missing-ink' : 'text-red'} />
            <Readout label="Average" value={fmt(stats.mean, 1)} unit="ms" />
            <Readout label="Jitter" value={fmt(stats.jitter, 1)} unit="ms" />
            <Readout label="Timeouts" value={`${stats.timeouts}`} unit={`of ${stats.count}`} tone={stats.timeouts > 0 ? 'text-missing-ink' : 'text-text'} />
          </div>
          <div className="border border-line bg-panel p-2">
            <LiveNetwork running={inView && !reduced} speed={speed} lossProbability={loss} onRecords={(r) => setRecords(r)} seed={77} />
            <LiveTrace records={records} height={84} />
          </div>
          <DeepLink to="/simulation">Open the full simulation</DeepLink>
        </Panel>
      </div>
    </Chapter>
  )
}

/* ---------- 3 · missing data ---------- */
export function ChapterMissing() {
  const bundle = useStory((s) => s.bundle)
  const missingPercent = useStory((s) => s.missingPercent)
  const pattern = useStory((s) => s.pattern)
  const n = bundle.observed.measurements.length
  const missing = bundle.missingIndices.length
  const longest = useMemo(() => {
    let best = 0
    let run = 0
    for (const m of bundle.observed.measurements) {
      run = m.status === 'observed' ? 0 : run + 1
      best = Math.max(best, run)
    }
    return best
  }, [bundle])
  return (
    <Chapter n={3} title="Missing data" kicker="Some measurements never arrive.">
      <Panel intro="Each pillar in the field is one measurement of the latency series, its height the round-trip time. Increase the missing share and pillars drop out, leaving a red ring where the record should have been. Bursts take out several neighbours at once, the hardest case to repair.">
        <Formula tex={String.raw`\text{missing share}=\frac{\#\{\,t_i:\ y_i\ \text{not recorded}\,\}}{n}`} />
        <Slider label="Missing share" value={missingPercent} min={0} max={50} step={2} unit="%" onChange={(v) => setStory({ missingPercent: v })} testId="story-missing" />
        <div>
          <div className="label mb-2">Loss pattern</div>
          <Segmented<MissingPattern> label="Loss pattern" options={[{ value: 'random', label: 'Random' }, { value: 'consecutive', label: 'Bursts' }]} value={pattern} onChange={(p) => setStory({ pattern: p })} />
        </div>
        <div className="grid grid-cols-3 gap-5" data-testid="story-missing-readout">
          <Readout label="Records" value={`${n}`} />
          <Readout label="Missing" value={`${missing}`} tone="text-missing-ink" />
          <Readout label="Longest gap" value={`${longest}`} unit={longest === 1 ? 'record' : 'records'} />
        </div>
        <LatencyPlot data={plotRows(bundle.observed.measurements)} height={210} label="The incomplete latency series" />
        <DeepLink to="/missing-data">See how data goes missing</DeepLink>
      </Panel>
    </Chapter>
  )
}

/* ---------- 4 · interpolation ---------- */
const FORMULAS: Record<InterpolationMethod, string> = {
  lagrange: String.raw`P(t)=\sum_{i=0}^{n} y_i\prod_{j\ne i}\frac{t-t_j}{t_i-t_j}`,
  newton: String.raw`P(t)=f[t_0]+\sum_{k=1}^{n} f[t_0,\dots,t_k]\prod_{j<k}(t-t_j)`,
}

export function ChapterMethods() {
  const bundle = useStory((s) => s.bundle)
  const method = useStory((s) => s.method)
  const nodeCount = useStory((s) => s.nodeCount)
  const focus = useStory((s) => s.focus)
  const gaps = bundle.missingIndices
  const pos = focus === null ? -1 : gaps.indexOf(focus)
  const outcome = useMemo(() => (focus === null ? null : reconstruct(bundle.observed, [focus], { method, nodeCount })[0]), [bundle, focus, method, nodeCount])
  const estimates = useMemo(
    () =>
      Object.fromEntries(
        METHODS.map((m) => {
          if (focus === null) return [m, null]
          const [o] = reconstruct(bundle.observed, [focus], { method: m, nodeCount })
          return [m, o.ok ? o.value : null]
        }),
      ) as Record<InterpolationMethod, number | null>,
    [bundle, focus, nodeCount],
  )
  const curve = useMemo(() => (outcome?.ok ? sampleCurve(outcome, 120) : undefined), [outcome])
  const t = focus === null ? null : bundle.observed.measurements[focus].timestamp
  return (
    <Chapter n={4} title="Interpolation" kicker="Two ways to build the curve through the neighbours.">
      <Panel intro="The camera has moved to one gap. A curve is fitted through the measured pillars around it (the bright nodes) and the missing value is read off the curve: the amber pillar. Lagrange and Newton build the same polynomial in two forms, so their estimates agree; more nodes make a higher-degree curve.">
        <Formula tex={FORMULAS[method]} />
        <div>
          <div className="label mb-2">Method</div>
          <Segmented label="Interpolation method" options={METHOD_OPTIONS} value={method} onChange={(m) => setStory({ method: m })} />
        </div>
        <Slider label="Nodes in the polynomial" value={nodeCount} min={NODE_COUNT_RANGE.min} max={NODE_COUNT_RANGE.max} step={1} onChange={(v) => setStory({ nodeCount: v })} testId="story-nodes" />
        <div className="flex items-center justify-between gap-3">
          <span className="label">
            Gap {pos + 1} of {gaps.length}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="border border-line p-1.5 text-text-2 hover:border-red hover:text-red disabled:opacity-40" aria-label="Previous gap" disabled={pos <= 0} onClick={() => setStory({ focus: gaps[pos - 1] })}>
              <ChevronLeft size={14} />
            </button>
            <span className="num min-w-24 text-center text-sm text-text">{t === null ? '—' : `t = ${fmtSeconds(t)} s`}</span>
            <button type="button" className="border border-line p-1.5 text-text-2 hover:border-red hover:text-red disabled:opacity-40" aria-label="Next gap" disabled={pos < 0 || pos >= gaps.length - 1} onClick={() => setStory({ focus: gaps[pos + 1] })}>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-5" data-testid="story-estimates">
          {METHODS.map((m) => (
            <Readout key={m} label={METHOD_SHORT_LABELS[m]} value={estimates[m] === null ? '—' : fmt(estimates[m], 2)} unit="ms" tone={m === method ? 'text-estimate' : 'text-text'} />
          ))}
        </div>
        {outcome && !outcome.ok && <p className="text-sm text-missing-ink">{outcome.reason}</p>}
        <LatencyPlot
          data={plotRows(bundle.observed.measurements)}
          height={210}
          curve={curve}
          curveKey={`${method}-${nodeCount}-${focus}`}
          nodes={outcome?.ok ? outcome.nodes : undefined}
          selectedIndex={focus}
          label={`${METHOD_LABELS[method]} through the neighbours of the gap`}
        />
        <DeepLink to="/methods">Step through the arithmetic</DeepLink>
      </Panel>
    </Chapter>
  )
}

/* ---------- 5 · reconstruction ---------- */
export function ChapterReconstruction() {
  const bundle = useStory((s) => s.bundle)
  const method = useStory((s) => s.method)
  const nodeCount = useStory((s) => s.nodeCount)
  const outcomes = useMemo(() => reconstruct(bundle.observed, bundle.missingIndices, { method, nodeCount }), [bundle, method, nodeCount])
  const merged = useMemo(() => mergeReconstructions(bundle.observed, new Map(outcomes.map((o) => [o.index, o]))), [bundle, outcomes])
  const values = outcomes.flatMap((o) => (o.ok ? [o.value] : []))
  const mean = values.length ? values.reduce((a, v) => a + v, 0) / values.length : null
  return (
    <Chapter n={5} title="Reconstruction" kicker="Every gap, filled from measured values only.">
      <Panel intro="Now every gap is estimated at once and the amber pillars rise into the series. Estimates are never reused as nodes, so one guess cannot contaminate the next. Switch the method and watch the amber pillars change height.">
        <Formula tex={String.raw`\hat y_k = P_k(t_k)\quad\text{from measured neighbours of } t_k \text{ only}`} />
        <div>
          <div className="label mb-2">Method</div>
          <Segmented label="Reconstruction method" options={METHOD_OPTIONS} value={method} onChange={(m) => setStory({ method: m })} />
        </div>
        <div className="grid grid-cols-3 gap-5" data-testid="story-recon-readout">
          <Readout label="Gaps filled" value={`${values.length}`} unit={`of ${outcomes.length}`} tone="text-estimate" />
          <Readout label="Mean estimate" value={mean === null ? '—' : fmt(mean, 1)} unit="ms" />
          <Readout label="Nodes" value={`${nodeCount}`} />
        </div>
        <LatencyPlot data={plotRows(merged)} height={210} connectReconstructed label="The series with reconstructed values" />
        <DeepLink to="/reconstruction">Watch the reconstruction</DeepLink>
      </Panel>
    </Chapter>
  )
}

/* ---------- 6 · evaluation ---------- */
export function ChapterEvaluation() {
  const bundle = useStory((s) => s.bundle)
  const method = useStory((s) => s.method)
  const nodeCount = useStory((s) => s.nodeCount)
  const experiment = useMemo(() => {
    const plan = planExperiment(bundle, 20, 11)
    return plan.hiddenPositions.length ? runAccuracyExperiment(plan.reference, plan.hiddenPositions, nodeCount) : null
  }, [bundle, nodeCount])
  return (
    <Chapter n={6} title="Evaluation" kicker="Hide what we know, and measure the error.">
      <Panel intro="Because this series is synthetic, the true value behind every gap is known and kept aside. The white outlines in the field are those true values; the red lines are the errors between truth and estimate. The truth is used only here, for scoring, never by the interpolation.">
        <Formula tex={String.raw`\mathrm{RMSE}=\sqrt{\tfrac{1}{m}\textstyle\sum_{k}(\hat y_k-y_k)^2}\qquad \mathrm{MAE}=\tfrac{1}{m}\textstyle\sum_k|\hat y_k-y_k|`} />
        <div>
          <div className="label mb-2">Errors drawn in the field</div>
          <Segmented label="Method shown in the field" options={METHOD_OPTIONS} value={method} onChange={(m) => setStory({ method: m })} />
        </div>
        {experiment ? (
          <div className="divide-y divide-line border-y border-line" data-testid="story-eval">
            {experiment.results.map((r) => {
              const best = experiment.tiedBest.includes(r.method)
              return (
                <div key={r.method} className={`grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-4 py-3 ${r.method === method ? 'bg-red/5' : ''}`}>
                  <span className="text-sm text-text">
                    {METHOD_SHORT_LABELS[r.method]}
                    {best && <span className="ml-2 border border-line-strong px-1.5 py-[2px] text-[0.58rem] tracking-[0.14em] text-red uppercase">Lowest RMSE</span>}
                  </span>
                  <span className="num text-xs text-text-2">MAE {r.metrics ? fmt(r.metrics.mae, 3) : '—'}</span>
                  <span className={`num text-sm ${best ? 'text-red' : 'text-text'}`}>RMSE {r.metrics ? fmt(r.metrics.rmse, 3) : '—'}</span>
                  <span className="num text-xs text-text-2">max {r.metrics ? fmt(r.metrics.maxAbsError, 3) : '—'}</span>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-sm text-missing-ink">No measurements are missing, so there is nothing to score. Raise the missing share in chapter 3.</p>
        )}
        <p className="text-xs text-text-2">
          All values in milliseconds. Hidden records: {bundle.missingIndices.length}; nodes: {nodeCount}.
        </p>
        <DeepLink to="/evaluation">Read the full evaluation</DeepLink>
      </Panel>
    </Chapter>
  )
}

/* ---------- 7 · dashboard ---------- */
export function ChapterDashboard() {
  return (
    <Chapter n={7} title="Dashboard" kicker="From story to system.">
      <div className="world-panel max-w-3xl p-5 sm:p-7" data-reveal>
        <p className="text-[0.95rem] leading-relaxed text-text-2">Import your own ping CSV, inspect every intermediate value of each method, and compare them on your data. Every module reads the same dataset.</p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {MODULES.map(({ to, label, eyebrow, icon: Icon }) => (
            <Link key={to} to={to} className="group flex items-start gap-3 border border-line p-3 transition-colors hover:border-line-strong">
              <Icon size={18} className="mt-0.5 text-red" aria-hidden />
              <span>
                <span className="label block">{eyebrow}</span>
                <span className="text-sm text-text group-hover:text-red">{label}</span>
              </span>
            </Link>
          ))}
        </div>
        <Link to="/dashboard" className="btn btn-primary mt-7">
          Open the dashboard <ArrowRight size={14} aria-hidden />
        </Link>
      </div>
    </Chapter>
  )
}
