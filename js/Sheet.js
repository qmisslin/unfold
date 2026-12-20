export default class Sheet {
    // All coordinates are expressed in millimeters.
    static areas = [
        [0, 0, 210, 10],
        [0, 287, 210, 10],
        [0, 10, 10, 277],
        [200, 10, 10, 277],
        [10, 10, 20, 20],
        [180, 10, 20, 20],
        [10, 267, 20, 20]
    ]

    // Maximal free rectangles sharing the same packing space.
    static zones = [
        [10, 30, 190, 237],
        [30, 10, 150, 277],
        [30, 30, 170, 257]
    ].map(([x, y, w, h]) => {
        const pad = .3

        return {
            x: x + pad,
            y: y + pad,
            w: w - 2 * pad,
            h: h - 2 * pad
        }
    })

    // Check whether a rectangle fits at least one safe region.
    static fits(w, h) {
        return this.zones.some(
            r =>
                w <= r.w + 1e-8 &&
                h <= r.h + 1e-8
        )
    }

    // Validate every machine path before DXF generation.
    static check(drawing) {
        for (const line of [
            ...drawing.cut,
            ...drawing.score
        ]) {
            const valid = this.zones.some(
                r => line.every(
                    ([x, y]) =>
                        x >= r.x - 1e-6 &&
                        x <= r.x + r.w + 1e-6 &&
                        y >= r.y - 1e-6 &&
                        y <= r.y + r.h + 1e-6
                )
            )

            if (!valid) {
                throw Error(
                    'Unsafe DXF path on ' + drawing.name
                )
            }
        }
    }

    // Generate the safety template for browser previews.
    static svg() {
        const gray = this.areas.map(
            ([x, y, w, h]) =>
                `<rect
                    x="${x}"
                    y="${y}"
                    width="${w}"
                    height="${h}"
                    fill="#b3b2b2"/>`
        ).join('')

        return gray
            + '<g stroke="black" stroke-width=".5">'
            + '<rect x="10.02" y="10.04" width="5" height="5" fill="black"/>'
            + '<path d="M180 10 H200 V30 M30 287 H10 V267" fill="none"/>'
            + '</g>'
    }

    // Generate the safety template for the PDF assembly guide.
    static pdf() {
        const gray = this.areas.map(
            ([x, y, w, h]) => [
                x,
                297 - y - h,
                w,
                h,
                're f'
            ].join(' ')
        ).join('\n')

        return 'q .702 .698 .698 rg\n'
            + gray
            + '\n0 g 0 G .5 w 10.02 281.96 5 5 re B\n'
            + '180 287 m 200 287 l 200 267 l S\n'
            + '30 10 m 10 10 l 10 30 l S Q\n'
    }
}
