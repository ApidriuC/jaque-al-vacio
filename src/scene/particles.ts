import * as THREE from 'three'

interface Particle {
  position: THREE.Vector3
  velocity: THREE.Vector3
  color: THREE.Color
  size: number
  grow: number
  life: number
  age: number
  gravity: number
  drag: number
  alpha: number
}

export type ParticleOptions = Partial<Omit<Particle, 'age' | 'position' | 'velocity' | 'color'>> & {
  color?: THREE.ColorRepresentation
}

const MAX = 700

export class Particles {
  readonly points: THREE.Points
  private pool: Particle[] = []
  private geometry = new THREE.BufferGeometry()
  private material: THREE.ShaderMaterial

  constructor(additive: boolean) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3))
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX * 4), 4))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX), 1))
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vColor;
        void main() {
          vColor = aColor;
          vec4 view = viewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(-view.z, 0.1);
          vColor.a *= smoothstep(aSize, aSize + 4.5, -view.z);
          gl_Position = vColor.a > 0.002 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(1.0 - r, 0.0), ${additive ? '2.4' : '1.3'});
          gl_FragColor = vec4(vColor.rgb${additive ? ' * 2.2' : ''}, vColor.a * a);
        }
      `,
    })
    this.points = new THREE.Points(this.geometry, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = 15
  }

  setPixelHeight(height: number) {
    this.material.uniforms.uScale.value = height * 1.1
  }

  emit(position: THREE.Vector3, velocity: THREE.Vector3, options: ParticleOptions = {}) {
    if (this.pool.length >= MAX) this.pool.shift()
    this.pool.push({
      position: position.clone(),
      velocity: velocity.clone(),
      color: new THREE.Color(options.color ?? 0xffffff),
      size: options.size ?? 0.2,
      grow: options.grow ?? 0,
      life: options.life ?? 1,
      age: 0,
      gravity: options.gravity ?? 0,
      drag: options.drag ?? 1.5,
      alpha: options.alpha ?? 1,
    })
  }

  burst(origin: THREE.Vector3, count: number, speed: number, lift: number, options: ParticleOptions) {
    const velocity = new THREE.Vector3()
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7)
      velocity.set(Math.cos(a) * s, lift * Math.random(), Math.sin(a) * s)
      this.emit(origin, velocity, {
        ...options,
        size: (options.size ?? 0.2) * (0.6 + Math.random() * 0.8),
        life: (options.life ?? 1) * (0.6 + Math.random() * 0.8),
      })
    }
  }

  update(dt: number) {
    this.pool = this.pool.filter((p) => (p.age += dt) < p.life)
    this.points.visible = this.pool.length > 0
    if (!this.points.visible) return
    const position = this.geometry.attributes.position as THREE.BufferAttribute
    const color = this.geometry.attributes.aColor as THREE.BufferAttribute
    const size = this.geometry.attributes.aSize as THREE.BufferAttribute
    this.pool.forEach((p, i) => {
      p.velocity.y -= p.gravity * dt
      p.velocity.multiplyScalar(Math.exp(-p.drag * dt))
      p.position.addScaledVector(p.velocity, dt)
      const t = p.age / p.life
      position.setXYZ(i, p.position.x, p.position.y, p.position.z)
      color.setXYZW(i, p.color.r, p.color.g, p.color.b, p.alpha * Math.min(1, t * 12) * (1 - t) ** 1.4)
      size.setX(i, p.size + p.grow * t)
    })
    this.geometry.setDrawRange(0, this.pool.length)
    for (const attribute of [position, color, size]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, this.pool.length * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}
