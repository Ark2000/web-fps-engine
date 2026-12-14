import { openLab } from './driver.mjs'
const { start, read, close } = await openLab()
try {
  await start()
  console.log(
    await read(() => {
      const g = qa
      g.start(true)
      g.equip('torch')
      advance(0.81)
      const count = (root) => {
        let nodes = 0,
          materials = new Set(),
          meshes = 0,
          tris = 0,
          sprite = 0,
          tex = new Set(),
          texCount = 0,
          simple = 0,
          unlit = 0,
          alpha = 0
        root.traverseVisible((o) => {
          nodes++
          if (o.isMesh || o.isSprite) {
            if (o.isSprite) sprite++
            const m = o.material
            meshes++
            materials.add(m)
            if (m.map) {
              tex.add(m.map)
              texCount++
            }
            if (m.transparent) alpha++
            if (m.isMeshBasicMaterial) unlit++
            if (!m.map && !m.transparent) simple++
            tris += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3
          }
        })
        return [nodes, meshes, tris, sprite, materials.size, tex.size, texCount, simple, unlit, alpha]
      }
      return {
        stats: 'nodes meshes tris sprite materials tex texCount simple unlit alpha',
        scene: count(g.o.scene),
        static: count(g.lab.static),
        moving: count(g.lab.moving),
        body: count(g.body.root),
        reels: count(g.lab.reels[0]),
        objects: Object.fromEntries(
          Object.entries(g.lab.live)
            .filter(([, o]) => o.isObject3D)
            .map(([id, o]) => [id, count(o)]),
        ),
      }
    }),
  )
} finally {
  await close()
}
