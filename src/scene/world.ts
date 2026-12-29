import * as THREE from 'three'
import { carved } from './carving'
import { NOISE_GLSL, noiseUniform } from './glsl'
import { createRockMaterial } from './materials'
import type { Palette } from './palette'

const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDirection;
  uniform vec3 uZenith, uHorizon, uSunColor, uSunDirection, uCloudShade;
  uniform float uStars, uTime, uFlash;
  ${NOISE_GLSL}
  void main() {
    vec3 d = normalize(vDirection);
    float h = clamp(d.y, -1.0, 1.0);
    vec3 color = mix(uHorizon, uZenith, pow(smoothstep(-0.04, 0.75, h), 0.55));
    float facing = max(dot(d, uSunDirection), 0.0);
    color += uSunColor * (pow(facing, 7.0) * 0.28 + pow(facing, 90.0) * 0.5);
    color += uSunColor * smoothstep(0.9993, 0.9997, facing) * 6.0;
    if (h > 0.0) {
      vec2 plane = d.xz / (h + 0.18);
      float wisps = fbm(vec3(plane * vec2(1.1, 2.6) + uTime * 0.006, 4.0));
      float cover = smoothstep(0.52, 0.85, wisps) * smoothstep(0.02, 0.25, h);
      color = mix(color, mix(uHorizon, uSunColor, 0.35) * 1.05, cover * 0.55);
      vec3 cell = floor(d * 190.0);
      float star = step(0.9965, hash13(cell)) * (0.55 + 0.45 * sin(uTime * 2.0 + hash13(cell + 3.0) * 40.0));
      color += star * uStars * smoothstep(0.05, 0.35, h) * (1.0 - cover);
    }
    color = mix(color, mix(uHorizon, uCloudShade, 0.55), smoothstep(0.0, -0.35, h));
    color += vec3(0.55, 0.65, 0.9) * uFlash;
    gl_FragColor = vec4(color, 1.0);
  }
`

const CLOUD_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  uniform vec3 uLight, uShade, uHorizon, uSunDirection;
  uniform float uTime, uSeed, uFlash;
  ${NOISE_GLSL}
  float density(vec2 p) {
    vec3 q = vec3(p * 0.035 + uSeed, uTime * 0.012 + uSeed);
    float base = fbm(q);
    return base + (fbm(q * 3.7 + 5.0) - 0.5) * 0.42;
  }
  void main() {
    vec2 p = vWorld.xz + vec2(uTime * 0.6, uTime * 0.25);
    float distance = length(vWorld.xz);
    float d = density(p);
    if (d < 0.36 || distance > 300.0) discard;
    float lit = clamp((d - density(p + uSunDirection.xz * 2.6)) * 3.4 + 0.5, 0.0, 1.0);
    vec3 color = mix(uShade, uLight, lit);
    color = mix(color, uHorizon, smoothstep(60.0, 260.0, distance));
    color += vec3(0.35, 0.42, 0.6) * uFlash;
    float alpha = smoothstep(0.36, 0.62, d) * (1.0 - smoothstep(200.0, 300.0, distance));
    gl_FragColor = vec4(color, alpha * 0.94);
  }
`

const CLOUD_LEVELS = [-17, -24, -33]

export class World {
  readonly group = new THREE.Group()
  readonly sun = new THREE.DirectionalLight(0xffffff, 3)
  readonly snow: Snow
  private lantern = new THREE.SpotLight(0xffdfb8, 0, 40, 0.62, 0.9, 1.2)
  private hemisphere = new THREE.HemisphereLight(0xffffff, 0x443c38, 0.6)
  private sky: THREE.ShaderMaterial
  private clouds: THREE.ShaderMaterial[] = []
  private pmrem: THREE.PMREMGenerator
  private environment: THREE.WebGLRenderTarget | null = null
  private flash = { value: 0 }
  private time = { value: 0 }
  private summit: THREE.Mesh
  private wall: THREE.Mesh
  private facingThrone: THREE.Mesh
  private arena: THREE.Mesh[]

  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer)

    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() },
        uCloudShade: { value: new THREE.Color() },
        uSunDirection: { value: new THREE.Vector3(0, 1, 0) },
        uStars: { value: 0 },
        uTime: this.time,
        uFlash: this.flash,
        uNoise: noiseUniform,
      },
      vertexShader: 'varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SKY_FRAGMENT,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), this.sky)
    dome.renderOrder = 4
    dome.frustumCulled = false
    this.group.add(dome)

    CLOUD_LEVELS.forEach((y, i) => {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uLight: { value: new THREE.Color() },
          uShade: { value: new THREE.Color() },
          uHorizon: this.sky.uniforms.uHorizon,
          uSunDirection: this.sky.uniforms.uSunDirection,
          uTime: this.time,
          uSeed: { value: i * 7.7 },
          uFlash: this.flash,
          uNoise: noiseUniform,
        },
        vertexShader: 'varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: CLOUD_FRAGMENT,
      })
      const layer = new THREE.Mesh(new THREE.PlaneGeometry(640, 640), material)
      layer.rotation.x = -Math.PI / 2
      layer.position.y = y
      layer.renderOrder = CLOUD_LEVELS.length - i
      this.clouds.push(material)
      this.group.add(layer)
    })

    // Lo lejano se dibuja al final para no calcular roca que las fichas van a tapar.
    const range = new THREE.Mesh(carved('range'), createRockMaterial({ snow: 0.62, scale: 0.09, color: 0x5c5a60 }))
    range.renderOrder = 3
    this.group.add(range)

    const rock = createRockMaterial({ snow: 0.34 })
    const spire = new THREE.Mesh(
      carved('spire'),
      rock,
    )
    spire.receiveShadow = true
    spire.renderOrder = 1
    this.group.add(spire)

    const throne = new THREE.Mesh(
      carved('throne'),
      rock,
    )
    throne.position.set(0, 0, -9.6)
    throne.receiveShadow = true
    throne.renderOrder = 1
    this.group.add(throne)
    this.facingThrone = throne.clone()
    this.facingThrone.position.z *= -1
    this.facingThrone.rotation.y = Math.PI
    this.facingThrone.visible = false
    this.group.add(this.facingThrone)

    this.arena = [spire, throne]

    this.wall = new THREE.Mesh(
      carved('wall'),
      createRockMaterial({ snow: 0.46, scale: 0.42, color: 0x625a54 }),
    )
    this.wall.position.set(-52, 0, -44)
    this.wall.renderOrder = 2
    this.group.add(this.wall)

    this.summit = new THREE.Mesh(
      carved('summit'),
      createRockMaterial({ snow: 0.58, scale: 0.16, color: 0x5c5a60 }),
    )
    this.summit.renderOrder = 2
    this.group.add(this.summit)

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.02
    this.sun.shadow.radius = 3.5
    const frustum = this.sun.shadow.camera
    frustum.left = -11
    frustum.right = 11
    frustum.top = 11
    frustum.bottom = -11
    frustum.near = 1
    frustum.far = 60
    this.lantern.position.set(-3, 11, 9)
    this.lantern.target.position.set(0.8, 0, -0.6)
    this.group.add(this.sun, this.sun.target, this.hemisphere, this.lantern, this.lantern.target)

    this.snow = new Snow()
    this.group.add(this.snow.points)
    scene.add(this.group)
    scene.fog = new THREE.FogExp2(0xffffff, 0.0044)
  }

  apply(palette: Palette, progress: number, atTop = false) {
    this.wall.visible = this.summit.visible = !atTop
    const sunDirection = new THREE.Vector3(-0.82, palette.sunHeight * 1.5, -0.34).normalize()
    const u = this.sky.uniforms
    u.uZenith.value.copy(palette.zenith)
    u.uHorizon.value.copy(palette.horizon)
    u.uSunColor.value.copy(palette.sun)
    u.uCloudShade.value.copy(palette.cloudShade)
    u.uSunDirection.value.copy(sunDirection)
    u.uStars.value = palette.stars
    for (const cloud of this.clouds) {
      cloud.uniforms.uLight.value.copy(palette.cloudLight)
      cloud.uniforms.uShade.value.copy(palette.cloudShade)
    }
    this.sun.color.copy(palette.sun)
    this.sun.intensity = palette.sunPower
    this.sun.position.copy(sunDirection).multiplyScalar(28)
    this.hemisphere.color.copy(palette.zenith).lerp(new THREE.Color(0xffffff), 0.4)
    this.hemisphere.groundColor.copy(palette.cloudShade)
    this.hemisphere.intensity = palette.ambient
    this.lantern.intensity = 14 + progress ** 2 * 62
    ;(this.scene.fog as THREE.FogExp2).color.copy(palette.horizon).lerp(palette.cloudShade, 0.25)
    this.snow.setAmount(palette.snow)
    this.summit.position.set(34 - progress * 20, -18, -230 + progress * 95)
    this.bakeEnvironment()
  }

  showArena(visible: boolean) {
    for (const rock of this.arena) rock.visible = visible
  }

  setDuel(duel: boolean) {
    this.facingThrone.visible = duel
  }

  private bakeEnvironment() {
    const scene = new THREE.Scene()
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), this.sky))
    const next = this.pmrem.fromScene(scene, 0.015)
    this.environment?.dispose()
    this.environment = next
    this.scene.environment = next.texture
    this.scene.environmentIntensity = 0.75
  }

  strike(power: number) {
    this.flash.value = power
  }

  update(dt: number, camera: THREE.Camera) {
    this.time.value += dt
    this.flash.value *= Math.exp(-dt * 7)
    this.snow.update(dt, camera)
  }
}

const SNOW_BOX = 26

class Snow {
  readonly points: THREE.Points
  readonly velocity = new THREE.Vector3(1.6, -1.5, 0.5)
  readonly restVelocity = new THREE.Vector3(1.6, -1.5, 0.5)
  private material: THREE.ShaderMaterial
  private offset = new THREE.Vector3()

  constructor() {
    const count = 1500
    const positions = new Float32Array(count * 3).map(() => Math.random() * SNOW_BOX)
    const sizes = new Float32Array(count).map(() => 0.35 + Math.random() ** 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uOffset: { value: this.offset },
        uCenter: { value: new THREE.Vector3() },
        uAmount: { value: 0.4 },
        uScale: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        uniform vec3 uOffset, uCenter;
        uniform float uAmount, uScale, uTime;
        varying float vAlpha;
        void main() {
          vec3 drift = vec3(sin(uTime + position.y * 3.0), 0.0, cos(uTime * 0.8 + position.x * 2.0)) * 0.35;
          vec3 p = mod(position + uOffset + drift - uCenter, ${SNOW_BOX}.0) - ${SNOW_BOX / 2}.0 + uCenter;
          vec4 view = viewMatrix * vec4(p, 1.0);
          float visible = step(fract(position.x * 7.13 + position.z * 3.7), min(uAmount, 1.0));
          vAlpha = visible * smoothstep(${SNOW_BOX / 2}.0, 6.0, -view.z) * smoothstep(1.6, 4.5, -view.z) * 0.85;
          gl_PointSize = aSize * uScale * (0.9 + max(uAmount - 1.0, 0.0)) / max(-view.z, 0.1);
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), smoothstep(0.5, 0.1, r) * vAlpha);
        }
      `,
    })
    this.points = new THREE.Points(geometry, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = 20
  }

  setAmount(amount: number) {
    this.material.uniforms.uAmount.value = amount
    this.restVelocity.set(1.6 + amount * 3.4, -1.4 - amount, 0.5 + amount)
    this.velocity.copy(this.restVelocity)
  }

  setPixelHeight(height: number) {
    this.material.uniforms.uScale.value = height * 0.075
  }

  update(dt: number, camera: THREE.Camera) {
    this.offset.addScaledVector(this.velocity, dt)
    this.material.uniforms.uTime.value += dt
    this.material.uniforms.uCenter.value.copy(camera.position)
  }
}
