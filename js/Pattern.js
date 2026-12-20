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
                // Do not turn uncertain adjacency into an internal cut.
                for (let i = 0; i < list.length; i++) {
                    const e = list[i]

                    for (const other of list.slice(i + 1)) {
                        const sign = e.start === other.start
                            ? -1
                            : 1

                        const cosine = sign * G.dot(
                            e.face.normal,
                            other.face.normal
                        )

                        if (cosine >= Config.flatCosine) {
                            throw Error(
                                'Ambiguous planar edge on faces '
                                + (e.face.id + 1)
                                + ' and '
                                + (other.face.id + 1)
                                + '. Check normals and duplicate edges.'
                            )
                        }
                    }
                }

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

    // Group connected coplanar triangles before unfolding.
    unfoldAll() {
        const panels = []

        for (const seed of this.faces) {
            if (seed.panel) {
                continue
            }

            const panel = {
                faces: [seed],
                area: 0
            }

            seed.panel = panel

            panels.push(panel)

            // Traverse all connected coplanar faces.
            for (const face of panel.faces) {
                const [a, b, c] = face.p

                face.area = Pattern.len(
                    Pattern.cross(
                        Pattern.sub(b, a),
                        Pattern.sub(c, a)
                    )
                ) / 2

                panel.area += face.area

                for (const edge of face.edges) {
                    if (!edge.flat) {
                        continue
                    }

                    const next = edge.mate.face

                    // A planar panel cannot span multiple paper materials.
                    if (next.material !== face.material) {
                        throw Error(
                            'Coplanar material conflict on faces '
                            + (face.id + 1)
                            + ' and '
                            + (next.id + 1)
                            + ': '
                            + face.material
                            + ' / '
                            + next.material
                        )
                    }

                    if (!next.panel) {
                        next.panel = panel
                        panel.faces.push(next)
                    }
                }
            }
        }

        // Start with the largest indivisible surfaces.
        panels.sort(
            (a, b) => b.area - a.area
        )

        for (const panel of panels) {
            if (!panel.part) {
                this.grow(panel)
            }
        }

        // Never allow an internal flat edge to become a seam.
        for (const face of this.faces) {
            for (const edge of face.edges) {
                if (
                    edge.flat &&
                    (
                        !edge.join ||
                        face.part !== edge.mate.face.part
                    )
                ) {
                    throw Error(
                        'Internal flat seam on face '
                        + (face.id + 1)
                    )
                }
            }
        }
    }

    // Unfold every triangle of a panel without modifying the island.
    project(first, a, b) {
        const G = Pattern
        const panel = first.face.panel

        const vertices = new Map()
        const placed = new Map()

        const queue = [
            [first, a, b]
        ]

        for (const [edge, start, end] of queue) {
            const face = edge.face

            if (placed.has(face)) {
                continue
            }

            const points = this.unfold(
                edge,
                start,
                end
            )

            // Reuse shared vertices to prevent numerical gaps.
            for (let i = 0; i < 3; i++) {
                const key = face.p[i].join()
                const known = vertices.get(key)

                if (known) {
                    const error = G.distance(
                        known,
                        points[i]
                    )

                    if (error > Config.EDGE_EPSILON) {
                        throw Error(
                            'Flat panel does not close at face '
                            + (face.id + 1)
                            + '. Check planarity or reduce the flatness tolerance.'
                        )
                    }

                    points[i] = known
                } else {
                    vertices.set(key, points[i])
                }
            }

            placed.set(face, points)

            // Traverse internal edges without creating cuts.
            for (const current of face.edges) {
                if (
                    current.flat &&
                    !placed.has(current.mate.face)
                ) {
                    queue.push([
                        current.mate,
                        points[(current.i + 1) % 3],
                        points[current.i]
                    ])
                }
            }
        }

        if (placed.size !== panel.faces.length) {
            throw Error('Incomplete flat panel.')
        }

        return placed
    }

    // Validate the entire panel before attaching any of its faces.
    attach(part, first, a, b, queue) {
        const G = Pattern
        const panel = first.face.panel

        const placed = this.project(
            first,
            a,
            b
        )

        const polygons = []
        const vertices = part.hull.slice()

        // Validate every triangle before committing the panel.
        for (const points of placed.values()) {
            const bounds = G.bounds(points)

            const collision = other =>
                G.boundsOverlap(
                    other.bounds,
                    bounds
                ) &&
                G.overlaps(
                    other.points,
                    points
                )

            // Reject the complete panel if it intersects the island.
            if (part.polygons.some(collision)) {
                return false
            }

            // Reject invalid overlapping planar geometry.
            if (polygons.some(collision)) {
                throw Error(
                    'Overlapping triangles in flat panel at face '
                    + (first.face.id + 1)
                )
            }

            polygons.push({
                points,
                bounds
            })

            vertices.push(...points)
        }

        // Check the final panel dimensions as a single unit.
        const hull = G.hull(vertices)
        const boxes = G.boxes(hull)

        if (!boxes.length) {
            return false
        }

        // Commit the entire panel atomically.
        panel.part = part

        part.hull = hull
        part.boxes = boxes

        for (const polygon of polygons) {
            part.polygons.push(polygon)
        }

        for (const [face, points] of placed) {
            face.part = part

            part.faces.push(face)

            for (const edge of face.edges) {
                edge.a = points[edge.i]

                edge.b = points[
                    (edge.i + 1) % 3
                ]

                // Internal flat edges are permanently joined.
                if (edge.flat) {
                    edge.join = true

                    continue
                }

                const next = edge.mate?.face

                // Only angled edges may connect separate panels.
                if (
                    next &&
                    !next.panel.part &&
                    next.material === part.material
                ) {
                    queue.push(edge)
                }
            }
        }

        return true
    }

    // Grow islands using indivisible planar panels.
    grow(panel) {
        const seed = panel.faces.reduce(
            (a, b) => a.area > b.area ? a : b
        )

        const first = seed.edges.reduce(
            (a, b) => a.length > b.length ? a : b
        )

        const part = {
            id: this.parts.length + 1,
            material: seed.material,
            faces: [],
            polygons: [],
            hull: [],
            boxes: []
        }

        const queue = []

        // The initial panel must fit completely on a sheet.
        const accepted = this.attach(
            part,
            first,
            [0, 0],
            [first.length, 0],
            queue
        )

        if (!accepted) {
            throw Error(
                'No safe A4 placement for flat panel: '
                + seed.material
                + ', face '
                + (seed.id + 1)
                + ', '
                + panel.faces.length
                + ' triangles. Reduce the model size.'
            )
        }

        while (queue.length) {
            // Prefer longer connections between angled surfaces.
            queue.sort(
                (a, b) => a.length - b.length
            )

            const edge = queue.pop()
            const mate = edge.mate

            if (mate.face.panel.part) {
                continue
            }

            const attached = this.attach(
                part,
                mate,
                edge.b,
                edge.a,
                queue
            )

            if (attached) {
                edge.join = true
                mate.join = true
            }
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
