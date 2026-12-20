import Geometry from './Geometry.js'

export default class Glb extends Geometry {
    constructor(buffer) {
        super()

        if (buffer.byteLength < 28) {
            throw Error('Invalid GLB file.')
        }

        const view = new DataView(buffer)
        const word = i => view.getUint32(i, true)

        if (
            word(0) !== 0x46546c67 ||
            word(4) !== 2 ||
            word(8) !== buffer.byteLength ||
            word(16) !== 0x4e4f534a
        ) {
            throw Error('Invalid GLB 2.0 file.')
        }

        const end = 20 + word(12)

        this.doc = JSON.parse(
            new TextDecoder().decode(
                new Uint8Array(buffer, 20, end - 20)
            )
        )

        if (
            end + 8 > buffer.byteLength ||
            word(end + 4) !== 0x004e4942
        ) {
            throw Error('Missing binary data.')
        }

        this.data = new DataView(
            buffer,
            end + 8,
            word(end)
        )

        this.faces = []
        this.min = [Infinity, Infinity, Infinity]
        this.max = [-Infinity, -Infinity, -Infinity]

        this.count = 0
        this.degenerate = 0

        const scene = this.doc.scenes?.[
            this.doc.scene ?? 0
        ]

        if (!scene) {
            throw Error('Missing GLB scene.')
        }

        for (const id of scene.nodes ?? []) {
            this.visit(id, p => p)
        }

        if (!this.faces.length) {
            throw Error('No valid triangles found.')
        }

        this.size = Glb.sub(this.max, this.min)
    }

    // Read indexed or interleaved binary data.
    reader(id, type) {
        const accessor = this.doc.accessors[id]

        const bufferView = this.doc.bufferViews?.[
            accessor.bufferView
        ]

        const [method, bytes] = ({
            5121: ['getUint8', 1],
            5123: ['getUint16', 2],
            5125: ['getUint32', 4],
            5126: ['getFloat32', 4]
        })[accessor.componentType] ?? []

        if (
            !bufferView ||
            bufferView.buffer !== 0 ||
            accessor.sparse ||
            bufferView.extensions?.EXT_meshopt_compression ||
            accessor.type !== type ||
            !method ||
            (type === 'VEC3') !== (method === 'getFloat32')
        ) {
            throw Error('Unsupported or compressed GLB accessor.')
        }

        const stride = bufferView.byteStride
            ?? bytes * (type === 'VEC3' ? 3 : 1)

        return (i, k = 0) => {
            const offset = (accessor.byteOffset ?? 0)
                + stride * i
                + k * bytes

            if (
                i < 0 ||
                i >= accessor.count ||
                offset + bytes > bufferView.byteLength
            ) {
                throw Error('Invalid GLB accessor index.')
            }

            return this.data[method](
                (bufferView.byteOffset ?? 0) + offset,
                true
            )
        }
    }

    // Apply the complete node hierarchy.
    visit(id, parent) {
        const G = Glb
        const node = this.doc.nodes[id]
        const matrix = node.matrix

        const [x, y, z, w] = node.rotation
            ?? [0, 0, 0, 1]

        const axis = [x, y, z]

        const world = p => {
            if (matrix) {
                return parent(
                    [0, 1, 2].map(i =>
                        matrix[i] * p[0]
                        + matrix[i + 4] * p[1]
                        + matrix[i + 8] * p[2]
                        + matrix[i + 12]
                    )
                )
            }

            const v = p.map(
                (n, i) => n * (node.scale?.[i] ?? 1)
            )

            const t = G.mul(G.cross(axis, v), 2)

            const rotated = G.add(
                v,
                G.add(
                    G.mul(t, w),
                    G.cross(axis, t)
                )
            )

            return parent(
                G.add(
                    rotated,
                    node.translation ?? [0, 0, 0]
                )
            )
        }

        if (
            node.skin != null ||
            node.extensions?.EXT_mesh_gpu_instancing
        ) {
            throw Error(
                'Apply modifiers and realize instances before export.'
            )
        }

        if (node.mesh != null) {
            const mesh = this.count++

            for (const primitive of this.doc.meshes[node.mesh].primitives) {
                this.readPrimitive(
                    primitive,
                    mesh,
                    world
                )
            }
        }

        for (const child of node.children ?? []) {
            this.visit(child, world)
        }
    }

    readPrimitive(primitive, mesh, world) {
        const G = Glb
        const mode = primitive.mode ?? 4

        // Ignore points and loose edges.
        if (mode < 4) return

        if (mode > 6) {
            throw Error('Unsupported primitive mode.')
        }

        if (
            primitive.targets ||
            primitive.extensions?.KHR_draco_mesh_compression
        ) {
            throw Error(
                'Export without morph targets or Draco compression.'
            )
        }

        const position = this.reader(
            primitive.attributes.POSITION,
            'VEC3'
        )

        const index = primitive.indices == null
            ? i => i
            : this.reader(primitive.indices, 'SCALAR')

        const count = this.doc.accessors[
            primitive.indices
            ?? primitive.attributes.POSITION
        ].count

        const material = primitive.material == null
            ? 'Default'
            : (primitive.material + 1)
            + ' '
            + (this.doc.materials[primitive.material].name ?? 'Paper')

        const vertices = new Map()

        const point = i => {
            const j = index(i)

            if (!vertices.has(j)) {
                const p = world([
                    position(j),
                    position(j, 1),
                    position(j, 2)
                ])

                if (!p.every(Number.isFinite)) {
                    throw Error('Invalid vertex coordinates.')
                }

                vertices.set(j, p)
            }

            return vertices.get(j)
        }

        // Support triangles, triangle strips and triangle fans.
        for (
            let i = 2;
            i < count;
            i += mode === 4 ? 3 : 1
        ) {
            const points = [
                point(mode === 6 ? 0 : i - 2),
                point(i - 1),
                point(i)
            ]

            if (mode === 5 && i % 2) {
                points.reverse()
            }

            const [a, b, c] = points

            const normal = G.cross(
                G.sub(b, a),
                G.sub(c, a)
            )

            if (!G.len(normal)) {
                this.degenerate++
                continue
            }

            for (const vertex of points) {
                vertex.forEach((value, k) => {
                    this.min[k] = Math.min(
                        this.min[k],
                        value
                    )

                    this.max[k] = Math.max(
                        this.max[k],
                        value
                    )
                })
            }

            this.faces.push({
                points,
                material,
                mesh
            })
        }
    }
}
