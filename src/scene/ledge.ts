import * as THREE from 'three'
import { carved } from './carving'
import type { Fx } from './fx'
import { createRockMaterial } from './materials'
import { crackedSlab } from './rocks'

interface Block {
  mesh: THREE.Mesh
  home: THREE.Vector3
  distance: number
  state: 'fixed' | 'loose' | 'gone'
  velocity: THREE.Vector3
  spin: THREE.Vector3
}

export class Ledge {
  readonly group = new THREE.Group()
  private blocks: Block[] = []
  private needle: THREE.Mesh
  private needleVelocity = -1
  private material = createRockMaterial({ snow: 0.2, scale: 1.5, color: 0x6a5f56 })
  private tremor = 0
  remaining = 3

  constructor(private fx: Fx) {
    for (const { center, geometry } of crackedSlab(17, 1.95, 1.1)) {
      const mesh = new THREE.Mesh(geometry, this.material)
      mesh.castShadow = mesh.receiveShadow = true
      this.group.add(mesh)
      this.blocks.push({
        mesh, home: center, distance: center.length(), state: 'fixed',
        velocity: new THREE.Vector3(), spin: new THREE.Vector3(),
      })
    }
    this.needle = new THREE.Mesh(carved('needle'), this.material)
    this.needle.castShadow = true
    this.group.add(this.needle)
    this.reset()
  }

  reset() {
    this.remaining = 3
    this.needleVelocity = -1
    this.needle.position.y = 0
    this.needle.visible = true
    for (const block of this.blocks) {
      block.state = 'fixed'
      block.mesh.visible = true
      block.mesh.position.copy(block.home)
      block.mesh.rotation.set(0, 0, 0)
      block.velocity.set(0, 0, 0)
    }
  }

  // Deja la cornisa como debe verse con ese número de apoyos, sin animar.
  restore(footholds: number) {
    this.reset()
    this.remaining = footholds
    for (const block of this.victims(footholds)) {
      block.state = 'gone'
      block.mesh.visible = false
    }
    this.openCracks(footholds)
  }

  async break(footholds: number) {
    const { anim, dust } = this.fx
    this.tremor = 1
    this.remaining = Math.min(this.remaining, footholds)
    const falling = this.victims(footholds).filter((b) => b.state === 'fixed')
    falling.sort((a, b) => b.distance - a.distance)
    if (footholds === 0) this.needleVelocity = 0
    for (const block of falling) {
      const world = block.mesh.getWorldPosition(new THREE.Vector3())
      dust.burst(world, 7, 1.2, 0.8, { color: 0xa89a8a, size: 0.4, grow: 1.2, life: 1.1, alpha: 0.4 })
      block.state = 'loose'
      const outward = block.home.clone().setY(0).normalize()
      block.velocity.copy(outward).multiplyScalar(0.7).setY(-0.4)
      block.spin.set(outward.z, (Math.random() - 0.5) * 0.6, -outward.x).multiplyScalar(0.9 + Math.random() * 1.6)
      await anim.wait(footholds === 0 ? 0 : 0.07)
    }
    this.openCracks(footholds)
  }

  private victims(footholds: number) {
    if (footholds >= 3) return []
    if (footholds === 2) return this.blocks.filter((b) => b.distance > 1.3 && b.home.x + b.home.z * 1.3 > 0.2)
    if (footholds === 1) return this.blocks.filter((b) => b.distance > 0.35)
    return this.blocks
  }

  private openCracks(footholds: number) {
    if (footholds !== 2) return
    for (const block of this.blocks) {
      if (block.state !== 'fixed' || block.distance < 0.35) continue
      block.mesh.position.copy(block.home).multiplyScalar(1.05)
      block.mesh.position.y = -0.03 - Math.random() * 0.06
      block.mesh.rotation.set((Math.random() - 0.5) * 0.09, 0, (Math.random() - 0.5) * 0.09)
    }
  }

  update(dt: number) {
    this.tremor = Math.max(0, this.tremor - dt * 1.4)
    this.group.rotation.z = Math.sin(performance.now() * 0.05) * 0.012 * this.tremor
    for (const block of this.blocks) {
      if (block.state !== 'loose') continue
      block.velocity.y -= 12 * dt
      block.mesh.position.addScaledVector(block.velocity, dt)
      block.mesh.rotation.x += block.spin.x * dt
      block.mesh.rotation.y += block.spin.y * dt
      block.mesh.rotation.z += block.spin.z * dt
      if (block.mesh.position.y < -60) {
        block.state = 'gone'
        block.mesh.visible = false
      }
    }
    if (this.needleVelocity >= 0 && this.needle.visible) {
      this.needleVelocity += 9 * dt
      this.needle.position.y -= this.needleVelocity * dt
      if (this.needle.position.y < -70) this.needle.visible = false
    }
  }
}
