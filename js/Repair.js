import G from './Geometry.js'

export default class Repair {
    // Split the remainder into connected components without moving vertices.
    static remainder(part, panel) {
        const pending = new Set(
            part.faces.filter(
                face => face.panel !== panel
            )
        )

        const pieces = []

        while (pending.size) {
            const first = pending.values().next().value

            pending.delete(first)

            const faces = [first]

            // Collect the remaining connected faces.
            for (const face of faces) {
                for (const edge of face.edges) {
                    if (
                        edge.join &&
                        pending.delete(edge.mate.face)
                    ) {
                        faces.push(edge.mate.face)
                    }
                }
            }

            // Never create another isolated triangle.
            if (faces.length === 1) {
                return null
            }

            const polygons = faces.map(face => {
                const points = face.edges.map(
                    edge => edge.a
                )

                return {
                    points,
                    bounds: G.bounds(points)
                }
            })

            const hull = G.hull(
                polygons.flatMap(
                    polygon => polygon.points
                )
            )

            const boxes = G.boxes(hull)

            if (!boxes.length) {
                return null
            }

            pieces.push({
                material: part.material,
                faces,
                polygons,
                hull,
                boxes
            })
        }

        return pieces
    }

    // Reorganize isolated triangles using adjacent planar panels.
    static regroup(pattern) {
        for (const part of pattern.parts.slice()) {
            if (
                part.faces.length !== 1 ||
                !pattern.parts.includes(part)
            ) {
                continue
            }

            const options = []

            for (const edge of part.faces[0].edges) {
                const next = edge.mate?.face

                if (
                    !next ||
                    next.material !== part.material ||
                    next.part === part
                ) {
                    continue
                }

                const rest = this.remainder(
                    next.part,
                    next.panel
                )

                if (rest) {
                    options.push({
                        edge,
                        rest,
                        donor: next.part
                    })
                }
            }

            // Prefer operations that preserve larger connected islands.
            options.sort(
                (a, b) =>
                    a.rest.length - b.rest.length ||
                    b.edge.length - a.edge.length
            )

            for (const {
                edge,
                rest,
                donor
            } of options) {
                // Validate the new attachment before changing the donor.
                const attached = pattern.attach(
                    part,
                    edge.mate,
                    edge.b,
                    edge.a,
                    []
                )

                if (!attached) {
                    continue
                }

                // Detach the transferred panel from its previous island.
                for (const face of edge.mate.face.panel.faces) {
                    for (const current of face.edges) {
                        if (
                            current.join &&
                            !current.flat
                        ) {
                            current.join = false
                            current.mate.join = false
                        }
                    }
                }

                // Connect the transferred panel to the isolated triangle.
                edge.join = true
                edge.mate.join = true

                pattern.parts.splice(
                    pattern.parts.indexOf(donor),
                    1,
                    ...rest
                )

                // Restore ownership of all remaining components.
                for (const piece of rest) {
                    for (const face of piece.faces) {
                        face.panel.part = piece
                        face.part = piece
                    }
                }

                break
            }
        }

        // Rebuild sequential island identifiers.
        pattern.parts.forEach((part, i) => {
            part.id = i + 1
        })
    }

    // Remove numerical spikes without moving attachment endpoints.
    static clean(points) {
        if (!points) {
            return null
        }

        const eps = .0002
        const path = points.slice()

        let i = 1

        // Remove collinear vertices and backtracking segments.
        while (i < path.length - 1) {
            const a = path[i - 1]
            const b = path[i]
            const c = path[i + 1]

            const length = Math.max(
                G.distance(a, b),
                G.distance(b, c),
                G.distance(a, c)
            )

            const area = Math.abs(
                G.turn(a, b, c)
            )

            if (area <= eps * length) {
                path.splice(i, 1)

                i = Math.max(
                    1,
                    i - 1
                )
            } else {
                i++
            }
        }

        // Remove fragments connected by a nearly zero-width neck.
        for (let k = 1; k < path.length - 1; k++) {
            for (let j = 0; j < path.length - 1; j++) {
                if (
                    k === j ||
                    k === j + 1
                ) {
                    continue
                }

                const a = path[j]
                const b = path[j + 1]

                const d = G.sub(b, a)

                const t = G.dot(
                    G.sub(path[k], a),
                    d
                ) / G.dot(d, d)

                if (t <= 0 || t >= 1) {
                    continue
                }

                const projection = G.add(
                    a,
                    G.mul(d, t)
                )

                const distance = G.distance(
                    path[k],
                    projection
                )

                if (distance > eps) {
                    continue
                }

                if (k < j) {
                    path.splice(
                        k + 1,
                        j - k
                    )
                } else {
                    path.splice(
                        j + 1,
                        k - j - 1
                    )
                }

                return this.clean(path)
            }
        }

        return path.length >= 3
            ? path
            : null
    }
}
