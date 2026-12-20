import Repair from './Repair.js'
import G from './Geometry.js'
import C from './Clipper.js'

export default class Sharing {
    // Build a common coordinate system for tab comparisons.
    static frame(tab, target) {
        const { edge, points } = tab

        const a = target
            ? edge.mate.b
            : edge.a

        const b = target
            ? edge.mate.a
            : edge.b

        const angle = (p, q) => Math.atan2(
            q[1] - p[1],
            q[0] - p[0]
        )

        const t = angle(a, b)
            - angle(edge.a, edge.b)

        const map = p => G.add(
            a,
            G.rotate(
                G.sub(p, edge.a),
                t
            )
        )

        const back = p => G.add(
            edge.a,
            G.rotate(
                G.sub(p, a),
                -t
            )
        )

        const poly = target
            ? points.map(map)
            : points

        const length = G.distance(a, b)

        return {
            tab,
            poly,
            bounds: G.bounds(poly),
            back: target ? back : p => p,
            depth: p => -G.turn(a, b, p) / length,
            mid: G.center([a, b])
        }
    }

    // Compute the intersection between two tab polygons.
    static overlap(a, b, T) {
        if (!G.boundsOverlap(a.bounds, b.bounds)) {
            return []
        }

        const clip = new C.Clipper()

        clip.StrictlySimple = true

        clip.AddPath(
            T.path(a.poly),
            C.PolyType.ptSubject,
            true
        )

        clip.AddPath(
            T.path(b.poly),
            C.PolyType.ptClip,
            true
        )

        const paths = []

        const fill = C.PolyFillType.pftNonZero

        const success = clip.Execute(
            C.ClipType.ctIntersection,
            paths,
            fill,
            fill
        )

        if (!success) {
            throw Error('Tab intersection failed.')
        }

        return paths.map(
            path => path.map(
                p => [
                    p.X / T.scale,
                    p.Y / T.scale
                ]
            )
        )
    }

    // Remove only the region closer to the competing base.
    static mask(frame, polygon, distance) {
        const points = []

        let p = polygon.at(-1)

        for (const q of polygon) {
            const f = distance(p)
            const g = distance(q)

            // Compute the intersection with the bisector.
            if (f * g < 0) {
                const intersection = G.add(
                    p,
                    G.mul(
                        G.sub(q, p),
                        f / (f - g)
                    )
                )

                points.push(
                    frame.back(intersection)
                )
            }

            if (g >= 0) {
                points.push(
                    frame.back(q)
                )
            }

            p = q
        }

        if (points.length < 3) {
            return
        }

        // Preserve the exact attachment endpoints.
        const base = frame.tab.points

        for (let i = 0; i < points.length; i++) {
            for (const end of [
                base[0],
                base.at(-1)
            ]) {
                if (
                    G.distance(points[i], end)
                    < .00005
                ) {
                    points[i] = end
                }
            }
        }

        frame.tab.cuts.push({
            points,
            bounds: G.bounds(points)
        })
    }

    // Compute all pairwise partitions before modifying any tab.
    static split(group, T) {
        for (let i = 0; i < group.length; i++) {
            const a = group[i]

            for (const b of group.slice(i + 1)) {
                const intersections = this.overlap(
                    a,
                    b,
                    T
                )

                for (const polygon of intersections) {
                    // Compare perpendicular distances to both bases.
                    let delta = p =>
                        a.depth(p) - b.depth(p)

                    // Handle coincident supporting lines.
                    if (
                        polygon.every(
                            p => Math.abs(delta(p)) < 1e-8
                        )
                    ) {
                        const center = G.center([
                            a.mid,
                            b.mid
                        ])

                        const direction = G.sub(
                            b.mid,
                            a.mid
                        )

                        delta = p => G.dot(
                            G.sub(p, center),
                            direction
                        )
                    }

                    // Generate complementary subtraction masks.
                    this.mask(
                        a,
                        polygon,
                        delta
                    )

                    this.mask(
                        b,
                        polygon,
                        p => -delta(p)
                    )
                }
            }
        }
    }

    // Bridge rounding slivers after coordinate transformations.
    static expand(cuts, T) {
        const offset = new C.ClipperOffset()

        for (const cut of cuts) {
            offset.AddPath(
                T.path(cut.points),
                C.JoinType.jtSquare,
                C.EndType.etClosedPolygon
            )
        }

        const paths = []

        offset.Execute(paths, 2)

        return paths.map(path => {
            const points = path.map(
                p => [
                    p.X / T.scale,
                    p.Y / T.scale
                ]
            )

            return {
                points,
                bounds: G.bounds(points)
            }
        })
    }

    // Resolve conflicts in both unfolded and assembled space.
    static apply(pattern, T) {
        const targets = new Map()

        // Collect original tab geometries.
        for (const part of pattern.parts) {
            for (const tab of part.tabs) {
                tab.cuts = []

                const face = tab.edge.mate.face

                if (!targets.has(face)) {
                    targets.set(face, [])
                }

                targets.get(face).push(
                    this.frame(tab, true)
                )
            }

            // Resolve intersections inside the unfolded island.
            this.split(
                part.tabs.map(
                    tab => this.frame(tab, false)
                ),
                T
            )
        }

        // Resolve intersections on common destination faces.
        for (const group of targets.values()) {
            this.split(group, T)
        }

        // Apply all masks simultaneously.
        for (const part of pattern.parts) {
            const kept = []

            for (const {
                edge,
                points,
                cuts
            } of part.tabs) {
                let clipped = cuts.length
                    ? T.subtract(
                        edge,
                        points,
                        cuts
                    )
                    : points

                // Retry numerical failures with a minimal offset.
                if (!clipped) {
                    const expanded = this.expand(
                        cuts,
                        T
                    )

                    if (expanded.length) {
                        clipped = T.subtract(
                            edge,
                            points,
                            expanded
                        )
                    }
                }

                // Remove numerical artifacts after boolean operations.
                clipped = Repair.clean(clipped)

                edge.tab = clipped

                if (clipped) {
                    kept.push({
                        points: clipped,
                        bounds: G.bounds(clipped)
                    })
                } else {
                    pattern.missing++

                    pattern.failures.push({
                        seam: edge.id,
                        reason: 'No continuous base after sharing'
                    })
                }
            }

            part.tabs = kept

            // Recompute the island geometry for nesting.
            const hull = G.hull(
                [
                    ...part.polygons,
                    ...kept
                ].flatMap(
                    polygon => polygon.points
                )
            )

            const boxes = G.boxes(hull)

            if (boxes.length) {
                part.hull = hull
                part.boxes = boxes
            }
        }
    }
}
