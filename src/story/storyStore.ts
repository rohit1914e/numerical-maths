import { useSyncExternalStore } from 'react'
import { createSyntheticBundle } from '../data/datasets'
import { DEFAULT_GENERATOR } from '../simulation/datasetGenerator/generateDataset'
import { DEFAULT_MASK } from '../simulation/missingData/missingData'
import { chooseFocusGap } from '../reconstruction/focus'
import { DEFAULT_NODE_COUNT } from '../reconstruction/reconstruct'
import type { InterpolationMethod } from '../types/interpolation'
import type { DatasetBundle, MissingPattern } from '../types/measurement'

/**
 * State shared by the landing story's DOM explorers and its 3D world. The explorers write it with their sliders;
 * the world reads it every frame, so moving a slider changes the scene immediately.
 */
export interface StoryState {
  /** chapter currently framed by the camera (1 = hero) */
  readonly chapter: number
  /** packet-loss probability shown by the network chapter, 0..1 */
  readonly loss: number
  readonly missingPercent: number
  readonly pattern: MissingPattern
  readonly method: InterpolationMethod
  readonly nodeCount: number
  /** the missing record the interpolation chapter explains */
  readonly focus: number | null
  /** the dataset all chapters use: the seeded synthetic series with the chosen missing share */
  readonly bundle: DatasetBundle
}

const makeBundle = (missingPercent: number, pattern: MissingPattern) => createSyntheticBundle(DEFAULT_GENERATOR, { ...DEFAULT_MASK, missingPercent, pattern })

const initialBundle = makeBundle(DEFAULT_MASK.missingPercent, DEFAULT_MASK.pattern)
let state: StoryState = {
  chapter: 1,
  loss: 0.06,
  missingPercent: DEFAULT_MASK.missingPercent,
  pattern: DEFAULT_MASK.pattern,
  method: 'lagrange',
  nodeCount: DEFAULT_NODE_COUNT,
  focus: chooseFocusGap(initialBundle),
  bundle: initialBundle,
}

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const getStory = (): StoryState => state

export function setStory(patch: Partial<Omit<StoryState, 'bundle'>>) {
  let next = { ...state, ...patch }
  if (patch.missingPercent !== undefined || patch.pattern !== undefined) {
    if (next.missingPercent !== state.missingPercent || next.pattern !== state.pattern) {
      const bundle = makeBundle(next.missingPercent, next.pattern)
      const focus = next.focus !== null && bundle.missingIndices.includes(next.focus) ? next.focus : chooseFocusGap(bundle)
      next = { ...next, bundle, focus }
    }
  }
  if (Object.keys(next).every((k) => next[k as keyof StoryState] === state[k as keyof StoryState])) return
  state = next
  emit()
}

export function subscribeStory(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** React hook: re-renders when the selected slice changes. */
export function useStory<T>(select: (s: StoryState) => T): T {
  return useSyncExternalStore(subscribeStory, () => select(state), () => select(state))
}
