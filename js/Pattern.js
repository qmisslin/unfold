import Config from './Config.js'
import Geometry from './Geometry.js'

export default class Pattern extends Geometry {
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
        this.fullTabs = 0
        this.failures = []

        this.createTabs()

        console.info(
            'Full triangle tabs:',
            this.fullTabs
        )

        if (this.failures.length) {
            console.table(this.failures)
        }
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

            a.flat = b.flat = cosine >= Config.flatCosine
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
    fit(part, polygon, rejected) {
        const G = Pattern
        const bounds = G.bounds(polygon)

        for (const existing of part.polygons) {
            if (
                G.boundsOverlap(existing.bounds, bounds) &&
                G.overlaps(existing.points, polygon)
            ) {
                rejected?.add('Overlap')
                return false
            }
        }

        const points = part.hull.concat(polygon)
        const boxes = G.boxes(points)

        if (!boxes.length) {
            rejected?.add('A4 limit')
            return false
        }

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
                    G.distance(edge.a, mate.b) <= Config.EDGE_EPSILON &&
                    G.distance(edge.b, mate.a) <= Config.EDGE_EPSILON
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



    // Prefer usable tabs, then full triangles, then small tabs.
    tab(a, b) {
        const candidates = []
        const full = []
        const rejected = new Set()

        for (const edge of [a, b]) {
            // Generate conventional clipped tabs.
            for (const factor of Config.TAB_FACTORS) {
                const shape = this.tabShape(edge, factor)

                if (shape) {
                    candidates.push(shape)
                }
            }

            // Reproduce the complete destination triangle.
            const { mate } = edge

            const points = this.unfold(
                mate,
                edge.b,
                edge.a
            )

            const tip = points[
                (mate.i + 2) % 3
            ]

            full.push({
                edge,
                polygon: [
                    edge.a,
                    tip,
                    edge.b
                ],
                area: mate.face.area,
                full: true
            })
        }

        // Identify tabs with insufficient glue surface.
        const small = shape =>
            shape.depth < Config.TAB_TARGET_DEPTH ||
            shape.area < Config.TAB_TARGET_AREA

        const byArea = (a, b) => b.area - a.area

        candidates.sort(byArea)
        full.sort(byArea)

        // Preserve conventional tabs when their size is sufficient.
        const options = [
            ...candidates.filter(shape => !small(shape)),
            ...full,
            ...candidates.filter(small)
        ]

        if (!candidates.length) {
            rejected.add('No standard tab above minimum depth')
        }

        // Test the available candidates against the current island.
        for (const { edge, polygon, full } of options) {
            if (!this.fit(edge.face.part, polygon, rejected)) {
                continue
            }

            edge.tab = polygon

            if (full) {
                this.fullTabs++
            }

            return true
        }

        // Record unresolved seams for diagnostics.
        this.failures.push({
            seam: a.id,
            length: a.length.toFixed(3),
            reasons: [...rejected].join(', ')
        })

        return false
    }

    // Clip the trapezoid against the unfolded destination triangle.
    tabShape(edge, factor) {
        const G = Pattern
        const { a, b, mate } = edge

        const length = G.distance(a, b)

        if (length <= Config.EPSILON) {
            return null
        }

        // Build a local coordinate system along the shared edge.
        const u = G.mul(
            G.sub(b, a),
            1 / length
        )

        const v = [
            u[1],
            -u[0]
        ]

        // Unfold the destination triangle around the shared edge.
        const points = this.unfold(
            mate,
            b,
            a
        )

        const tip = points[
            (mate.i + 2) % 3
        ]

        const offset = G.sub(tip, a)

        const x = G.dot(offset, u)
        const h = G.dot(offset, v)

        if (h <= Config.EPSILON) {
            return null
        }

        // Combine the triangle and trapezoid boundaries.
        const left = Math.max(
            1,
            x / h
        )

        const right = Math.max(
            1,
            (length - x) / h
        )

        // Compute the intersection of both lateral boundaries.
        const peak = length / (left + right)

        const depth = Math.min(
            peak,
            Config.TAB_DEPTH,
            length * Config.TAB_RATIO
        ) * factor

        if (depth < Config.TAB_MIN_DEPTH) {
            return null
        }

        const start = left * depth
        const end = length - right * depth

        // Convert local coordinates back into island coordinates.
        const at = distance => G.add(
            a,
            G.add(
                G.mul(u, distance),
                G.mul(v, depth)
            )
        )

        const polygon = [
            a,
            at(start)
        ]

        // Collapse coincident vertices into a single triangular tip.
        if (end - start > Config.EPSILON) {
            polygon.push(at(end))
        }

        polygon.push(b)

        const area = depth
            * (length + Math.max(0, end - start))
            / 2

        return {
            edge,
            polygon,
            area,
            depth
        }
    }
}
