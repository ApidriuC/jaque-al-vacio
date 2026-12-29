import * as THREE from 'three'

const COCKED = -2.3
const SWUNG = 1.25
const REACH = 3.7

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)

// El mango va sobre +z y la hoja sale hacia +x, que es hacia donde avanza el tajo.
export class Scythe {
  readonly group = new THREE.Group()
  private arm = new THREE.Group()
  private pole: THREE.Mesh
  private blade = new THREE.Group()
  private edge = new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide })
  private trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>

  constructor() {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.12, 0, -2.3), new THREE.Vector3(-0.1, 0, -0.8), new THREE.Vector3(0.1, 0, 1.4), new THREE.Vector3(0, 0, REACH),
    ])
    this.pole = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.065, 8),
      new THREE.MeshStandardMaterial({ color: 0x241a16, roughness: 0.6, metalness: 0.2 }),
    )
    this.pole.castShadow = true

    const outer: [number, number][] = [[-0.12, 0.3], [0.8, 0.44], [1.9, 0.2], [2.8, -0.42], [3.5, -1.35]]
    const inner: [number, number][] = [[2.7, -0.72], [1.8, -0.22], [0.8, -0.06], [-0.12, -0.14]]
    const points = (list: [number, number][]) => list.map(([x, y]) => new THREE.Vector2(x, y))
    const shape = new THREE.Shape()
    shape.moveTo(-0.12, 0.3)
    shape.splineThru(points(outer.slice(1)))
    shape.splineThru(points(inner))
    const steel = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 20 }),
      new THREE.MeshStandardMaterial({ color: 0x6d7280, roughness: 0.24, metalness: 1 }),
    )
    steel.castShadow = true
    const rim = new THREE.CatmullRomCurve3([[3.5, -1.35] as [number, number], ...inner].map(([x, y]) => new THREE.Vector3(x, y, 0.015)))
    this.blade.add(steel, new THREE.Mesh(new THREE.TubeGeometry(rim, 48, 0.034, 6), this.edge))
    this.blade.rotation.x = Math.PI / 2
    this.blade.position.z = REACH

    this.arm.rotation.order = 'YXZ'
    this.arm.add(this.pole, this.blade)
    this.trail = new THREE.Mesh(sweepGeometry(), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uHead: { value: 0 }, uFade: { value: 0 }, uTint: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uHead, uFade;
        uniform vec3 uTint;
        void main() {
          float behind = uHead - vUv.x;
          if (behind < 0.0) discard;
          float reach = clamp(vUv.y, 0.0, 1.0);
          float band = reach * reach * (1.0 - smoothstep(0.93, 1.0, reach));
          gl_FragColor = vec4((uTint * 2.2 + pow(reach, 12.0) * 2.0) * band * exp(-behind * 3.2) * uFade, 1.0);
        }
      `,
    }))
    this.trail.renderOrder = 16
    this.trail.frustumCulled = false
    this.group.add(this.arm, this.trail)
    this.group.visible = false
  }

  summon(bearer: THREE.Object3D, tint: THREE.Color) {
    bearer.add(this.group)
    this.edge.color.copy(tint).multiplyScalar(4)
    this.trail.material.uniforms.uTint.value.copy(tint)
    this.trail.visible = false
    this.group.visible = true
    this.grow(0)
    this.raise(0)
  }

  hide() {
    this.group.visible = false
  }

  grow(t: number) {
    this.pole.scale.setScalar(Math.max(0.001, smooth(clamp01(t * 1.7))))
    this.blade.position.z = REACH * this.pole.scale.z
    this.blade.scale.setScalar(Math.max(0.001, smooth(clamp01(t * 2 - 1))))
  }

  // De erguida junto al ente (0) a recogida atrás, lista para el tajo (1).
  raise(t: number) {
    this.group.position.set(-1.75 * (1 - t), 1.35 + 1.5 * t, 0.5 + 0.3 * t)
    this.group.rotation.z = 0.24 * t
    this.arm.rotation.set((-Math.PI / 2) * (1 - t), THREE.MathUtils.lerp(-Math.PI / 2, COCKED, t), 0)
  }

  hook() {
    return this.blade.getWorldPosition(new THREE.Vector3())
  }

  press(t: number) {
    this.arm.rotation.y = THREE.MathUtils.lerp(COCKED, SWUNG, t)
  }

  swing(t: number) {
    this.press(t)
    this.trail.visible = true
    this.trail.material.uniforms.uHead.value = t
    this.trail.material.uniforms.uFade.value = 1
  }

  fadeTrail(t: number) {
    this.trail.visible = t < 1
    this.trail.material.uniforms.uFade.value = (1 - t) ** 2
  }

  // Momento del tajo en que la hoja queda justo enfrente.
  static readonly contact = -COCKED / (SWUNG - COCKED)

  // Un poco antes: aquí se cruza con otra hoja que viene de frente.
  static readonly bind = Scythe.contact - 0.085
}

function sweepGeometry() {
  const steps = 72, positions: number[] = [], uvs: number[] = [], indices: number[] = []
  for (let i = 0; i <= steps; i++) {
    const a = THREE.MathUtils.lerp(COCKED, SWUNG + 0.75, i / steps)
    for (const v of [0, 1]) {
      const r = v ? REACH + 0.46 : 1.6
      positions.push(Math.sin(a) * r, 0, Math.cos(a) * r)
      uvs.push(((i / steps) * (SWUNG + 0.75 - COCKED)) / (SWUNG - COCKED) - 0.2, v)
    }
    if (i < steps) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  return geometry
}
