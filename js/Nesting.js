import Config from './Config.js'
import Sheet from './Sheet.js'
import G from './Geometry.js'

export default class Nesting {
    // Vertical sampling resolution in millimeters.
    static step = 1

    // Optimize each material independently.
    static optimize(pages) {
        const groups = new Map()

        for (const page of pages) {
            if (!groups.has(page.material)) {
                groups.set(page.material, [])
            }

            groups.get(page.material).push(page)
        }

        return [...groups.values()].flatMap(
            group => this.reduce(group)
        )
    }

    // Try multiple packing strategies and retain the best result.
    static reduce(original) {
        if (original.length < 2) {
            return original
        }

        const parts = original.flatMap(
            page => page.items.map(
                item => item.part
            )
        )

        const entries = parts.map(part => {
            const polygons = [
                ...part.polygons,
                ...part.tabs
            ].map(p => p.points)

            // Compute the actual occupied surface.
            const area = polygons.reduce((sum, poly) => {
                let twice = 0

                for (let i = 1; i + 1 < poly.length; i++) {
                    twice += G.turn(
                        poly[0],
                        poly[i],
                        poly[i + 1]
                    )
                }

                return sum + Math.abs(twice) / 2
            }, 0)

            const box = part.boxes[0]

            return {
                part,
                polygons,
                area,
                size: Math.max(box.w, box.h),
                box: box.area
            }
        })

        // Compute a theoretical lower bound for the page count.
        const surface = Config.WIDTH * Config.HEIGHT
            - Sheet.areas.reduce(
                (sum, [, , w, h]) => sum + w * h,
                0
            )

        const totalArea = entries.reduce(
            (sum, entry) => sum + entry.area,
            0
        )

        const minimum = Math.ceil(
            totalArea / surface
        )

        let best = original

        const strategies = [
            ['box', 0],
            ['area', .35],
            ['size', 0],
            ['box', 1]
        ]

        for (const [key, weight] of strategies) {
            if (best.length <= minimum) {
                break
            }

            const ordered = entries.slice().sort(
                (a, b) => b[key] - a[key]
            )

            const result = this.pack(
                ordered,
                best.length,
                weight
            )

            if (
                result &&
                result.length < best.length
            ) {
                best = result
            }
        }

        return best
    }

    // Generate alternative orientations for an island.
    static variants(entry) {
        const { part, polygons } = entry

        const seen = new Set()
        const variants = []

        for (const box of part.boxes) {
            for (let i = 0; i < 4; i++) {
                const t = box.t + i * Math.PI / 2

                const key = Math.round(
                    Math.atan2(
                        Math.sin(t),
                        Math.cos(t)
                    ) * 1000
                )

                if (seen.has(key)) {
                    continue
                }

                seen.add(key)

                const bounds = G.bounds(
                    part.hull.map(
                        p => G.rotate(p, t)
                    )
                )

                if (
                    !Sheet.fits(
                        bounds.w,
                        bounds.h
                    )
                ) {
                    continue
                }

                const shape = {
                    ...bounds,
                    t,
                    area: bounds.w * bounds.h
                }

                variants.push({
                    box: shape,
                    rows: this.profile(
                        polygons,
                        shape
                    )
                })

                // Limit the number of orientations per island.
                if (variants.length >= 12) {
                    return variants
                }
            }
        }

        return variants
    }

    // Merge overlapping horizontal intervals.
    static merge(runs) {
        runs.sort(
            (a, b) => a[0] - b[0]
        )

        const merged = []

        for (const [a, b] of runs) {
            const last = merged.at(-1)

            if (last && a <= last[1]) {
                last[1] = Math.max(last[1], b)
            } else {
                merged.push([a, b])
            }
        }

        return merged
    }

    // Cover the complete polygon in each horizontal strip.
    static profile(polygons, box) {
        const step = this.step

        const rows = Array.from(
            {
                length: Math.ceil(box.h / step)
            },
            () => []
        )

        for (const polygon of polygons) {
            const points = polygon.map(p => {
                const [x, y] = G.rotate(p, box.t)

                return [
                    x - box.x,
                    y - box.y
                ]
            })

            const bounds = G.bounds(points)

            const first = Math.max(
                0,
                Math.floor(bounds.y / step)
            )

            const last = Math.min(
                rows.length,
                Math.ceil(bounds.bottom / step)
            )

            for (let i = first; i < last; i++) {
                const low = i * step
                const high = low + step

                let left = Infinity
                let right = -Infinity

                let a = points.at(-1)

                for (const b of points) {
                    // Include vertices inside the current strip.
                    if (
                        b[1] >= low &&
                        b[1] <= high
                    ) {
                        left = Math.min(left, b[0])
                        right = Math.max(right, b[0])
                    }

                    // Include intersections with both strip boundaries.
                    for (const y of [low, high]) {
                        if (
                            (a[1] < y) !== (b[1] < y)
                        ) {
                            const x = a[0]
                                + (b[0] - a[0])
                                * (y - a[1])
                                / (b[1] - a[1])

                            left = Math.min(left, x)
                            right = Math.max(right, x)
                        }
                    }

                    a = b
                }

                if (left <= right) {
                    rows[i].push([
                        left,
                        right
                    ])
                }
            }
        }

        return rows.map(
            row => this.merge(row)
        )
    }

    // Search horizontally by jumping past occupied intervals.
    static slide(page, rows, y, start, limit) {
        let x = start

        search: while (x <= limit + 1e-8) {
            for (let i = 0; i < rows.length; i++) {
                const taken = page.rows[y + i]

                if (!taken) {
                    continue
                }

                const row = rows[i]

                for (let j = 0; j < row.length; j++) {
                    const left = row[j][0]
                    const right = row[j][1]

                    for (let k = 0; k < taken.length; k++) {
                        if (x + right <= taken[k][0]) {
                            break
                        }

                        if (x + left < taken[k][1]) {
                            x = taken[k][1] - left + 1e-7

                            continue search
                        }
                    }
                }
            }

            return x
        }

        return Infinity
    }

    // Find the best available placement across all orientations.
    static find(page, entry, weight) {
        let best = null
        let score = Infinity

        const top = Math.min(
            ...Sheet.zones.map(r => r.y)
        )

        for (const { box, rows } of entry.variants) {
            for (const r of Sheet.zones) {
                if (
                    box.w > r.w + 1e-8 ||
                    box.h > r.h + 1e-8
                ) {
                    continue
                }

                const first = Math.ceil(
                    (r.y - top) / this.step - 1e-8
                )

                for (let k = first; ; k++) {
                    const y = top + k * this.step
                    const bottom = y + box.h

                    if (bottom > r.y + r.h + 1e-8) {
                        break
                    }

                    // Stop searching when no better score is possible.
                    if (
                        bottom + weight * (r.x + box.w) > score
                    ) {
                        break
                    }

                    const x = this.slide(
                        page,
                        rows,
                        k,
                        r.x,
                        r.x + r.w - box.w
                    )

                    if (!Number.isFinite(x)) {
                        continue
                    }

                    const cost = bottom
                        + weight * (x + box.w)

                    if (
                        cost < score ||
                        (cost === score && x < best.x)
                    ) {
                        score = cost

                        best = {
                            x,
                            y,
                            k,
                            box,
                            rows
                        }
                    }

                    if (!weight) {
                        break
                    }
                }
            }
        }

        return best
    }

    // Reserve the island geometry with its required clearance.
    static reserve(page, part, choice) {
        const {
            x,
            y,
            k,
            box,
            rows
        } = choice

        page.items.push({
            part,
            box,
            x,
            y
        })

        const gap = Config.GAP

        const pad = Math.ceil(
            gap / this.step
        )

        for (let i = 0; i < rows.length; i++) {
            const start = Math.max(
                0,
                k + i - pad
            )

            const end = k + i + pad

            for (let j = start; j <= end; j++) {
                const runs = page.rows[j] ??= []

                for (const [a, b] of rows[i]) {
                    runs.push([
                        x + a - gap,
                        x + b + gap
                    ])
                }
            }
        }

        const first = Math.max(
            0,
            k - pad
        )

        const last = k + rows.length + pad

        for (let j = first; j < last; j++) {
            page.rows[j] = this.merge(
                page.rows[j]
            )
        }
    }

    // Pack islands and stop when the current result cannot improve.
    static pack(entries, limit, weight) {
        const pages = []

        for (const entry of entries) {
            entry.variants ??= this.variants(entry)

            let choice
            let page

            // Fill existing pages before allocating a new one.
            for (const candidate of pages) {
                choice = this.find(
                    candidate,
                    entry,
                    weight
                )

                if (choice) {
                    page = candidate
                    break
                }
            }

            if (!choice) {
                if (pages.length + 1 >= limit) {
                    return null
                }

                page = {
                    material: entry.part.material,
                    items: [],
                    rows: []
                }

                choice = this.find(
                    page,
                    entry,
                    weight
                )

                if (!choice) {
                    return null
                }

                pages.push(page)
            }

            this.reserve(
                page,
                entry.part,
                choice
            )
        }

        // Remove temporary occupancy data.
        return pages.map(
            ({ material, items }) => ({
                material,
                items
            })
        )
    }
}
