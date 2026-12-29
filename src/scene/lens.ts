import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

const COPY_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }'

// Suma el brillo y corrige el color en un solo paso, para no volver a escribir sobre el lienzo con antialias.
export class Lens {
  glow = true
  private target: THREE.WebGLRenderTarget
  private bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.65, 0.95)
  private quad = new FullScreenQuad()
  private finish = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tScene: { value: null }, tGlow: { value: null }, uGlow: { value: 1 } },
    vertexShader: COPY_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tScene, tGlow;
      uniform float uGlow;
      void main() {
        gl_FragColor = vec4(texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb * uGlow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  constructor(private renderer: THREE.WebGLRenderer, samples: number) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, resolveDepthBuffer: false })
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height)
    this.bloom.setSize(width, height)
  }

  // Compila apuntando al lienzo intermedio: three genera otro programa distinto si el destino es la pantalla.
  async warmUp(scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer.setRenderTarget(this.target)
    const ready = this.renderer.compileAsync(scene, camera)
    this.renderer.setRenderTarget(null)
    await ready
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer.setRenderTarget(this.target)
    this.renderer.render(scene, camera)
    if (this.glow) this.spreadGlow()
    const { uniforms } = this.finish
    uniforms.tScene.value = this.target.texture
    uniforms.tGlow.value = this.bloom.renderTargetsHorizontal[0].texture
    uniforms.uGlow.value = this.glow ? 1 : 0
    this.draw(this.finish, null)
  }

  private spreadGlow() {
    const { bloom } = this
    const { uniforms } = bloom.materialHighPassFilter
    uniforms.tDiffuse.value = this.target.texture
    uniforms.luminosityThreshold.value = bloom.threshold
    this.draw(bloom.materialHighPassFilter, bloom.renderTargetBright)
    let source = bloom.renderTargetBright
    bloom.separableBlurMaterials.forEach((blur, i) => {
      const across = bloom.renderTargetsHorizontal[i], down = bloom.renderTargetsVertical[i]
      blur.uniforms.colorTexture.value = source.texture
      blur.uniforms.direction.value = ACROSS
      this.draw(blur, across)
      blur.uniforms.colorTexture.value = across.texture
      blur.uniforms.direction.value = DOWN
      this.draw(blur, down)
      source = down
    })
    const mix = bloom.compositeMaterial
    mix.uniforms.bloomStrength.value = bloom.strength
    mix.uniforms.bloomRadius.value = bloom.radius
    mix.uniforms.bloomTintColors.value = bloom.bloomTintColors
    this.draw(mix, bloom.renderTargetsHorizontal[0])
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.quad.render(this.renderer)
  }
}

const ACROSS = new THREE.Vector2(1, 0)
const DOWN = new THREE.Vector2(0, 1)
