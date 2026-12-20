import Config from './Config.js'

export default class Pdf {
    constructor() {
        this.objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
        ]

        this.kids = []
        this.index = new Map()
    }

    static generate(drawings) {
        const pdf = new Pdf()

        for (const drawing of drawings) {
            pdf.addDrawing(drawing)
        }

        pdf.addIndex()

        return pdf.build()
    }

    format(value) {
        return value.toFixed(6)
    }

    // Append a vector page to the document.
    addPage(stream) {
        const k = 72 / 25.4
        const id = this.objects.length + 1

        this.kids.push(id + ' 0 R')

        const width = this.format(Config.WIDTH * k)
        const height = this.format(Config.HEIGHT * k)

        const body = 'q '
            + this.format(k)
            + ' 0 0 '
            + this.format(k)
            + ' 0 0 cm\n'
            + stream
            + 'Q\n'

        this.objects.push(
            '<< /Type /Page /Parent 2 0 R '
            + '/MediaBox [0 0 '
            + width
            + ' '
            + height
            + '] '
            + '/Resources << /Font << /F 3 0 R >> >> '
            + '/Contents '
            + (id + 1)
            + ' 0 R >>'
        )

        this.objects.push(
            '<< /Length '
            + body.length
            + ' >>\nstream\n'
            + body
            + 'endstream'
        )
    }

    text(text, x, y, size) {
        const safe = String(text)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^ -~]/g, '?')

        const hex = Array.from(
            safe,
            c => c.charCodeAt(0).toString(16)
        ).join('')

        return '0 g BT /F '
            + size
            + ' Tf '
            + x
            + ' '
            + (Config.HEIGHT - y)
            + ' Td <'
            + hex
            + '> Tj ET\n'
    }

    path(points) {
        return points.map(
            ([x, y], i) =>
                this.format(x)
                + ' '
                + this.format(Config.HEIGHT - y)
                + (i ? ' l ' : ' m ')
        ).join('')
    }

    addDrawing(drawing) {
        let stream = this.text(
            drawing.title.slice(0, 75),
            6,
            6,
            3
        )

        const rgb = drawing.color.map(
            value => this.format(value)
        ).join(' ')

        // Fill faces and glue tabs with the material color.
        stream += rgb
            + ' rg '
            + rgb
            + ' RG 1 j 0.06 w\n'

        for (const polygon of drawing.fills) {
            stream += this.path(polygon) + 'h B\n'
        }

        // Draw solid black contours with white outlines.
        for (const line of drawing.cut) {
            stream += this.path(line)
                + '1 G .48 w S '
                + this.path(line)
                + '0 G .24 w S\n'
        }

        // Draw alternating black and white fold lines.
        for (const line of drawing.score) {
            stream += '[] 0 d 1 G .36 w '
                + this.path(line)
                + 'S [1.2 1.2] 0 d 0 G '
                + this.path(line)
                + 'S\n'
        }

        stream += '[] 0 d 0 g 1 G\n'

        for (const label of drawing.labels) {
            if (!this.index.has(label.id)) {
                this.index.set(label.id, [])
            }

            this.index.get(label.id).push({
                name: drawing.name,
                role: label.role,
                part: label.part
            })

            stream += this.identifier(label)
        }

        this.addPage(stream)
    }

    // Draw black identifiers with white outlines.
    identifier(label) {
        const { id, p, angle, size } = label

        if (size <= 0) return ''

        const c = Math.cos(angle)
        const t = Math.sin(angle)

        const matrix = [
            c,
            -t,
            t,
            c,
            p[0],
            Config.HEIGHT - p[1]
        ].map(value => this.format(value)).join(' ')

        const x = -.278 * String(id).length * size
        const y = -.35 * size

        const text = 'BT /F '
            + this.format(size)
            + ' Tf '
            + this.format(x)
            + ' '
            + this.format(y)
            + ' Td ('
            + id
            + ') Tj ET\n'

        return 'q '
            + matrix
            + ' cm '
            + this.format(size * .16)
            + ' w 1 G 0 g 1 j '
            + 'BT 1 Tr ET\n'
            + text
            + 'BT 0 Tr ET\n'
            + text
            + 'Q\n'
    }

    // Generate a seam lookup index.
    addIndex() {
        const rows = [...this.index].sort(
            (a, b) => a[0] - b[0]
        )

        const columns = 3

        const count = Math.floor(
            (Config.HEIGHT - 28) / 5
        )

        for (
            let start = 0;
            start < rows.length;
            start += count * columns
        ) {
            let stream = this.text(
                'Assembly guide',
                6,
                9,
                4.5
            )

            stream += this.text(
                'Number / Tab > Target / Strip = separate glue strip required',
                6,
                15,
                2.7
            )

            rows
                .slice(start, start + count * columns)
                .forEach(([id, pair], i) => {
                    const tab = pair.find(
                        entry => entry.role === 'tab'
                    )

                    const target = pair.find(
                        entry => entry.role === 'target'
                    )

                    const reference = tab && target
                        ? tab.name + ' > ' + target.name
                        : 'Strip '
                        + pair.map(entry => entry.name).join(' / ')

                    const x = 6
                        + Math.floor(i / count)
                        * (Config.WIDTH - 12)
                        / columns

                    const y = 23 + i % count * 5

                    stream += this.text(
                        id + '    ' + reference,
                        x,
                        y,
                        2.7
                    )
                })

            this.addPage(stream)
        }
    }

    build() {
        this.objects[1] = '<< /Type /Pages /Count '
            + this.kids.length
            + ' /Kids ['
            + this.kids.join(' ')
            + '] >>'

        let output = '%PDF-1.4\n'

        let xref = 'xref\n0 '
            + (this.objects.length + 1)
            + '\n0000000000 65535 f \n'

        this.objects.forEach((object, i) => {
            xref += String(output.length).padStart(10, '0')
                + ' 00000 n \n'

            output += (i + 1)
                + ' 0 obj\n'
                + object
                + '\nendobj\n'
        })

        return output
            + xref
            + 'trailer\n<< /Size '
            + (this.objects.length + 1)
            + ' /Root 1 0 R >>\nstartxref\n'
            + output.length
            + '\n%%EOF'
    }
}
