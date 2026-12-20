class Config {
    static WIDTH = 210
    static HEIGHT = 297

    static MARGIN_LEFT = 6
    static MARGIN_RIGHT = 6
    static MARGIN_TOP = 10
    static MARGIN_BOTTOM = 6

    static GAP = 2

    static TAB_DEPTH = 5
    static TAB_MIN_DEPTH = .2
    static TAB_RATIO = .32

    static EPSILON = 1e-8
    static FLAT_EPSILON = 1e-10

    static CUT_COLOR = '#ff0000'
    static SCORE_COLOR = '#0000ff'

    static CUT_INDEX = 1
    static SCORE_INDEX = 5

    static get availableWidth() {
        return this.WIDTH
            - this.MARGIN_LEFT
            - this.MARGIN_RIGHT
    }

    static get availableHeight() {
        return this.HEIGHT
            - this.MARGIN_TOP
            - this.MARGIN_BOTTOM
    }
}


class Geometry {
    static sub(a, b) {
        return a.map((v, i) => v - b[i])
    }

    static add(a, b) {
        return a.map((v, i) => v + b[i])
    }

    static mul(a, k) {
        return a.map(v => v * k)
    }

    static dot(a, b) {
        return a.reduce(
            (sum, v, i) => sum + v * b[i],
            0
        )
    }

    static len(a) {
        return Math.hypot(...a)
    }

    static distance(a, b) {
        return this.len(this.sub(a, b))
    }

    static cross([x, y, z], [u, v, w]) {
        return [
            y * w - z * v,
            z * u - x * w,
            x * v - y * u
        ]
    }

    static turn(a, b, p) {
        return (b[0] - a[0]) * (p[1] - a[1])
            - (b[1] - a[1]) * (p[0] - a[0])
    }

    static rotate([x, y], angle) {
        const c = Math.cos(angle)
        const s = Math.sin(angle)

        return [
            x * c - y * s,
            x * s + y * c
        ]
    }

    static center(points) {
        return this.mul(
            points.reduce(
                (sum, p) => this.add(sum, p),
                [0, 0]
            ),
            1 / points.length
        )
    }

    static bounds(points) {
        let x = Infinity
        let y = Infinity
        let right = -Infinity
        let bottom = -Infinity

        for (const p of points) {
            x = Math.min(x, p[0])
            y = Math.min(y, p[1])
            right = Math.max(right, p[0])
            bottom = Math.max(bottom, p[1])
        }

        return {
            x,
            y,
            right,
            bottom,
            w: right - x,
            h: bottom - y
        }
    }

    static boundsOverlap(a, b) {
        const epsilon = Config.EPSILON

        return a.x < b.right - epsilon
            && a.right > b.x + epsilon
            && a.y < b.bottom - epsilon
            && a.bottom > b.y + epsilon
    }

    // Test counterclockwise convex polygons.
    // Shared vertices and boundaries are allowed.
    static overlaps(a, b) {
        for (const [p, q] of [[a, b], [b, a]]) {
            for (let i = 0; i < p.length; i++) {
                const v = p[i]
                const w = p[(i + 1) % p.length]

                const epsilon = Config.EPSILON
                    * this.distance(v, w)

                let separated = true

                for (const r of q) {
                    if (this.turn(v, w, r) > epsilon) {
                        separated = false
                        break
                    }
                }

                if (separated) return false
            }
        }

        return true
    }

    // Compute a convex hull using Andrew's monotone chain.
    static hull(points) {
        const sorted = points.slice().sort(
            (a, b) => a[0] - b[0] || a[1] - b[1]
        )

        const half = list => {
            const h = []

            for (const p of list) {
                while (
                    h.length > 1 &&
                    this.turn(h.at(-2), h.at(-1), p) <= 0
                ) {
                    h.pop()
                }

                h.push(p)
            }

            h.pop()

            return h
        }

        return half(sorted).concat(
            half(sorted.reverse())
        )
    }

    // Find valid oriented bounding boxes.
    static boxes(points) {
        const W = Config.availableWidth
        const H = Config.availableHeight

        const hull = this.hull(points)
        const angles = new Set([0, Math.PI / 2])

        const result = []

        for (let i = 0; i < hull.length; i++) {
            const [x, y] = this.sub(
                hull[(i + 1) % hull.length],
                hull[i]
            )

            const angle = -Math.atan2(y, x)

            angles.add(angle)
            angles.add(angle + Math.PI / 2)
        }

        const scan = () => {
            for (const t of angles) {
                const c = Math.cos(t)
                const s = Math.sin(t)

                let x = Infinity
                let y = Infinity
                let right = -Infinity
                let bottom = -Infinity

                for (const [px, py] of hull) {
                    const u = px * c - py * s
                    const v = px * s + py * c

                    x = Math.min(x, u)
                    y = Math.min(y, v)
                    right = Math.max(right, u)
                    bottom = Math.max(bottom, v)
                }

                const w = right - x
                const h = bottom - y

                if (
                    w <= W + Config.EPSILON &&
                    h <= H + Config.EPSILON
                ) {
                    result.push({
                        t,
                        x,
                        y,
                        w,
                        h,
                        area: w * h
                    })
                }
            }
        }

        scan()

        // Explore additional page-constrained rotations.
        if (!result.length && hull.length <= 16) {
            angles.clear()

            for (let i = 0; i < hull.length; i++) {
                for (const p of hull.slice(i + 1)) {
                    const [x, y] = this.sub(p, hull[i])

                    const length = Math.hypot(x, y)

                    if (!length) continue

                    for (const [limit, offset] of [
                        [W, 0],
                        [H, Math.PI / 2]
                    ]) {
                        const ratio = limit / length

                        if (ratio > 1) continue

                        for (const sign of [-1, 1]) {
                            angles.add(
                                offset
                                - Math.atan2(y, x)
                                + sign * Math.acos(ratio)
                            )
                        }
                    }
                }
            }

            scan()
        }

        return result.sort(
            (a, b) => a.area - b.area
        )
    }
}


class Glb extends Geometry {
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


class Pattern extends Geometry {
    constructor(faces, scale) {
        super()

        this.faces = faces.map(
            ({ points, material, mesh }, id) => ({
                id,
                p: points.map(p => Pattern.mul(p, scale)),
                material,
                mesh
            })
        )

        this.parts = []
        this.seams = 0
        this.ambiguous = 0
        this.missing = 0

        this.connect()
        this.unfoldAll()
        this.createTabs()
    }

    // Reconstruct edge adjacency within each mesh instance.
    connect() {
        const G = Pattern
        const groups = new Map()

        for (const face of this.faces) {
            const p = face.p

            const normal = G.cross(
                G.sub(p[1], p[0]),
                G.sub(p[2], p[0])
            )

            face.normal = G.mul(
                normal,
                1 / G.len(normal)
            )

            face.edges = p.map((a, i) => {
                const b = p[(i + 1) % 3]

                const key = face.mesh
                    + '|'
                    + [a.join(), b.join()].sort().join('|')

                if (!groups.has(key)) {
                    groups.set(key, [])
                }

                const edge = {
                    face,
                    i,
                    length: G.distance(a, b),
                    start: a.join(),
                    join: false,
                    flat: false,
                    mate: null,
                    tab: null,
                    id: null
                }

                groups.get(key).push(edge)

                return edge
            })
        }

        for (const list of groups.values()) {
            if (list.length < 2) continue

            const [a, b] = list

            // Preserve ambiguous or non-manifold geometry.
            if (
                list.length !== 2 ||
                a.start === b.start
            ) {
                this.ambiguous++
                continue
            }

            a.mate = b
            b.mate = a

            const cosine = G.dot(
                a.face.normal,
                b.face.normal
            )

            a.flat = b.flat = cosine
                > 1 - Config.FLAT_EPSILON
        }
    }

    // Start with the largest available triangles.
    unfoldAll() {
        const G = Pattern

        for (const face of this.faces) {
            const [a, b, c] = face.p

            face.area = G.len(
                G.cross(
                    G.sub(b, a),
                    G.sub(c, a)
                )
            ) / 2
        }

        const sorted = this.faces.slice().sort(
            (a, b) => b.area - a.area
        )

        for (const face of sorted) {
            if (!face.part) {
                this.grow(face)
            }
        }
    }

    // Preserve all three edge lengths during projection.
    unfold(edge, a, b) {
        const G = Pattern
        const { face, i, length } = edge

        const u = G.sub(
            face.p[(i + 1) % 3],
            face.p[i]
        )

        const v = G.sub(
            face.p[(i + 2) % 3],
            face.p[i]
        )

        const x = G.dot(u, v) / length
        const y = G.len(G.cross(u, v)) / length

        const direction = G.mul(
            G.sub(b, a),
            1 / G.distance(a, b)
        )

        const points = []

        points[i] = a
        points[(i + 1) % 3] = b

        points[(i + 2) % 3] = G.add(a, [
            direction[0] * x - direction[1] * y,
            direction[1] * x + direction[0] * y
        ])

        return points
    }

    // Reject intersections and oversized islands.
    fit(part, polygon) {
        const G = Pattern
        const bounds = G.bounds(polygon)

        for (const existing of part.polygons) {
            if (
                G.boundsOverlap(existing.bounds, bounds) &&
                G.overlaps(existing.points, polygon)
            ) {
                return false
            }
        }

        const points = part.hull.concat(polygon)
        const boxes = G.boxes(points)

        if (!boxes.length) return false

        part.boxes = boxes
        part.hull = G.hull(points)

        part.polygons.push({
            points: polygon,
            bounds
        })

        return true
    }

    // Grow an island using a prioritized edge frontier.
    grow(seed) {
        const part = {
            id: this.parts.length + 1,
            material: seed.material,
            faces: [],
            polygons: [],
            hull: [],
            boxes: []
        }

        const queue = []

        const insert = (face, points) => {
            face.part = part
            part.faces.push(face)

            face.edges.forEach((edge, i) => {
                edge.a = points[i]
                edge.b = points[(i + 1) % 3]

                const next = edge.mate?.face

                if (
                    next &&
                    !next.part &&
                    next.material === face.material
                ) {
                    queue.push(edge)
                }
            })
        }

        const first = seed.edges.reduce(
            (a, b) => a.length > b.length ? a : b
        )

        const polygon = this.unfold(
            first,
            [0, 0],
            [first.length, 0]
        )

        if (!this.fit(part, polygon)) {
            throw Error(
                'Triangle '
                + (seed.id + 1)
                + ' exceeds the A4 cutting area. '
                + 'Reduce the model size.'
            )
        }

        insert(seed, polygon)

        while (queue.length) {
            queue.sort((a, b) =>
                Number(a.flat) - Number(b.flat)
                || a.length - b.length
            )

            const edge = queue.pop()
            const mate = edge.mate

            if (mate.face.part) continue

            const candidate = this.unfold(
                mate,
                edge.b,
                edge.a
            )

            if (!this.fit(part, candidate)) {
                continue
            }

            edge.join = true
            mate.join = true

            insert(mate.face, candidate)
        }

        this.parts.push(part)
    }

    // Identify seams after all islands have been generated.
    createTabs() {
        const G = Pattern

        for (const face of this.faces) {
            for (const edge of face.edges) {
                const mate = edge.mate

                if (
                    !mate ||
                    edge.id ||
                    edge.join
                ) {
                    continue
                }

                if (
                    face.part === mate.face.part &&
                    G.distance(edge.a, mate.b) < 1e-7 &&
                    G.distance(edge.b, mate.a) < 1e-7
                ) {
                    edge.join = true
                    mate.join = true
                    continue
                }

                const id = ++this.seams

                edge.id = id
                mate.id = id

                if (!this.tab(edge, mate)) {
                    this.missing++
                }
            }
        }
    }

    // Try both sides of a seam with decreasing tab depths.
    tab(a, b) {
        const G = Pattern

        for (const factor of [1, .75, .5, .25, .125]) {
            for (const edge of [a, b]) {
                const depth = Math.min(
                    Config.TAB_DEPTH,
                    edge.length * Config.TAB_RATIO
                ) * factor

                if (depth < Config.TAB_MIN_DEPTH) {
                    continue
                }

                const [x, y] = G.mul(
                    G.sub(edge.b, edge.a),
                    depth / edge.length
                )

                const p = G.add(edge.a, [
                    x + y,
                    y - x
                ])

                const q = G.add(edge.b, [
                    y - x,
                    -x - y
                ])

                const polygon = [
                    edge.a,
                    p,
                    q,
                    edge.b
                ]

                if (this.fit(edge.face.part, polygon)) {
                    edge.tab = polygon
                    return true
                }
            }
        }

        return false
    }
}


class Layout {
    static pack(pattern) {
        const pages = []

        const parts = pattern.parts.slice().sort(
            (a, b) => b.boxes[0].area - a.boxes[0].area
        )

        for (const part of parts) {
            let best = null

            const search = page => {
                for (const rectangle of page.free) {
                    for (const box of part.boxes) {
                        const dx = rectangle.w - box.w - Config.GAP
                        const dy = rectangle.h - box.h - Config.GAP

                        if (
                            Math.min(dx, dy) < -Config.EPSILON
                        ) {
                            continue
                        }

                        const score = box.area
                            + Math.min(dx, dy) * 10

                        if (!best || score < best.score) {
                            best = {
                                page,
                                box,
                                rectangle,
                                score
                            }
                        }
                    }
                }
            }

            for (const page of pages) {
                if (page.material === part.material) {
                    search(page)
                }
            }

            if (!best) {
                const page = {
                    material: part.material,
                    items: [],
                    free: [{
                        x: Config.MARGIN_LEFT,
                        y: Config.MARGIN_TOP,
                        w: Config.availableWidth + Config.GAP,
                        h: Config.availableHeight + Config.GAP
                    }]
                }

                pages.push(page)

                search(page)
            }

            if (!best) {
                throw Error('Unable to fit an island on A4.')
            }

            const { page, box, rectangle } = best

            page.items.push({
                part,
                box,
                x: rectangle.x,
                y: rectangle.y
            })

            this.split(page, rectangle, box)
        }

        return pages.sort(
            (a, b) => a.material.localeCompare(
                b.material,
                undefined,
                { numeric: true }
            )
        )
    }

    // Split all intersecting free rectangles.
    static split(page, rectangle, box) {
        const right = rectangle.x
            + box.w
            + Config.GAP

        const bottom = rectangle.y
            + box.h
            + Config.GAP

        const free = []

        for (const area of page.free) {
            const u = area.x + area.w
            const v = area.y + area.h

            if (
                area.x >= right ||
                area.y >= bottom ||
                u <= rectangle.x ||
                v <= rectangle.y
            ) {
                free.push(area)
                continue
            }

            if (area.x < rectangle.x) {
                free.push({
                    ...area,
                    w: rectangle.x - area.x
                })
            }

            if (area.y < rectangle.y) {
                free.push({
                    ...area,
                    h: rectangle.y - area.y
                })
            }

            if (u > right) {
                free.push({
                    ...area,
                    x: right,
                    w: u - right
                })
            }

            if (v > bottom) {
                free.push({
                    ...area,
                    y: bottom,
                    h: v - bottom
                })
            }
        }

        // Remove contained and duplicate rectangles.
        page.free = free.filter((a, i) =>
            !free.some((b, j) =>
                i !== j &&
                b.x <= a.x &&
                b.y <= a.y &&
                b.x + b.w >= a.x + a.w &&
                b.y + b.h >= a.y + a.h &&
                (
                    j < i ||
                    b.w > a.w ||
                    b.h > a.h
                )
            )
        )
    }
}


class Drawing extends Geometry {
    constructor(page, index, materials) {
        super()

        this.name = 'P' + String(index + 1).padStart(3, '0')
        this.title = this.name + ' / ' + page.material

        this.score = []
        this.cut = []
        this.fills = []
        this.labels = []

        this.partCount = page.items.length

        const id = parseInt(page.material, 10) - 1

        const base = materials?.[id]
            ?.pbrMetallicRoughness
            ?.baseColorFactor

        // Convert linear RGB to sRGB.
        this.color = (base ?? [1, 1, 1])
            .slice(0, 3)
            .map(value => {
                const v = Math.max(0, Math.min(1, value))

                return v <= .0031308
                    ? 12.92 * v
                    : 1.055 * v ** (1 / 2.4) - .055
            })

        this.cssColor = 'rgb('
            + this.color.map(v => Math.round(v * 255)).join(',')
            + ')'

        const seen = new Set()
        const G = Drawing

        for (const { part, box, x, y } of page.items) {
            const map = p => G.add(
                G.rotate(p, box.t),
                [x - box.x, y - box.y]
            )

            for (const face of part.faces) {
                const points = face.edges.map(
                    edge => map(edge.a)
                )

                this.fills.push(points)

                const center = G.center(points)

                for (const edge of face.edges) {
                    if (
                        edge.join &&
                        (edge.flat || seen.has(edge.mate))
                    ) {
                        continue
                    }

                    seen.add(edge)

                    const a = map(edge.a)
                    const b = map(edge.b)

                    if (edge.join || edge.tab) {
                        this.score.push([a, b])
                    } else {
                        this.cut.push([a, b])
                    }

                    if (edge.tab) {
                        const tab = edge.tab.map(map)

                        this.cut.push(tab)
                        this.fills.push(tab)

                        this.label(
                            edge.id,
                            tab,
                            'tab',
                            part.id
                        )
                    } else if (edge.id) {
                        this.label(
                            edge.id,
                            [a, b, center],
                            edge.mate.tab ? 'target' : 'strip',
                            part.id
                        )
                    }
                }
            }
        }
    }

    // Fit identifiers inside their associated polygons.
    label(id, polygon, role, part) {
        const G = Drawing
        const [a, b] = polygon
        const [dx, dy] = G.sub(b, a)

        let angle = Math.atan2(dy, dx)

        if (angle > Math.PI / 2) {
            angle -= Math.PI
        }

        if (angle < -Math.PI / 2) {
            angle += Math.PI
        }

        const p = G.center(polygon)
        const text = String(id)

        const u = [
            Math.cos(angle),
            Math.sin(angle)
        ]

        const v = [-u[1], u[0]]

        let size = 3.2

        polygon.forEach((q, i) => {
            const r = polygon[
                (i + 1) % polygon.length
            ]

            const n = [
                q[1] - r[1],
                r[0] - q[0]
            ]

            const extent = Math.abs(G.dot(n, u))
                * (.31 * text.length + .11)
                + Math.abs(G.dot(n, v)) * .5

            if (extent) {
                size = Math.min(
                    size,
                    Math.abs(
                        G.dot(n, G.sub(p, q))
                    ) / extent
                )
            }
        })

        this.labels.push({
            id,
            p,
            angle,
            size,
            role,
            part
        })
    }

    // Generate an internal browser preview.
    preview() {
        const w = Config.WIDTH
        const h = Config.HEIGHT

        const group = (color, lines) => {
            return lines.map(line => {
                const points = line.map(
                    p => p.map(n => n.toFixed(5)).join(',')
                ).join(' ')

                return `<polyline
          fill="none"
          stroke="${color}"
          stroke-width=".35"
          points="${points}"/>`
            }).join('')
        }

        return `<svg
      xmlns="http://www.w3.org/2000/svg"
      width="${w}mm"
      height="${h}mm"
      viewBox="0 0 ${w} ${h}">
      ${group(Config.SCORE_COLOR, this.score)}
      ${group(Config.CUT_COLOR, this.cut)}
    </svg>`
    }
}


class Dxf {
    static generate(drawing) {
        const rows = [
            0, 'SECTION',
            2, 'HEADER',

            9, '$ACADVER',
            1, 'AC1015',

            9, '$INSUNITS',
            70, 4,

            9, '$MEASUREMENT',
            70, 1,

            9, '$EXTMIN',
            10, 0,
            20, 0,
            30, 0,

            9, '$EXTMAX',
            10, Config.WIDTH,
            20, Config.HEIGHT,
            30, 0,

            0, 'ENDSEC',

            0, 'SECTION',
            2, 'TABLES',

            0, 'TABLE',
            2, 'LTYPE',
            70, 1,

            0, 'LTYPE',
            2, 'CONTINUOUS',
            70, 0,
            3, 'Solid line',
            72, 65,
            73, 0,
            40, 0,

            0, 'ENDTAB',

            0, 'TABLE',
            2, 'LAYER',
            70, 3,

            0, 'LAYER',
            2, '0',
            70, 0,
            62, 7,
            6, 'CONTINUOUS'
        ]

        const layers = [
            [
                'SCORE',
                Config.SCORE_INDEX,
                drawing.score
            ],
            [
                'CUT',
                Config.CUT_INDEX,
                drawing.cut
            ]
        ]

        for (const [name, color] of layers) {
            rows.push(
                0, 'LAYER',
                2, name,
                70, 0,
                62, color,
                6, 'CONTINUOUS'
            )
        }

        rows.push(
            0, 'ENDTAB',
            0, 'ENDSEC',

            0, 'SECTION',
            2, 'BLOCKS',
            0, 'ENDSEC',

            0, 'SECTION',
            2, 'ENTITIES'
        )

        // Emit scoring paths before cutting paths.
        for (const [name, color, lines] of layers) {
            for (const line of lines) {
                for (let i = 1; i < line.length; i++) {
                    const a = line[i - 1]
                    const b = line[i]

                    if (
                        Geometry.distance(a, b) < Config.EPSILON
                    ) {
                        continue
                    }

                    rows.push(
                        0, 'LINE',

                        8, name,
                        62, color,
                        6, 'CONTINUOUS',

                        10, a[0].toFixed(6),
                        20, (Config.HEIGHT - a[1]).toFixed(6),
                        30, 0,

                        11, b[0].toFixed(6),
                        21, (Config.HEIGHT - b[1]).toFixed(6),
                        31, 0
                    )
                }
            }
        }

        rows.push(
            0, 'ENDSEC',
            0, 'EOF',
            ''
        )

        return rows.join('\r\n')
    }
}


class Pdf {
    constructor() {
        this.objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
        ]

        this.kids = []
        this.index = new Map()
    }

    static generate(drawings) {
        const pdf = new Pdf()

        for (const drawing of drawings) {
            pdf.addDrawing(drawing)
        }

        pdf.addIndex()

        return pdf.build()
    }

    format(value) {
        return value.toFixed(6)
    }

    // Append a vector page to the document.
    addPage(stream) {
        const k = 72 / 25.4
        const id = this.objects.length + 1

        this.kids.push(id + ' 0 R')

        const width = this.format(Config.WIDTH * k)
        const height = this.format(Config.HEIGHT * k)

        const body = 'q '
            + this.format(k)
            + ' 0 0 '
            + this.format(k)
            + ' 0 0 cm\n'
            + stream
            + 'Q\n'

        this.objects.push(
            '<< /Type /Page /Parent 2 0 R '
            + '/MediaBox [0 0 '
            + width
            + ' '
            + height
            + '] '
            + '/Resources << /Font << /F 3 0 R >> >> '
            + '/Contents '
            + (id + 1)
            + ' 0 R >>'
        )

        this.objects.push(
            '<< /Length '
            + body.length
            + ' >>\nstream\n'
            + body
            + 'endstream'
        )
    }

    text(text, x, y, size) {
        const safe = String(text)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^ -~]/g, '?')

        const hex = Array.from(
            safe,
            c => c.charCodeAt(0).toString(16)
        ).join('')

        return '0 g BT /F '
            + size
            + ' Tf '
            + x
            + ' '
            + (Config.HEIGHT - y)
            + ' Td <'
            + hex
            + '> Tj ET\n'
    }

    path(points) {
        return points.map(
            ([x, y], i) =>
                this.format(x)
                + ' '
                + this.format(Config.HEIGHT - y)
                + (i ? ' l ' : ' m ')
        ).join('')
    }

    addDrawing(drawing) {
        let stream = this.text(
            drawing.title.slice(0, 75),
            6,
            6,
            3
        )

        const rgb = drawing.color.map(
            value => this.format(value)
        ).join(' ')

        // Fill faces and glue tabs with the material color.
        stream += rgb
            + ' rg '
            + rgb
            + ' RG 1 j 0.06 w\n'

        for (const polygon of drawing.fills) {
            stream += this.path(polygon) + 'h B\n'
        }

        // Draw solid black contours with white outlines.
        for (const line of drawing.cut) {
            stream += this.path(line)
                + '1 G .48 w S '
                + this.path(line)
                + '0 G .24 w S\n'
        }

        // Draw alternating black and white fold lines.
        for (const line of drawing.score) {
            stream += '[] 0 d 1 G .36 w '
                + this.path(line)
                + 'S [1.2 1.2] 0 d 0 G '
                + this.path(line)
                + 'S\n'
        }

        stream += '[] 0 d 0 g 1 G\n'

        for (const label of drawing.labels) {
            if (!this.index.has(label.id)) {
                this.index.set(label.id, [])
            }

            this.index.get(label.id).push({
                name: drawing.name,
                role: label.role,
                part: label.part
            })

            stream += this.identifier(label)
        }

        this.addPage(stream)
    }

    // Draw black identifiers with white outlines.
    identifier(label) {
        const { id, p, angle, size } = label

        if (size <= 0) return ''

        const c = Math.cos(angle)
        const t = Math.sin(angle)

        const matrix = [
            c,
            -t,
            t,
            c,
            p[0],
            Config.HEIGHT - p[1]
        ].map(value => this.format(value)).join(' ')

        const x = -.278 * String(id).length * size
        const y = -.35 * size

        const text = 'BT /F '
            + this.format(size)
            + ' Tf '
            + this.format(x)
            + ' '
            + this.format(y)
            + ' Td ('
            + id
            + ') Tj ET\n'

        return 'q '
            + matrix
            + ' cm '
            + this.format(size * .16)
            + ' w 1 G 0 g 1 j '
            + 'BT 1 Tr ET\n'
            + text
            + 'BT 0 Tr ET\n'
            + text
            + 'Q\n'
    }

    // Generate a seam lookup index.
    addIndex() {
        const rows = [...this.index].sort(
            (a, b) => a[0] - b[0]
        )

        const columns = 3

        const count = Math.floor(
            (Config.HEIGHT - 28) / 5
        )

        for (
            let start = 0;
            start < rows.length;
            start += count * columns
        ) {
            let stream = this.text(
                'Assembly guide',
                6,
                9,
                4.5
            )

            stream += this.text(
                'Number / Tab > Target / Strip = separate glue strip required',
                6,
                15,
                2.7
            )

            rows
                .slice(start, start + count * columns)
                .forEach(([id, pair], i) => {
                    const tab = pair.find(
                        entry => entry.role === 'tab'
                    )

                    const target = pair.find(
                        entry => entry.role === 'target'
                    )

                    const reference = tab && target
                        ? tab.name + ' > ' + target.name
                        : 'Strip '
                        + pair.map(entry => entry.name).join(' / ')

                    const x = 6
                        + Math.floor(i / count)
                        * (Config.WIDTH - 12)
                        / columns

                    const y = 23 + i % count * 5

                    stream += this.text(
                        id + '    ' + reference,
                        x,
                        y,
                        2.7
                    )
                })

            this.addPage(stream)
        }
    }

    build() {
        this.objects[1] = '<< /Type /Pages /Count '
            + this.kids.length
            + ' /Kids ['
            + this.kids.join(' ')
            + '] >>'

        let output = '%PDF-1.4\n'

        let xref = 'xref\n0 '
            + (this.objects.length + 1)
            + '\n0000000000 65535 f \n'

        this.objects.forEach((object, i) => {
            xref += String(output.length).padStart(10, '0')
                + ' 00000 n \n'

            output += (i + 1)
                + ' 0 obj\n'
                + object
                + '\nendobj\n'
        })

        return output
            + xref
            + 'trailer\n<< /Size '
            + (this.objects.length + 1)
            + ' /Root 1 0 R >>\nstartxref\n'
            + output.length
            + '\n%%EOF'
    }
}


class App {
    static {
        window.addEventListener(
            'DOMContentLoaded',
            () => new App()
        )
    }

    constructor() {
        for (const id of [
            'file',
            'drop',
            'axis',
            'size',
            'status',
            'info',
            'form',
            'output'
        ]) {
            this[id] = document.getElementById(id)
        }

        this.button = document.getElementById('generate')

        this.urls = []
        this.model = null
        this.filename = ''

        this.file.onchange = () => {
            this.load(this.file.files[0])
            this.file.value = ''
        }

        this.drop.ondragover = event => {
            event.preventDefault()
            this.drop.classList.add('active')
        }

        this.drop.ondragleave = () => {
            this.drop.classList.remove('active')
        }

        this.drop.ondrop = event => {
            event.preventDefault()

            this.drop.classList.remove('active')

            this.load(event.dataTransfer.files[0])
        }

        this.axis.onchange = () => {
            this.resetSize()
        }

        this.form.oninput = () => {
            this.clear()
        }

        this.form.onsubmit = event => {
            event.preventDefault()
            this.generate()
        }
    }

    clear() {
        this.output.replaceChildren()

        this.urls.forEach(url => {
            URL.revokeObjectURL(url)
        })

        this.urls = []

        this.message('')
    }

    message(text, type = '') {
        this.status.textContent = text
        this.status.className = type
    }

    resetSize() {
        if (!this.model) return

        const dimension = this.model.size[
            this.axis.value
        ]

        this.size.value = Number(
            (dimension * 100).toPrecision(8)
        )
    }

    sanitize(value) {
        return value
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
    }

    async load(file) {
        if (!file) return

        this.clear()

        this.model = null
        this.filename = ''

        this.button.disabled = true
        this.info.textContent = ''
        this.size.value = ''

        const token = this.token = Symbol()

        try {
            if (!file.name.toLowerCase().endsWith('.glb')) {
                throw Error('Only GLB files are supported.')
            }

            this.message('Loading model...')

            const buffer = await file.arrayBuffer()

            if (token !== this.token) return

            this.model = new Glb(buffer)

            this.filename = this.sanitize(
                file.name.replace(/\.glb$/i, '')
            ) || 'Model'

            const dimensions = this.model.size
                .map(n => +(n * 100).toFixed(4))
                .join(' × ')

            const materials = new Set(
                this.model.faces.map(face => face.material)
            )

            this.info.textContent = [
                file.name,
                dimensions + ' cm',
                this.model.faces.length + ' triangles',
                materials.size + ' materials'
            ].join(' · ')

            if (!this.model.size[this.axis.value]) {
                this.axis.value = this.model.size.findIndex(
                    n => n > 0
                )
            }

            this.resetSize()

            this.button.disabled = false

            this.message('')
        } catch (error) {
            if (token === this.token) {
                this.message(error.message, 'error')
            }
        }
    }

    createUrl(data, type) {
        const blob = new Blob([data], { type })
        const url = URL.createObjectURL(blob)

        this.urls.push(url)

        return url
    }

    link(name, data, type) {
        const a = document.createElement('a')

        a.href = this.createUrl(data, type)
        a.download = name
        a.textContent = name

        return a
    }

    preview(drawing) {
        const img = document.createElement('img')

        img.src = this.createUrl(
            drawing.preview(),
            'image/svg+xml'
        )

        img.alt = drawing.title
        img.loading = 'lazy'

        return img
    }

    createPage(drawing, page) {
        const material = this.sanitize(
            page.material.replace(/^\d+\s+/, '')
        ) || 'Paper'

        const filename = [
            this.filename,
            drawing.name,
            material
        ].join('-')

        const card = document.createElement('article')
        const title = document.createElement('strong')
        const color = document.createElement('span')

        color.style.backgroundColor = drawing.cssColor

        title.append(
            color,
            document.createTextNode(drawing.title)
        )

        const link = this.link(
            filename + '.dxf',
            Dxf.generate(drawing),
            'application/dxf'
        )

        link.append(this.preview(drawing))

        const details = document.createElement('p')

        details.textContent = [
            drawing.partCount + ' parts',
            drawing.cut.length + ' cut paths',
            drawing.score.length + ' score paths'
        ].join(' · ')

        card.append(
            title,
            link,
            details
        )

        return card
    }

    async generate() {
        this.clear()

        if (!this.model) {
            this.message('Import a GLB first.', 'error')
            return
        }

        const token = this.token

        this.button.disabled = true

        this.message('Generating paper model...')

        // Allow the browser to update the interface.
        await new Promise(resolve => {
            setTimeout(resolve, 30)
        })

        if (token !== this.token) return

        try {
            const dimension = this.model.size[
                this.axis.value
            ]

            const target = this.size.valueAsNumber

            if (
                !Number.isFinite(target) ||
                target <= 0 ||
                dimension <= 0
            ) {
                throw Error('Invalid model dimensions.')
            }

            const scale = target * 10 / dimension

            const pattern = new Pattern(
                this.model.faces,
                scale
            )

            const pages = Layout.pack(pattern)

            const drawings = pages.map(
                (page, index) => new Drawing(
                    page,
                    index,
                    this.model.doc.materials
                )
            )

            const guide = this.link(
                this.filename + '-Assembly.pdf',
                Pdf.generate(drawings),
                'application/pdf'
            )

            guide.className = 'guide'

            this.output.append(guide)

            drawings.forEach((drawing, index) => {
                this.output.append(
                    this.createPage(
                        drawing,
                        pages[index]
                    )
                )
            })

            const messages = [
                pages.length + ' A4 sheets',
                pattern.parts.length + ' parts',
                pattern.seams + ' seams'
            ]

            if (this.model.degenerate) {
                messages.push(
                    this.model.degenerate
                    + ' degenerate triangles removed'
                )
            }

            if (pattern.ambiguous) {
                messages.push(
                    pattern.ambiguous
                    + ' ambiguous edges'
                )
            }

            if (pattern.missing) {
                messages.push(
                    pattern.missing
                    + ' seams without tabs'
                )
            }

            const warning = pattern.ambiguous
                || pattern.missing

            this.message(
                messages.join(' · '),
                warning ? 'warning' : ''
            )
        } catch (error) {
            this.clear()

            this.message(
                error.message,
                'error'
            )
        } finally {
            if (token === this.token) {
                this.button.disabled = false
            }
        }
    }
}