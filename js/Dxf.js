import Sheet from './Sheet.js'
import Config from './Config.js'
import Geometry from './Geometry.js'

export default class Dxf {
    static SCORE_INSET = .5
    static SCORE_LIMIT = .15

    static trimScore([a, b]) {
        const length = Geometry.distance(a, b)

        if (length <= Config.EPSILON) {
            return [a, b]
        }

        const ratio = Math.min(
            this.SCORE_INSET / length,
            this.SCORE_LIMIT
        )

        const offset = Geometry.mul(
            Geometry.sub(b, a),
            ratio
        )

        return [
            Geometry.add(a, offset),
            Geometry.sub(b, offset)
        ]
    }

    static generate(drawing) {
        Sheet.check(drawing)

        const rows = [
            0, 'SECTION',
            2, 'HEADER',

            9, '$ACADVER',
            1, 'AC1015',

            9, '$INSUNITS',
            70, 4,

            9, '$MEASUREMENT',
            70, 1,

            9, '$EXTMIN',
            10, 0,
            20, 0,
            30, 0,

            9, '$EXTMAX',
            10, Config.WIDTH,
            20, Config.HEIGHT,
            30, 0,

            0, 'ENDSEC',

            0, 'SECTION',
            2, 'TABLES',

            0, 'TABLE',
            2, 'LTYPE',
            70, 1,

            0, 'LTYPE',
            2, 'CONTINUOUS',
            70, 0,
            3, 'Solid line',
            72, 65,
            73, 0,
            40, 0,

            0, 'ENDTAB',

            0, 'TABLE',
            2, 'LAYER',
            70, 3,

            0, 'LAYER',
            2, '0',
            70, 0,
            62, 7,
            6, 'CONTINUOUS'
        ]

        const layers = [
            [
                'SCORE',
                Config.SCORE_INDEX,
                drawing.score.map(line => this.trimScore(line))
            ],
            [
                'CUT',
                Config.CUT_INDEX,
                drawing.cut
            ]
        ]

        for (const [name, color] of layers) {
            rows.push(
                0, 'LAYER',
                2, name,
                70, 0,
                62, color,
                6, 'CONTINUOUS'
            )
        }

        rows.push(
            0, 'ENDTAB',
            0, 'ENDSEC',

            0, 'SECTION',
            2, 'BLOCKS',
            0, 'ENDSEC',

            0, 'SECTION',
            2, 'ENTITIES'
        )

        // Emit scoring paths before cutting paths.
        for (const [name, color, lines] of layers) {
            for (const line of lines) {
                for (let i = 1; i < line.length; i++) {
                    const a = line[i - 1]
                    const b = line[i]

                    if (
                        Geometry.distance(a, b) < Config.EPSILON
                    ) {
                        continue
                    }

                    rows.push(
                        0, 'LINE',

                        8, name,
                        62, color,
                        6, 'CONTINUOUS',

                        10, a[0].toFixed(6),
                        20, (-a[1]).toFixed(6),
                        30, 0,

                        11, b[0].toFixed(6),
                        21, (-b[1]).toFixed(6),
                        31, 0
                    )
                }
            }
        }

        rows.push(
            0, 'ENDSEC',
            0, 'EOF',
            ''
        )

        return rows.join('\r\n')
    }
}
