import { useId, type ReactNode } from 'react'

/** The page title band used by every module page: warm light falling in from the top right, a horizon line below. */
export function PageHeader({ id, eyebrow, title, children, aside }: { id?: string; eyebrow: string; title: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="sunwash relative -mx-6 -mt-6 mb-8 overflow-hidden border-b border-line px-6 pt-12 pb-9 lg:-mx-10 lg:-mt-8 lg:px-10">
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-[linear-gradient(90deg,transparent,var(--color-red)_70%,var(--color-amber))] opacity-60" />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-4xl">
          <div className="eyebrow mb-3">{eyebrow}</div>
          <h1 id={id ? `${id}-title` : undefined} className="display text-[2.4rem] sm:text-[3.4rem]">
            {title}
          </h1>
          {children && <div className="mt-4 max-w-2xl text-[0.95rem] leading-relaxed text-text-2">{children}</div>}
        </div>
        {aside}
      </div>
    </header>
  )
}

/** Short, plain-language explanation shown at the top of a module page. */
export function Explain({ title = 'What is this page showing?', steps }: { title?: string; steps: ReactNode[] }) {
  return (
    <aside className="card mb-8 px-5 py-4" aria-label={title} data-testid="explain">
      <div className="eyebrow mb-3">{title}</div>
      <ol className="grid gap-x-8 gap-y-3 text-[0.84rem] leading-relaxed text-text-2 md:grid-cols-2 xl:grid-cols-3">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="num mt-0.5 text-red">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </aside>
  )
}

type Tone = 'default' | 'red' | 'warn' | 'danger' | 'sage'

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: Tone }) {
  const color = { default: 'text-text-2 border-line', red: 'text-red border-line-strong', warn: 'text-warn border-warn/50', danger: 'text-danger border-danger/50', sage: 'text-sage border-sage/60' }[tone]
  return <span className={`inline-flex items-center gap-1.5 border px-2 py-[3px] text-[0.62rem] tracking-[0.16em] uppercase ${color}`}>{children}</span>
}

export function Readout({ label, value, unit, tone = 'text-text' }: { label: string; value: string; unit?: string; tone?: string }) {
  return (
    <div className="border-l border-line-strong pl-3">
      <div className="label">{label}</div>
      <div className={`num text-2xl ${tone}`}>
        {value}
        {unit && <span className="ml-1 text-xs text-text-2">{unit}</span>}
      </div>
    </div>
  )
}

/** ENERGEX-style slider: label and value on one line, a thin track filled up to the thumb. */
export function Slider({ label, value, min, max, step, unit, onChange, format, disabled = false, testId }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string
  onChange: (v: number) => void; format?: (v: number) => string; disabled?: boolean; testId?: string
}) {
  const id = useId()
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className={disabled ? 'opacity-45' : ''}>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="label">{label}</label>
        <span className="num text-sm text-brown" data-testid={testId}>
          {format ? format(value) : value}
          {unit && <span className="text-xs text-text-2"> {unit}</span>}
        </span>
      </div>
      <input id={id} type="range" className="story-range mt-1" min={min} max={max} step={step} value={value} disabled={disabled}
        style={{ ['--fill' as string]: `${pct}%` }} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </div>
  )
}

/** Segmented control (single choice), ENERGEX style. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap border border-line">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={`px-3 py-1.5 text-[0.68rem] tracking-[0.14em] uppercase transition-colors ${o.value === value ? 'bg-red text-paper' : 'text-text-2 hover:bg-brown/5 hover:text-text'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
