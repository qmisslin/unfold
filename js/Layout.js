import Refine from './Refine.js'
import Nesting from './Nesting.js'
import Sheet from './Sheet.js'
import Config from './Config.js'

export default class Layout {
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
                    free: Sheet.zones.map(r => ({
                        x: r.x,
                        y: r.y,
                        w: r.w + Config.GAP,
                        h: r.h + Config.GAP
                    }))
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

        return Refine.apply(pattern, Nesting.optimize(pages)).sort(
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
