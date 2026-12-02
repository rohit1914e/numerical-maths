import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { setStory } from '../story/storyStore'
import { smooth } from './gpu'
import { NetworkGlobe } from './NetworkGlobe'
import SceneCanvas, { SceneFallback } from './SceneCanvas'
import { fbm } from './world/layout'
import { getShot, makeRig, World, type Rig, type ShotName } from './world/World'

/** Camera shot for each landing chapter. */
const CHAPTER_SHOT: Record<number, ShotName> = { 2: 'network', 3: 'missing', 4: 'interp', 5: 'recon', 6: 'eval', 7: 'finale' }
/** Hero progress at which the camera breaks through the clouds and the ground world replaces the globe. */
export const GROUND_AT = 0.88
const LAST_CHAPTER = 7

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** Soft cloud bank (generated once) for the moment the camera passes through the cloud deck. */
function cloudTexture(): string {
  const n = 256
  const c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d')
  if (!g) return ''
  const img = g.createImageData(n, n)
  for (let i = 0; i < n * n; i++) {
    const x = i % n
    const y = (i / n) | 0
    const v = fbm(x / 48 + 5, y / 48 - 2, 5)
    const a = Math.max(0, Math.min(1, (v - 0.38) * 2.6))
    img.data[i * 4] = 246
    img.data[i * 4 + 1] = 236
    img.data[i * 4 + 2] = 222
    img.data[i * 4 + 3] = a * 255
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL()
}

function InvalidateOnScroll() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const on = () => invalidate()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [invalidate])
  return null
}

interface Key {
  y: number
  shot: ShotName | 'arrival'
  chapter: number
}

/**
 * The landing's single fixed 3D stage behind all chapters. Scrolling the hero dives from orbit to Chennai; the
 * camera breaks through the clouds into the network campus, and every chapter after that is a camera move in
 * the same world while its explorer's sliders change what the world shows.
 */
export default function GlobeStage() {
  const heroP = useRef(0)
  const globeOn = useRef(true)
  const rig = useRef<Rig>(makeRig())
  const haze = useRef<HTMLDivElement>(null)
  const layerA = useRef<HTMLDivElement>(null)
  const layerB = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const cloud = useMemo(cloudTexture, [])

  useEffect(() => {
    const A = new THREE.Vector3()
    const B = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const hero = document.getElementById('chapter-1')
      if (!hero) return
      const vh = window.innerHeight
      const y = window.scrollY
      const heroTop = hero.getBoundingClientRect().top + y
      const span = Math.max(1, hero.offsetHeight - vh)
      const hp = Math.min(1, Math.max(0, (y - heroTop) / span))
      heroP.current = hp
      const r = rig.current
      const onGround = hp > GROUND_AT
      if (onGround && !r.active) r.snap = true
      r.active = onGround
      globeOn.current = !onGround

      const hz = smooth(0.72, 0.86, hp) * (1 - smooth(0.9, 0.99, hp))
      if (haze.current) {
        haze.current.style.opacity = hz.toFixed(3)
        haze.current.style.visibility = hz > 0.001 ? 'visible' : 'hidden'
      }
      if (hz > 0.001) {
        const z = 1 + (hp - 0.72) * 5
        if (layerA.current) layerA.current.style.transform = `scale(${z.toFixed(3)})`
        if (layerB.current) layerB.current.style.transform = `rotate(70deg) scale(${(z * 1.6).toFixed(3)})`
      }
      if (!onGround) {
        setStory({ chapter: 1 })
        return
      }

      // keyframes: a chapter's shot is reached as it enters, held while it is read, then on to the next
      const keys: Key[] = [{ y: heroTop + GROUND_AT * span, shot: 'arrival', chapter: 1 }]
      for (let k = 2; k <= LAST_CHAPTER; k++) {
        const el = document.getElementById(`chapter-${k}`)
        if (!el) continue
        const a = el.getBoundingClientRect().top + y
        if (k > 2) keys.push({ y: a - 0.85 * vh, shot: CHAPTER_SHOT[k - 1], chapter: k - 1 })
        keys.push({ y: a - 0.15 * vh, shot: CHAPTER_SHOT[k], chapter: k })
      }
      for (let i = 1; i < keys.length; i++) if (keys[i].y < keys[i - 1].y) keys[i].y = keys[i - 1].y
      let i = 0
      while (i < keys.length - 2 && y >= keys[i + 1].y) i++
      const k0 = keys[i]
      const k1 = keys[Math.min(i + 1, keys.length - 1)]
      const t = k1.y > k0.y ? Math.min(1, Math.max(0, (y - k0.y) / (k1.y - k0.y))) : 1
      const s0 = getShot(k0.shot)
      const s1 = getShot(k1.shot)
      let chapter: number
      if (k0.shot === k1.shot) {
        // holding on a chapter: a slow orbit while it is being read
        r.pos.copy(s0.pos).sub(s0.target).applyAxisAngle(up, (t - 0.5) * s0.drift * 2.2).add(s0.target)
        r.target.copy(s0.target)
        chapter = k0.chapter
      } else {
        const e = smoother(t)
        A.copy(s0.pos)
        B.copy(s1.pos)
        r.pos.copy(A).lerp(B, e)
        r.pos.y += Math.sin(Math.PI * e) * Math.min(220, A.distanceTo(B) * 0.22) // fly over, not through
        r.target.copy(s0.target).lerp(s1.target, e)
        chapter = e < 0.5 ? k0.chapter : k1.chapter
      }
      setStory({ chapter })
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [reduced])

  return (
    <div className="fixed inset-0 z-0" data-testid="globe-stage">
      <SceneCanvas
        camera={{ position: [0, 0, 3.15], fov: 38, near: 0.1, far: 100 }}
        bloom={{ intensity: 0.7, threshold: 0.84 }}
        label="A cinematic journey: the Earth with latency probes between data-centre cities, a dive to Chennai, and the network campus on the ground where the latency series stands as pillars"
        fallback={<SceneFallback title="The network">The 3D world is unavailable on this device. Every chapter's numbers remain live.</SceneFallback>}
      >
        <InvalidateOnScroll />
        <Suspense fallback={null}>
          <NetworkGlobe progress={heroP} active={globeOn} />
        </Suspense>
        <World rig={rig} />
      </SceneCanvas>
      <div ref={haze} className="pointer-events-none absolute inset-0 overflow-hidden" style={{ opacity: 0, visibility: 'hidden' }} aria-hidden>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,#f1e8da_0%,#dccdb7_55%,#bba98f_100%)]" />
        <div ref={layerA} className="absolute -inset-1/4 bg-cover bg-center" style={{ backgroundImage: `url(${cloud})` }} />
        <div ref={layerB} className="absolute -inset-1/4 bg-cover bg-center opacity-80" style={{ backgroundImage: `url(${cloud})` }} />
      </div>
      {/* left-side falloff keeps type readable over the world; a soft top edge keeps the header clear */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,var(--color-paper)_0%,color-mix(in_srgb,var(--color-paper)_55%,transparent)_34%,transparent_60%)] max-md:bg-[color-mix(in_srgb,var(--color-paper)_45%,transparent)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-paper)_80%,transparent),transparent)]" />
    </div>
  )
}
