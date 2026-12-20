import Config from './Config.js'

export default class Geometry {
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
