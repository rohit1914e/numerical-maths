import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { mergeReconstructions, reconstruct, sampleCurve } from '../../reconstruction/reconstruct'
import { getStory, useStory } from '../../story/storyStore'
import { COLORS } from '../../styles/tokens'
import { damp, gpuTier } from '../gpu'
import { LINK, pillarHeight, SITE, surfaceHeight, WALL } from './layout'

export type ShotName = 'arrival' | 'network' | 'missing' | 'interp' | 'recon' | 'eval' | 'finale'
export interface Shot {
  readonly pos: THREE.Vector3
  readonly target: THREE.Vector3
  /** how far the camera swings (radians) while a chapter is held */
  readonly drift: number
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** Camera positions in the world; the interpolation shot frames the gap the chapter is explaining. */
export function getShot(name: ShotName): Shot {
  switch (name) {
    case 'arrival':
      return { pos: V(300, 560, 820), target: V(-60, 0, -20), drift: 0.04 }
    case 'network':
      return { pos: V(-245, 30, 58), target: V(-40, 24, -70), drift: 0.12 }
    case 'missing':
      return { pos: V(150, 62, 270), target: V(-35, 34, 70), drift: 0.1 }
    case 'interp': {
      const x = focusX()
      return { pos: V(x + 52, 62, 158), target: V(x - 16, 44, 70), drift: 0.08 }
    }
    case 'recon':
      return { pos: V(-250, 96, 270), target: V(10, 36, 60), drift: 0.1 }
    case 'eval':
      return { pos: V(250, 74, 230), target: V(-30, 38, 70), drift: 0.1 }
    case 'finale':
      return { pos: V(420, 760, 1180), target: V(-40, 0, -20), drift: 0.05 }
  }
}

/* ---------- series → wall coordinates ---------- */
function wallXs(): { x: (t: number) => number } {
  const ms = getStory().bundle.observed.measurements
  const t0 = ms[0].timestamp
  const t1 = ms[ms.length - 1].timestamp
  const half = ((ms.length - 1) * WALL.spacing) / 2
  return { x: (t: number) => -half + ((t - t0) / Math.max(1e-9, t1 - t0)) * 2 * half }
}
function focusX(): number {
  const s = getStory()
  if (s.focus === null) return 0
  return wallXs().x(s.bundle.observed.measurements[s.focus].timestamp)
}

/* ---------- sky ---------- */
const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`
const SKY_FS = /* glsl */ `
uniform vec3 uSun; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 horizon = vec3(0.93, 0.62, 0.40), zenith = vec3(0.17, 0.20, 0.30);
  vec3 col = mix(horizon, zenith, pow(smoothstep(-0.02, 0.8, y), 0.6));
  col = mix(col, horizon * 0.7, smoothstep(0.0, -0.1, y));
  float c = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.55, 0.25) * (pow(c, 8.0) * 0.45 + pow(c, 90.0) * 0.8);
  col += vec3(1.0, 0.93, 0.8) * smoothstep(0.99975, 0.9999, c) * 6.0;
  vec2 az = normalize(d.xz + 1e-5), saz = normalize(uSun.xz + 1e-5);
  col += vec3(1.0, 0.5, 0.22) * 0.3 * pow(1.0 - abs(y), 12.0) * pow(max(dot(az, saz), 0.0), 2.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
const SUN = new THREE.Vector3(-0.62, 0.17, -0.77).normalize()

function Sky() {
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const dome = useRef<THREE.Mesh>(null)
  const uniforms = useMemo(() => ({ uSun: { value: SUN } }), [])
  useEffect(() => {
    const fog = new THREE.Fog('#b8876a', 520, 3400)
    scene.fog = fog
    return () => {
      scene.fog = null
    }
  }, [scene])
  useFrame(() => {
    if (dome.current) dome.current.position.copy(camera.position)
  })
  return (
    <>
      <mesh ref={dome} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[4000, 32, 16]} />
        <shaderMaterial vertexShader={SKY_VS} fragmentShader={SKY_FS} uniforms={uniforms} side={THREE.BackSide} depthWrite={false} fog={false} />
      </mesh>
      <hemisphereLight args={['#f6caa0', '#3a281c', 0.85]} />
      <directionalLight color="#ffb37d" intensity={2.4} position={[SUN.x * 900, SUN.y * 900 + 160, SUN.z * 900]} />
      <directionalLight color="#8fa3c8" intensity={0.35} position={[400, 300, 600]} />
    </>
  )
}

/* ---------- terrain ---------- */
function Terrain() {
  const geo = useMemo(() => {
    const seg = gpuTier() === 'high' ? 220 : 130
    const g = new THREE.PlaneGeometry(7600, 7600, seg, seg)
    g.rotateX(-Math.PI / 2)
    const p = g.attributes.position as THREE.BufferAttribute
    const col = new Float32Array(p.count * 3)
    const low = new THREE.Color('#8a6446'), high = new THREE.Color('#c39268'), pad = new THREE.Color('#6d5240'), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i)
      const h = surfaceHeight(x, z)
      p.setY(i, h)
      c.copy(low).lerp(high, Math.min(1, Math.max(0, h / 160)))
      const r = Math.hypot(x / 1.35, z)
      if (r < 300) c.lerp(pad, 0.55 * (1 - r / 300))
      col.set([c.r, c.g, c.b], i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }, [])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial vertexColors roughness={1} metalness={0} />
    </mesh>
  )
}

/* ---------- campus: client office, router tower, data centre, poles ---------- */
function Windows({ origin, cols, rows, w, h, gapX, gapY, seed }: { origin: THREE.Vector3; cols: number; rows: number; w: number; h: number; gapX: number; gapY: number; seed: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const count = cols * rows
  useEffect(() => {
    const m = ref.current
    if (!m) return
    const d = new THREE.Object3D()
    const lit = new THREE.Color('#ffc27a'), dark = new THREE.Color('#2b2622')
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c
        d.position.set(origin.x + (c - (cols - 1) / 2) * gapX, origin.y + r * gapY, origin.z)
        d.updateMatrix()
        m.setMatrixAt(i, d.matrix)
        const on = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453
        m.setColorAt(i, on - Math.floor(on) > 0.35 ? lit : dark)
      }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [origin, cols, rows, gapX, gapY, seed])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}

function Client() {
  const c = SITE.client
  return (
    <group>
      <mesh position={[c.x, 11, c.z]}>
        <boxGeometry args={[36, 22, 26]} />
        <meshStandardMaterial color="#4b4038" roughness={0.9} />
      </mesh>
      <mesh position={[c.x, 22.6, c.z]}>
        <boxGeometry args={[38, 1.2, 28]} />
        <meshStandardMaterial color="#2c2723" />
      </mesh>
      <Windows origin={V(c.x, 4.5, c.z + 13.05)} cols={8} rows={4} w={2.6} h={2.4} gapX={4.1} gapY={4.6} seed={3} />
      {/* rooftop dish */}
      <mesh position={[c.x + 10, 26, c.z - 4]} rotation={[0.5, 0.6, 0]}>
        <cylinderGeometry args={[3.2, 0.6, 1.6, 20]} />
        <meshStandardMaterial color="#cfc6b6" roughness={0.6} />
      </mesh>
    </group>
  )
}

function RouterTower({ leds }: { leds: MutableRefObject<THREE.MeshBasicMaterial | null> }) {
  const r = SITE.router
  return (
    <group position={[r.x, 0, r.z]}>
      <mesh position={[0, 26, 0]}>
        <cylinderGeometry args={[0.7, 1.8, 52, 8]} />
        <meshStandardMaterial color="#8d8478" metalness={0.4} roughness={0.6} />
      </mesh>
      {[14, 26, 38].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <boxGeometry args={[9, 0.6, 0.6]} />
          <meshStandardMaterial color="#8d8478" />
        </mesh>
      ))}
      {[0, 2.1, 4.2].map((a) => (
        <mesh key={a} position={[Math.cos(a) * 2.2, 47, Math.sin(a) * 2.2]} rotation={[0, -a, 0]}>
          <boxGeometry args={[0.8, 5, 1.8]} />
          <meshStandardMaterial color="#e2dbcf" />
        </mesh>
      ))}
      <mesh position={[0, 53.5, 0]}>
        <sphereGeometry args={[0.7, 10, 10]} />
        <meshBasicMaterial color={COLORS.missing} toneMapped={false} />
      </mesh>
      {/* equipment cabinet with status LEDs */}
      <mesh position={[0, 5, 8]}>
        <boxGeometry args={[10, 10, 6]} />
        <meshStandardMaterial color="#35312b" roughness={0.8} />
      </mesh>
      <mesh position={[0, 7, 11.05]}>
        <planeGeometry args={[7, 0.8]} />
        <meshBasicMaterial ref={leds} color={COLORS.success} toneMapped={false} />
      </mesh>
    </group>
  )
}

const RACKS = { rows: 2, cols: 9 }
function DataCentre({ racks }: { racks: MutableRefObject<THREE.InstancedMesh | null> }) {
  const s = SITE.server
  const rackGeo = useMemo(() => {
    const out: THREE.Vector3[] = []
    for (let r = 0; r < RACKS.rows; r++) for (let c = 0; c < RACKS.cols; c++) out.push(V(s.x - 32 + c * 6.2, 7, s.z + 34 + r * 9))
    return out
  }, [s])
  const body = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const d = new THREE.Object3D()
    rackGeo.forEach((p, i) => {
      d.position.copy(p)
      d.updateMatrix()
      body.current?.setMatrixAt(i, d.matrix)
      d.position.set(p.x, p.y + 1.5, p.z + 1.62)
      d.updateMatrix()
      racks.current?.setMatrixAt(i, d.matrix)
    })
    if (body.current) body.current.instanceMatrix.needsUpdate = true
    if (racks.current) racks.current.instanceMatrix.needsUpdate = true
  }, [rackGeo, racks])
  return (
    <group>
      <mesh position={[s.x, 12, s.z]}>
        <boxGeometry args={[80, 24, 48]} />
        <meshStandardMaterial color="#3e3832" roughness={0.85} />
      </mesh>
      <mesh position={[s.x, 24.8, s.z]}>
        <boxGeometry args={[82, 1.6, 50]} />
        <meshStandardMaterial color="#26231f" />
      </mesh>
      {/* cooling units on the roof */}
      {[-24, -8, 8, 24].map((dx) => (
        <mesh key={dx} position={[s.x + dx, 27.5, s.z - 6]}>
          <cylinderGeometry args={[3.2, 3.2, 3.2, 16]} />
          <meshStandardMaterial color="#5b544b" />
        </mesh>
      ))}
      <Windows origin={V(s.x, 6, s.z + 24.05)} cols={12} rows={3} w={4.2} h={1.1} gapX={6} gapY={6} seed={9} />
      <instancedMesh ref={body} args={[undefined, undefined, rackGeo.length]}>
        <boxGeometry args={[4.6, 14, 3.2]} />
        <meshStandardMaterial color="#22211e" roughness={0.6} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={racks} args={[undefined, undefined, rackGeo.length]}>
        <planeGeometry args={[3.6, 9]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  )
}

/* ---------- fibre links and packets ---------- */
function lanePath(lane: number): THREE.CatmullRomCurve3 {
  const z = SITE.router.z + lane
  const H = LINK.height
  const pts = [V(SITE.client.x + 18, 19, z)]
  const poles = [-128, -86, -44, 0, 44, 88, 132]
  poles.forEach((px, k) => {
    if (k > 0) pts.push(V((poles[k - 1] + px) / 2, (px === 0 || poles[k - 1] === 0 ? H + 6 : H) - 3.2, z))
    pts.push(V(px, px === 0 ? 34 : H, z))
  })
  pts.push(V(SITE.server.x - 40, 18, z))
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal')
}

const PACKETS = 18
const CYCLE = 6.5

function Links({ reduced }: { reduced: boolean }) {
  const out = useMemo(() => lanePath(LINK.lanes.out), [])
  const back = useMemo(() => lanePath(LINK.lanes.back), [])
  const tubes = useMemo(() => [new THREE.TubeGeometry(out, 220, 0.32, 6), new THREE.TubeGeometry(back, 220, 0.32, 6)], [out, back])
  useEffect(() => () => tubes.forEach((t) => t.dispose()), [tubes])
  const packets = useRef<THREE.InstancedMesh>(null)
  const d = useMemo(() => new THREE.Object3D(), [])
  const ok = useMemo(() => new THREE.Color(COLORS.estimate).multiplyScalar(1.6), [])
  const req = useMemo(() => new THREE.Color(COLORS.ink).multiplyScalar(1.3), [])
  const lost = useMemo(() => new THREE.Color(COLORS.missing).multiplyScalar(1.4), [])
  const p = useMemo(() => new THREE.Vector3(), [])

  useFrame((state) => {
    const m = packets.current
    if (!m) return
    const t = reduced ? 3 : state.clock.elapsedTime
    const loss = getStory().loss
    for (let i = 0; i < PACKETS; i++) {
      const phase = t / CYCLE + i / PACKETS
      const cycle = Math.floor(phase)
      const u = phase - cycle // 0..0.5 request out, 0.5..1 reply back
      const h = Math.sin((i + 1) * 91.17 + cycle * 17.31) * 43758.5453
      const isLost = h - Math.floor(h) < loss
      let scale = 1.25
      if (u < 0.5) {
        out.getPointAt(u * 2, p)
        m.setColorAt(i, req)
      } else {
        const v = 1 - (u - 0.5) * 2
        if (isLost && v < 0.62) {
          // the reply never makes it: it drops out of the fibre and fades on the ground
          back.getPointAt(0.62, p)
          const fall = (0.62 - v) * CYCLE * 2
          p.y = Math.max(surfaceHeight(p.x, p.z) + 0.6, p.y - 9.8 * fall * fall * 2.2)
          p.x -= fall * 6
          scale = Math.max(0, 1.25 - fall * 0.9)
          m.setColorAt(i, lost)
        } else {
          back.getPointAt(v, p)
          m.setColorAt(i, ok)
        }
      }
      d.position.copy(p)
      d.scale.setScalar(scale)
      d.updateMatrix()
      m.setMatrixAt(i, d.matrix)
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  const poles = [-128, -86, -44, 44, 88, 132]
  return (
    <group>
      {tubes.map((g, k) => (
        <mesh key={k} geometry={g}>
          <meshStandardMaterial color="#c9a27a" emissive="#5a3418" emissiveIntensity={0.6} roughness={0.5} />
        </mesh>
      ))}
      {poles.map((x) => (
        <group key={x} position={[x, 0, SITE.router.z]}>
          <mesh position={[0, LINK.height / 2, 0]}>
            <cylinderGeometry args={[0.45, 0.7, LINK.height, 6]} />
            <meshStandardMaterial color="#6f6458" />
          </mesh>
          <mesh position={[0, LINK.height + 0.4, 0]}>
            <boxGeometry args={[0.6, 0.6, 12]} />
            <meshStandardMaterial color="#6f6458" />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={packets} args={[undefined, undefined, PACKETS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  )
}

/* ---------- the data wall: one pillar per measurement ---------- */
const MAX_N = 64
function DataWall({ reduced }: { reduced: boolean }) {
  const bundle = useStory((s) => s.bundle)
  const method = useStory((s) => s.method)
  const nodeCount = useStory((s) => s.nodeCount)
  const focus = useStory((s) => s.focus)
  const chapter = useStory((s) => s.chapter)

  const pillars = useRef<THREE.InstancedMesh>(null)
  const rings = useRef<THREE.InstancedMesh>(null)
  const nodes = useRef<THREE.InstancedMesh>(null)
  const truth = useRef<THREE.LineSegments>(null)
  const errors = useRef<THREE.LineSegments>(null)
  const heights = useRef<Float32Array>(new Float32Array(MAX_N))

  const model = useMemo(() => {
    const ms = bundle.observed.measurements
    const { x } = wallXs()
    const outcomes = reconstruct(bundle.observed, bundle.missingIndices, { method, nodeCount })
    const byIndex = new Map(outcomes.map((o) => [o.index, o]))
    const merged = mergeReconstructions(bundle.observed, byIndex)
    const focusOutcome = focus === null ? null : byIndex.get(focus) ?? null
    const curve = focusOutcome?.ok ? sampleCurve(focusOutcome, 90) : []
    return { ms, x, outcomes, merged, focusOutcome, curve }
  }, [bundle, method, nodeCount, focus])

  const tube = useMemo(() => {
    if (model.curve.length < 2) return null
    const pts = model.curve.map((p) => V(model.x(p.x), pillarHeight(p.y), WALL.z))
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.55, 8)
  }, [model])
  useEffect(() => () => tube?.dispose(), [tube])

  // truth outlines and error segments for the evaluation chapter (truth is only ever used for scoring)
  const evalGeo = useMemo(() => {
    const t: number[] = []
    const e: number[] = []
    for (const o of model.outcomes) {
      const real = bundle.groundTruth.values.get(o.index)
      if (real === undefined) continue
      const x = model.x(o.timestamp)
      const top = pillarHeight(real)
      const w = WALL.width / 2 + 0.5
      t.push(x - w, top, WALL.z, x + w, top, WALL.z, x - w, 0, WALL.z, x - w, top, WALL.z, x + w, 0, WALL.z, x + w, top, WALL.z)
      if (o.ok) e.push(x, top, WALL.z + 2.2, x, pillarHeight(o.value), WALL.z + 2.2)
    }
    const tg = new THREE.BufferGeometry()
    tg.setAttribute('position', new THREE.Float32BufferAttribute(t, 3))
    const eg = new THREE.BufferGeometry()
    eg.setAttribute('position', new THREE.Float32BufferAttribute(e, 3))
    return { tg, eg }
  }, [model, bundle])
  useEffect(
    () => () => {
      evalGeo.tg.dispose()
      evalGeo.eg.dispose()
    },
    [evalGeo],
  )

  const d = useMemo(() => new THREE.Object3D(), [])
  const ivory = useMemo(() => new THREE.Color('#e8dfcf'), [])
  const amber = useMemo(() => new THREE.Color(COLORS.estimate).multiplyScalar(1.35), [])
  const red = useMemo(() => new THREE.Color(COLORS.missing).multiplyScalar(1.5), [])

  useFrame((_, dt) => {
    const m = pillars.current
    const r = rings.current
    if (!m || !r) return
    const n = model.ms.length
    const k = reduced ? 1 : damp(4, dt)
    for (let i = 0; i < MAX_N; i++) {
      if (i >= n) {
        d.scale.setScalar(0)
        d.updateMatrix()
        m.setMatrixAt(i, d.matrix)
        r.setMatrixAt(i, d.matrix)
        continue
      }
      const row = model.merged[i]
      const x = model.x(row.timestamp)
      let target = 0
      let color = ivory
      if (row.status === 'observed') target = pillarHeight(row.observedPingMs ?? 0)
      else {
        const show = chapter >= 5 || (chapter === 4 && i === focus)
        if (show && row.status === 'reconstructed') {
          target = pillarHeight(row.reconstructedPingMs ?? 0)
          color = amber
        }
      }
      heights.current[i] += (target - heights.current[i]) * k
      const h = heights.current[i]
      d.position.set(x, h / 2, WALL.z)
      d.scale.set(1, Math.max(0.001, h), 1)
      d.updateMatrix()
      m.setMatrixAt(i, d.matrix)
      m.setColorAt(i, color)
      // red rings mark records that never arrived (until a value is drawn in)
      const missing = row.status !== 'observed' && h < 1
      d.position.set(x, 0.4, WALL.z)
      d.scale.setScalar(missing ? 1 : 0)
      d.rotation.set(-Math.PI / 2, 0, 0)
      d.updateMatrix()
      r.setMatrixAt(i, d.matrix)
      r.setColorAt(i, red)
      d.rotation.set(0, 0, 0)
    }
    m.instanceMatrix.needsUpdate = true
    r.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    if (r.instanceColor) r.instanceColor.needsUpdate = true

    const nd = nodes.current
    if (nd) {
      const pts = chapter === 4 && model.focusOutcome?.ok ? model.focusOutcome.nodes : []
      for (let i = 0; i < 12; i++) {
        const p = pts[i]
        if (p) d.position.set(model.x(p.x), pillarHeight(p.y), WALL.z)
        d.scale.setScalar(p ? 1 : 0)
        d.updateMatrix()
        nd.setMatrixAt(i, d.matrix)
      }
      nd.instanceMatrix.needsUpdate = true
    }
    if (truth.current) truth.current.visible = chapter === 6
    if (errors.current) errors.current.visible = chapter === 6
  })

  const half = ((model.ms.length - 1) * WALL.spacing) / 2
  return (
    <group>
      <mesh position={[0, 0.3, WALL.z]}>
        <boxGeometry args={[half * 2 + 16, 0.6, 12]} />
        <meshStandardMaterial color="#2c2925" roughness={0.9} />
      </mesh>
      <instancedMesh ref={pillars} args={[undefined, undefined, MAX_N]} frustumCulled={false}>
        <boxGeometry args={[WALL.width, 1, WALL.width]} />
        <meshStandardMaterial roughness={0.55} metalness={0.05} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[undefined, undefined, MAX_N]} frustumCulled={false}>
        <torusGeometry args={[2.6, 0.38, 8, 28]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={nodes} args={[undefined, undefined, 12]} frustumCulled={false}>
        <sphereGeometry args={[1.35, 14, 14]} />
        <meshBasicMaterial color={new THREE.Color(COLORS.ink).multiplyScalar(1.5)} toneMapped={false} />
      </instancedMesh>
      {tube && chapter === 4 && (
        <mesh geometry={tube}>
          <meshBasicMaterial color={new THREE.Color(COLORS.accent).multiplyScalar(1.6)} toneMapped={false} />
        </mesh>
      )}
      <lineSegments ref={truth} geometry={evalGeo.tg} visible={false}>
        <lineBasicMaterial color={COLORS.ink} toneMapped={false} />
      </lineSegments>
      <lineSegments ref={errors} geometry={evalGeo.eg} visible={false}>
        <lineBasicMaterial color={new THREE.Color(COLORS.missing).multiplyScalar(1.6)} toneMapped={false} />
      </lineSegments>
    </group>
  )
}

/* ---------- blinking equipment ---------- */
function Blinkers({ leds, racks, reduced }: { leds: MutableRefObject<THREE.MeshBasicMaterial | null>; racks: MutableRefObject<THREE.InstancedMesh | null>; reduced: boolean }) {
  const a = useMemo(() => new THREE.Color(COLORS.success).multiplyScalar(1.4), [])
  const b = useMemo(() => new THREE.Color(COLORS.estimate).multiplyScalar(1.3), [])
  const off = useMemo(() => new THREE.Color('#3a3229'), [])
  useFrame((state) => {
    const t = reduced ? 0 : state.clock.elapsedTime
    if (leds.current) leds.current.color.copy(Math.sin(t * 7) > -0.3 ? a : off)
    const m = racks.current
    if (!m) return
    for (let i = 0; i < RACKS.rows * RACKS.cols; i++) m.setColorAt(i, Math.sin(t * (2 + (i % 5)) + i * 1.7) > -0.2 ? (i % 3 ? b : a) : off)
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })
  return null
}

/** Camera rig written by the landing page's scroll director. */
export interface Rig {
  readonly pos: THREE.Vector3
  readonly target: THREE.Vector3
  active: boolean
  snap: boolean
}
export const makeRig = (): Rig => ({ pos: V(300, 560, 820), target: V(-60, 0, -20), active: false, snap: true })

function Director({ rig }: { rig: MutableRefObject<Rig> }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const reduced = useReducedMotion()
  const cur = useRef({ pos: new THREE.Vector3(), target: new THREE.Vector3(), init: false, clip: false })
  const want = useMemo(() => ({ pos: new THREE.Vector3(), target: new THREE.Vector3() }), [])
  useFrame((state, dt) => {
    const r = rig.current
    if (!r.active) {
      cur.current.clip = false
      return
    }
    want.pos.copy(r.pos)
    want.target.copy(r.target)
    if (!reduced) {
      const dist = want.pos.distanceTo(want.target)
      want.pos.x += state.pointer.x * dist * 0.015
      want.pos.y += state.pointer.y * dist * 0.01
    }
    if (!cur.current.clip) {
      camera.near = 0.5
      camera.far = 9500
      camera.updateProjectionMatrix()
      cur.current.clip = true
    }
    const k = reduced || r.snap || !cur.current.init ? 1 : damp(3.2, dt)
    r.snap = false
    cur.current.init = true
    const c = cur.current
    c.pos.lerp(want.pos, k)
    c.target.lerp(want.target, k)
    const floor = surfaceHeight(c.pos.x, c.pos.z) + 3
    if (c.pos.y < floor) c.pos.y = floor
    camera.position.copy(c.pos)
    camera.lookAt(c.target)
  })
  return null
}

/** The whole ground world; visible once the camera has dived through the clouds. */
export function World({ rig }: { rig: MutableRefObject<Rig> }) {
  const group = useRef<THREE.Group>(null)
  const reduced = useReducedMotion()
  const leds = useRef<THREE.MeshBasicMaterial | null>(null)
  const racks = useRef<THREE.InstancedMesh | null>(null)
  const scene = useThree((s) => s.scene)
  useFrame(() => {
    const on = rig.current.active
    if (group.current) group.current.visible = on
    // the globe has no fog; the world does
    if (!on && scene.fog) scene.userData.fog = scene.fog
    if (!on) scene.fog = null
    else if (!scene.fog && scene.userData.fog) scene.fog = scene.userData.fog as THREE.Fog
  })
  return (
    <>
      <group ref={group} visible={false}>
        <Sky />
        <Terrain />
        <Client />
        <RouterTower leds={leds} />
        <DataCentre racks={racks} />
        <Links reduced={reduced} />
        <DataWall reduced={reduced} />
      </group>
      <Blinkers leds={leds} racks={racks} reduced={reduced} />
      <Director rig={rig} />
    </>
  )
}
