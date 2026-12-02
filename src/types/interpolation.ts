/** A known coordinate (x = timestamp in seconds, y = latency in milliseconds). */
export interface Point {
  readonly x: number
  readonly y: number
}

export type InterpolationMethod = 'lagrange' | 'newton'

export const METHOD_LABELS: Record<InterpolationMethod, string> = {
  lagrange: 'Lagrange',
  newton: 'Newton divided differences',
}

export const METHOD_SHORT_LABELS: Record<InterpolationMethod, string> = {
  lagrange: 'Lagrange',
  newton: 'Newton',
}

export const METHODS: readonly InterpolationMethod[] = ['lagrange', 'newton']

// ---------- Lagrange ----------

export interface LagrangeFactor {
  /** index j of the other node */
  readonly j: number
  readonly xj: number
  /** x − x_j */
  readonly numerator: number
  /** x_i − x_j */
  readonly denominator: number
  readonly ratio: number
}

export interface LagrangeBasisStep {
  readonly i: number
  readonly xi: number
  readonly yi: number
  readonly factors: readonly LagrangeFactor[]
  /** L_i(x) */
  readonly basisValue: number
  /** y_i · L_i(x) */
  readonly term: number
}

export interface LagrangeResult {
  readonly method: 'lagrange'
  readonly x: number
  readonly value: number
  readonly nodes: readonly Point[]
  readonly basis: readonly LagrangeBasisStep[]
}

// ---------- Newton ----------

export interface NestedStep {
  /** coefficient index k (a_k) */
  readonly k: number
  readonly coefficient: number
  /** (x − x_k) used to multiply the running value, null for the first step */
  readonly multiplier: number | null
  readonly accumulated: number
}

export interface NewtonResult {
  readonly method: 'newton'
  readonly x: number
  readonly value: number
  readonly nodes: readonly Point[]
  /** table[k][i] = f[x_i, …, x_{i+k}] */
  readonly table: readonly (readonly number[])[]
  /** a_k = f[x_0, …, x_k] */
  readonly coefficients: readonly number[]
  /** Horner-style evaluation from the highest coefficient down */
  readonly nested: readonly NestedStep[]
}

export type MethodResult = LagrangeResult | NewtonResult
