import Config from './Config.js'
import Sheet from './Sheet.js'
import G from './Geometry.js'
import C from './Clipper.js'
import Tabs from './Tabs.js'
import Sharing from './Sharing.js'
import Repair from './Repair.js'

export default class Refine {
    // Compute the average usable glue depth.
    static width(points) {
        const length = G.distance(
            points[0],
            points.at(-1)
        )

        const area = Math.abs(
            C.Clipper.Area(
                Tabs.path(points)
            )
        ) / Tabs.scale ** 2

        return area / length
    }

    // Convert island coordinates into final sheet coordinates.
    static map(item, p) {
        const { box, x, y } = item

        return G.add(
            G.rotate(p, box.t),
            [
                x - box.x,
                y - box.y
            ]
        )
    }

    // Validate the candidate against the final sheet layout.
    static safe(page, item, points) {
        const mapped = points.map(
            p => this.map(item, p)
        )

        // Respect the machine safety template.
        const inside = Sheet.zones.some(
            r => mapped.every(
                ([x, y]) =>
                    x >= r.x &&
                    x <= r.x + r.w &&
                    y >= r.y &&
                    y <= r.y + r.h
            )
        )

        if (!inside) {
            return false
        }

        const a = G.bounds(mapped)
        const gap = Config.GAP

        // Preserve the required clearance between islands.
        for (const other of page.items) {
            if (other === item) {
                continue
            }

            const polygons = [
                ...other.part.polygons,
                ...other.part.tabs
            ]

            for (const polygon of polygons) {
                const b = G.bounds(
                    polygon.points.map(
                        p => this.map(other, p)
                    )
                )

                if (
                    a.right + gap > b.x &&
                    b.right + gap > a.x &&
                    a.bottom + gap > b.y &&
                    b.bottom + gap > a.y
                ) {
                    return false
                }
            }
        }

        return true
    }

    // Rebuild a tab using the final island placement.
    static trySide(pattern, edge, old, location) {
        const { page, item } = location.get(
            edge.face.part
        )

        // Exclude the current tab from its own collision test.
        const obstacles = item.part.tabs.filter(
            tab => tab.points !== old
        )

        const frame = Sharing.frame(
            {
                edge,
                points: [
                    edge.a,
                    edge.b
                ]
            },
            true
        )

        // Project neighboring tabs from the destination face.
        for (const side of edge.mate.face.edges) {
            const other = side.mate

            if (
                !other?.tab ||
                other.tab === old
            ) {
                continue
            }

            const target = Sharing.frame(
                {
                    edge: other,
                    points: other.tab
                },
                true
            )

            const points = target.poly.map(
                frame.back
            )

            obstacles.push({
                points,
                bounds: G.bounds(points)
            })
        }

        // Try progressively smaller depths.
        for (const factor of [1, .75, .5, .25]) {
            const option = Tabs.candidate(
                pattern,
                edge,
                Config.TAB_DEPTH * factor
            )

            if (!option) {
                continue
            }

            // Preserve existing tabs and remove overlapping areas.
            const points = Repair.clean(
                Tabs.subtract(
                    edge,
                    option.points,
                    obstacles
                )
            )

            if (!points) {
                continue
            }

            if (
                !this.safe(
                    page,
                    item,
                    points
                )
            ) {
                continue
            }

            return {
                edge,
                points,
                width: this.width(points)
            }
        }

        return null
    }

    // Refine undersized tabs after nesting.
    static apply(pattern, pages) {
        const location = new Map()

        // Index final island placements.
        for (const page of pages) {
            for (const item of page.items) {
                location.set(
                    item.part,
                    {
                        page,
                        item
                    }
                )
            }
        }

        const edges = pattern.faces
            .flatMap(face => face.edges)
            .filter(edge => edge.tab)

        const thin = []

        for (const edge of edges) {
            const width = this.width(edge.tab)

            // Preserve tabs with sufficient glue surface.
            if (width >= 1) {
                continue
            }

            const best = this.trySide(
                pattern,
                edge,
                edge.tab,
                location
            )

            // Only replace the original tab when the result improves.
            if (
                best &&
                best.width > width + .05
            ) {
                const tab = edge.face.part.tabs.find(
                    current => current.points === edge.tab
                )

                if (tab) {
                    edge.tab = best.points
                    tab.points = best.points
                    tab.bounds = G.bounds(best.points)
                }
            }

            // Report tabs that remain too narrow.
            const final = this.width(
                edge.tab || edge.mate.tab
            )

            if (final < 1) {
                thin.push({
                    seam: edge.id,
                    meanDepth: final.toFixed(3)
                })
            }
        }

        if (thin.length) {
            console.table(thin)
        }

        return pages
    }
}
