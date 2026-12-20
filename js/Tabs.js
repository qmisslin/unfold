import Sharing from './Sharing.js'
import Config from './Config.js'
import G from './Geometry.js'
import C from './Clipper.js'

export default class Tabs {
    static scale = 100000

    // Convert floating-point coordinates into Clipper integer paths.
    static path(points) {
        return points.map(([x, y]) => ({
            X: Math.round(x * this.scale),
            Y: Math.round(y * this.scale)
        }))
    }

    static shape(pattern, edge, depth) {
        const { a, b, mate } = edge

        const length = G.distance(a, b)
        const inset = edge.reduced ? Config.TAB_INSET : 0

        if (
            length <= 2 * inset + Config.EPSILON
        ) {
            return null
        }

        // Build a local coordinate system along the edge.
        const u = G.mul(
            G.sub(b, a),
            1 / length
        )

        const v = [
            u[1],
            -u[0]
        ]

        // Unfold the destination triangle.
        const tip = pattern.unfold(
            mate,
            b,
            a
        )[(mate.i + 2) % 3]

        const offset = G.sub(tip, a)

        const x = G.dot(offset, u)
        const h = G.dot(offset, v)

        if (h <= Config.EPSILON) {
            return null
        }

        // Preserve the entire base for short edges.
        if (!edge.reduced) {
            if (h <= depth) {
                return [a, tip, b]
            }

            const topAt = p => G.add(
                p,
                G.mul(
                    G.sub(tip, p),
                    depth / h
                )
            )

            return [
                a,
                topAt(a),
                topAt(b),
                b
            ]
        }

        // Apply the lateral insets and maximum depth.
        const end = length - inset
        const top = Math.min(depth, h)

        let points = [
            [inset, 0],
            [inset, top],
            [end, top],
            [end, 0]
        ]

        // Clip the rectangle against both triangle boundaries.
        for (const side of [
            ([s, t]) => s * h - x * t,
            ([s, t]) => (length - s) * h - (length - x) * t
        ]) {
            const result = []

            let p = points.at(-1)

            for (const q of points) {
                const f = side(p)
                const g = side(q)

                if (f * g < 0) {
                    result.push(
                        G.add(
                            p,
                            G.mul(
                                G.sub(q, p),
                                f / (f - g)
                            )
                        )
                    )
                }

                if (g >= 0) {
                    result.push(q)
                }

                p = q
            }

            points = result
        }

        // Convert local coordinates back into island coordinates.
        return points.map(
            ([s, t]) => G.add(
                a,
                G.add(
                    G.mul(u, s),
                    G.mul(v, t)
                )
            )
        )
    }

    // Subtract occupied regions from a candidate tab.
    static subtract(edge, shape, obstacles) {
        if (!shape) {
            return null
        }

        const start = shape[0]
        const end = shape.at(-1)

        const bounds = G.bounds(shape)

        const clip = new C.Clipper()

        clip.StrictlySimple = true

        const subject = this.path(shape)

        if (
            !clip.AddPath(
                subject,
                C.PolyType.ptSubject,
                true
            )
        ) {
            return null
        }

        // Ignore obstacles outside the candidate bounding box.
        for (const obstacle of obstacles) {
            // Skip the host face to avoid rounding artifacts.
            if (
                obstacle.points.includes(edge.a) &&
                obstacle.points.includes(edge.b)
            ) {
                continue
            }

            if (
                !G.boundsOverlap(
                    bounds,
                    obstacle.bounds
                )
            ) {
                continue
            }

            clip.AddPath(
                this.path(obstacle.points),
                C.PolyType.ptClip,
                true
            )
        }

        const tree = new C.PolyTree()

        const fill = C.PolyFillType.pftNonZero

        const success = clip.Execute(
            C.ClipType.ctDifference,
            tree,
            fill,
            fill
        )

        if (!success) {
            return null
        }

        const [a, b] = this.path([start, end])

        const same = (p, q) =>
            Math.hypot(
                p.X - q.X,
                p.Y - q.Y
            ) <= 6

        // Keep only the component attached along the entire fold.
        for (const node of tree.Childs()) {
            // Reject unsupported internal holes.
            if (node.ChildCount()) {
                continue
            }

            const ring = node.Contour()

            if (C.Clipper.Area(ring) < 0) {
                ring.reverse()
            }

            const i = ring.findIndex(
                p => same(p, a)
            )

            if (i < 0) {
                continue
            }

            const previous = ring[
                (i + ring.length - 1) % ring.length
            ]

            if (!same(previous, b)) {
                continue
            }

            // Preserve the original fold endpoints exactly.
            const points = ring
                .slice(i)
                .concat(ring.slice(0, i))
                .map(p => [
                    p.X / this.scale,
                    p.Y / this.scale
                ])

            points[0] = start
            points[points.length - 1] = end

            return points
        }

        return null
    }

    // Generate a tab and subtract the unfolded model.
    static candidate(
        pattern,
        edge,
        depth = Config.TAB_DEPTH
    ) {
        const part = edge.face.part

        const raw = this.shape(
            pattern,
            edge,
            depth
        )

        const points = this.subtract(
            edge,
            raw,
            part.polygons
        )

        if (!points) {
            return null
        }

        const area = Math.abs(
            C.Clipper.Area(
                this.path(points)
            )
        ) / this.scale ** 2

        if (!area) {
            return null
        }

        return {
            edge,
            points,
            area
        }
    }

    // Check sheet dimensions before sharing.
    static fit(option) {
        if (!option) {
            return null
        }

        const { edge, points } = option
        const part = edge.face.part

        const polygon = points

        if (!polygon) {
            return null
        }

        const hull = G.hull(
            part.hull.concat(polygon)
        )

        const boxes = G.boxes(hull)

        if (!boxes.length) {
            return null
        }

        const area = Math.abs(
            C.Clipper.Area(
                this.path(polygon)
            )
        )

        return {
            edge,
            polygon,
            hull,
            boxes,
            area
        }
    }

    // Find a smaller valid depth when the complete tab cannot fit.
    static resize(pattern, edge) {
        let low = 0
        let high = Config.TAB_DEPTH

        let best = null

        for (let i = 0; i < 10; i++) {
            const depth = (low + high) / 2

            const candidate = this.candidate(
                pattern,
                edge,
                depth
            )

            const option = this.fit(candidate)

            if (option) {
                best = option
                low = depth
            } else {
                high = depth
            }
        }

        return best
    }

    // Generate all candidates before assigning any tab.
    static place(pattern, seams) {
        for (const part of pattern.parts) {
            part.tabs = []
        }

        const jobs = seams.map(pair => {
            const base = pair[0].length - 2 * Config.TAB_INSET

            const reduced = base + Config.EPSILON
                >= Config.TAB_MIN_BASE

            for (const edge of pair) {
                edge.reduced = reduced
            }

            const options = pair.map(
                edge => this.candidate(pattern, edge)
            )

            const priority = Math.min(
                ...options.map(
                    option => option?.area ?? 0
                )
            )

            return {
                pair,
                options,
                priority
            }
        })

        // Reserve space for seams with fewer alternatives first.
        jobs.sort(
            (a, b) => a.priority - b.priority
        )

        for (const { pair, options } of jobs) {
            const best = options
                .map((option, i) =>
                    this.fit(option)
                    ?? this.resize(pattern, pair[i])
                )
                .filter(Boolean)
                .sort((a, b) => b.area - a.area)[0]

            if (!best) {
                pattern.missing++

                pattern.failures.push({
                    seam: pair[0].id,
                    reason: options.some(Boolean)
                        ? 'Tab conflict or A4 limit'
                        : 'No continuous base'
                })

                continue
            }

            const {
                edge,
                polygon,
                hull,
                boxes
            } = best

            const part = edge.face.part

            edge.tab = polygon

            part.hull = hull
            part.boxes = boxes

            part.tabs.push({
                edge,
                points: polygon,
                bounds: G.bounds(polygon)
            })
        }
        // Resolve tab intersections after all assignments.
        Sharing.apply(pattern, this)
    }

    // Find a suitable interior position for a concave tab label.
    static label(points, id) {
        const path = this.path(points)

        let radius = 0
        let p = points[0]

        const bounds = G.bounds(points)

        const test = q => {
            const position = C.Clipper.PointInPolygon(
                this.path([q])[0],
                path
            )

            if (position !== 1) {
                return
            }

            let r = Infinity

            // Compute the minimum distance to the polygon boundary.
            for (let i = 0; i < points.length; i++) {
                const a = points[i]

                const d = G.sub(
                    points[(i + 1) % points.length],
                    a
                )

                const t = Math.max(
                    0,
                    Math.min(
                        1,
                        G.dot(G.sub(q, a), d)
                        / (G.dot(d, d) || 1)
                    )
                )

                const closest = G.add(
                    a,
                    G.mul(d, t)
                )

                r = Math.min(
                    r,
                    G.distance(q, closest)
                )
            }

            if (r > radius) {
                radius = r
                p = q
            }
        }

        // Test the average vertex position.
        test(G.center(points))

        // Test local triangular regions.
        for (let i = 0; i < points.length; i++) {
            test(
                G.center([
                    points[i],
                    points[(i + 1) % points.length],
                    points[(i + 2) % points.length]
                ])
            )
        }

        // Search the polygon interior.
        for (let i = 0; i < 12; i++) {
            for (let j = 0; j < 12; j++) {
                test([
                    bounds.x + (i + .5) * bounds.w / 12,
                    bounds.y + (j + .5) * bounds.h / 12
                ])
            }
        }

        const size = Math.min(
            3.2,
            radius / Math.hypot(
                .31 * String(id).length + .1,
                .5
            )
        )

        return {
            p,
            angle: 0,
            size
        }
    }

    // Remove overlapping portions of collinear cutting paths.
    static unique(lines, reserved = []) {
        const result = reserved.slice()
        const eps = .00005

        for (const line of lines) {
            for (let i = 1; i < line.length; i++) {
                const a = line[i - 1]
                const b = line[i]

                const length = G.distance(a, b)

                if (length <= eps) {
                    continue
                }

                const u = G.mul(
                    G.sub(b, a),
                    1 / length
                )

                let ranges = [[0, length]]

                for (const [c, d] of result) {
                    const len = G.distance(c, d)

                    // Reject segments contained in an existing path.
                    if (
                        Math.abs(G.turn(c, d, a)) <= eps * len &&
                        Math.abs(G.turn(c, d, b)) <= eps * len &&
                        G.dot(
                            G.sub(a, c),
                            G.sub(a, d)
                        ) <= eps * len &&
                        G.dot(
                            G.sub(b, c),
                            G.sub(b, d)
                        ) <= eps * len
                    ) {
                        ranges = []
                        break
                    }

                    if (
                        Math.abs(G.turn(a, b, c)) > eps * length ||
                        Math.abs(G.turn(a, b, d)) > eps * length
                    ) {
                        continue
                    }

                    const x = G.dot(
                        G.sub(c, a),
                        u
                    )

                    const y = G.dot(
                        G.sub(d, a),
                        u
                    )

                    const low = Math.min(x, y)
                    const high = Math.max(x, y)

                    ranges = ranges
                        .flatMap(([left, right]) => [
                            [
                                left,
                                Math.min(right, low)
                            ],
                            [
                                Math.max(left, high),
                                right
                            ]
                        ])
                        .filter(
                            ([left, right]) =>
                                right - left > eps
                        )

                    if (!ranges.length) {
                        break
                    }
                }

                const at = distance => G.add(
                    a,
                    G.mul(u, distance)
                )

                for (const [left, right] of ranges) {
                    result.push([
                        at(left),
                        at(right)
                    ])
                }
            }
        }

        return result.slice(reserved.length)
    }
}
