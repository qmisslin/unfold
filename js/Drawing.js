import Sheet from './Sheet.js'
import Tabs from './Tabs.js'
import Config from './Config.js'
import Geometry from './Geometry.js'

export default class Drawing extends Geometry {
    constructor(page, index, materials) {
        super()

        this.name = 'P' + String(index + 1).padStart(3, '0')
        this.title = this.name + ' / ' + page.material

        this.score = []
        this.cut = []
        this.fills = []
        this.tabs = []
        this.labels = []

        this.partCount = page.items.length

        const id = parseInt(page.material, 10) - 1

        const base = materials?.[id]
            ?.pbrMetallicRoughness
            ?.baseColorFactor

        // Convert linear RGB to sRGB.
        this.color = (base ?? [1, 1, 1])
            .slice(0, 3)
            .map(value => {
                const v = Math.max(0, Math.min(1, value))

                return v <= .0031308
                    ? 12.92 * v
                    : 1.055 * v ** (1 / 2.4) - .055
            })

        this.cssColor = 'rgb('
            + this.color.map(v => Math.round(v * 255)).join(',')
            + ')'

        const seen = new Set()
        const G = Drawing

        for (const { part, box, x, y } of page.items) {
            const map = p => G.add(
                G.rotate(p, box.t),
                [x - box.x, y - box.y]
            )

            for (const face of part.faces) {
                const points = face.edges.map(
                    edge => map(edge.a)
                )

                this.fills.push(points)

                const center = G.center(points)

                for (const edge of face.edges) {
                    if (
                        edge.join &&
                        (edge.flat || seen.has(edge.mate))
                    ) {
                        continue
                    }

                    seen.add(edge)

                    const a = map(edge.a)
                    const b = map(edge.b)

                    if (!edge.tab && !edge.join) {
                        this.cut.push([a, b])
                    } else if (
                        !edge.planar &&
                        G.dot(
                            face.normal,
                            edge.mate.face.normal
                        ) < Math.cos(
                            Config.SCORE_ANGLE * Math.PI / 180
                        )
                    ) {
                        this.score.push(
                            edge.tab
                                ? [
                                    map(edge.tab[0]),
                                    map(edge.tab.at(-1))
                                ]
                                : [a, b]
                        )
                    }

                    if (edge.tab) {
                        const tab = edge.tab.map(map)

                        this.cut.push(
                            edge.reduced
                                ? [a, ...tab, b]
                                : tab
                        )
                        this.tabs.push({
                            points: tab,
                            reduced: edge.reduced
                        })

                        this.label(
                            edge.id,
                            tab,
                            'tab',
                            part.id
                        )
                    } else if (edge.id) {
                        this.label(
                            edge.id,
                            [a, b, center],
                            edge.mate.tab ? 'target' : 'strip',
                            part.id
                        )
                    }
                }
            }
        }
        // Reserve scoring paths before cleaning cutting paths.
        this.cut = Tabs.unique(
            this.cut,
            this.score
        )
    }

    // Fit identifiers inside their associated polygons.
    label(id, polygon, role, part) {
        if (role === 'tab') {
            this.labels.push({
                id,
                role,
                part,
                ...Tabs.label(polygon, id)
            })

            return
        }

        const G = Drawing
        const [a, b] = polygon
        const [dx, dy] = G.sub(b, a)

        let angle = Math.atan2(dy, dx)

        if (angle > Math.PI / 2) {
            angle -= Math.PI
        }

        if (angle < -Math.PI / 2) {
            angle += Math.PI
        }

        const p = G.center(polygon)
        const text = String(id)

        const u = [
            Math.cos(angle),
            Math.sin(angle)
        ]

        const v = [-u[1], u[0]]

        let size = 3.2

        polygon.forEach((q, i) => {
            const r = polygon[
                (i + 1) % polygon.length
            ]

            const n = [
                q[1] - r[1],
                r[0] - q[0]
            ]

            const extent = Math.abs(G.dot(n, u))
                * (.31 * text.length + .11)
                + Math.abs(G.dot(n, v)) * .5

            if (extent) {
                size = Math.min(
                    size,
                    Math.abs(
                        G.dot(n, G.sub(p, q))
                    ) / extent
                )
            }
        })

        this.labels.push({
            id,
            p,
            angle,
            size,
            role,
            part
        })
    }

    // Generate an internal browser preview.
    preview() {
        const w = Config.WIDTH
        const h = Config.HEIGHT

        const group = (color, lines) => {
            return lines.map(line => {
                const points = line.map(
                    p => p.map(n => n.toFixed(5)).join(',')
                ).join(' ')

                return `<polyline
          fill="none"
          stroke="${color}"
          stroke-width=".35"
          points="${points}"/>`
            }).join('')
        }

        return `<svg
      xmlns="http://www.w3.org/2000/svg"
      width="${w}mm"
      height="${h}mm"
      viewBox="0 0 ${w} ${h}">
      ${Sheet.svg()}
      ${group(Config.SCORE_COLOR, this.score)}
      ${group(Config.CUT_COLOR, this.cut)}
    </svg>`
    }
}
