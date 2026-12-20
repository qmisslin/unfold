import Tabs from './Tabs.js'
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
        this.failures = []

        this.createTabs()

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

            // Measure each opposite vertex against the other face plane.
            const deviation = (e, other) => {
                const tip = e.face.p[
                    (e.i + 2) % 3
                ]

                const origin = e.face.p[e.i]

                return Math.abs(
                    G.dot(
                        G.sub(tip, origin),
                        other.face.normal
                    )
                )
            }

            const error = Math.min(
                deviation(a, b),
                deviation(b, a)
            )

            const angularFlat = cosine >= Config.flatCosine

            const geometricFlat = cosine > 0
                && error <= Config.PLANE_TOLERANCE

            a.flat = b.flat = angularFlat || geometricFlat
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
        const seams = []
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

                seams.push([edge, mate])
            }
        }

        Tabs.place(this, seams)
    }
}
