import Config from './Config.js'
import Glb from './Glb.js'
import Pattern from './Pattern.js'
import Layout from './Layout.js'
import Drawing from './Drawing.js'
import Dxf from './Dxf.js'
import Pdf from './Pdf.js'

export default class App {
    static {
        window.addEventListener(
            'DOMContentLoaded',
            () => new App()
        )
    }

    constructor() {
        for (const id of [
            'file',
            'drop',
            'axis',
            'size',
            'tabDepth',
            'status',
            'info',
            'form',
            'output'
        ]) {
            this[id] = document.getElementById(id)
        }

        this.button = document.getElementById('generate')

        this.urls = []
        this.model = null
        this.filename = ''

        this.file.onchange = () => {
            this.load(this.file.files[0])
            this.file.value = ''
        }

        this.drop.ondragover = event => {
            event.preventDefault()
            this.drop.classList.add('active')
        }

        this.drop.ondragleave = () => {
            this.drop.classList.remove('active')
        }

        this.drop.ondrop = event => {
            event.preventDefault()

            this.drop.classList.remove('active')

            this.load(event.dataTransfer.files[0])
        }

        this.axis.onchange = () => {
            this.resetSize()
        }

        this.form.oninput = () => {
            this.clear()
        }

        this.form.onsubmit = event => {
            event.preventDefault()
            this.generate()
        }
    }

    clear() {
        this.output.replaceChildren()

        this.urls.forEach(url => {
            URL.revokeObjectURL(url)
        })

        this.urls = []

        this.message('')
    }

    message(text, type = '') {
        this.status.textContent = text
        this.status.className = type
    }

    resetSize() {
        if (!this.model) return

        const dimension = this.model.size[
            this.axis.value
        ]

        this.size.value = Number(
            (dimension * 100).toPrecision(8)
        )
    }

    sanitize(value) {
        return value
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
    }

    async load(file) {
        if (!file) return

        this.clear()

        this.model = null
        this.filename = ''

        this.button.disabled = true
        this.info.textContent = ''
        this.size.value = ''

        const token = this.token = Symbol()

        try {
            if (!file.name.toLowerCase().endsWith('.glb')) {
                throw Error('Only GLB files are supported.')
            }

            this.message('Loading model...')

            const buffer = await file.arrayBuffer()

            if (token !== this.token) return

            this.model = new Glb(buffer)

            this.filename = this.sanitize(
                file.name.replace(/\.glb$/i, '')
            ) || 'Model'

            const dimensions = this.model.size
                .map(n => +(n * 100).toFixed(4))
                .join(' × ')

            const materials = new Set(
                this.model.faces.map(face => face.material)
            )

            this.info.textContent = [
                file.name,
                dimensions + ' cm',
                this.model.faces.length + ' triangles',
                materials.size + ' materials'
            ].join(' · ')

            if (!this.model.size[this.axis.value]) {
                this.axis.value = this.model.size.findIndex(
                    n => n > 0
                )
            }

            this.resetSize()

            this.button.disabled = false

            this.message('')
        } catch (error) {
            if (token === this.token) {
                this.message(error.message, 'error')
            }
        }
    }

    createUrl(data, type) {
        const blob = new Blob([data], { type })
        const url = URL.createObjectURL(blob)

        this.urls.push(url)

        return url
    }

    link(name, data, type) {
        const a = document.createElement('a')

        a.href = this.createUrl(data, type)
        a.download = name
        a.textContent = name

        return a
    }

    preview(drawing) {
        const img = document.createElement('img')

        img.src = this.createUrl(
            drawing.preview(),
            'image/svg+xml'
        )

        img.alt = drawing.title
        img.loading = 'lazy'

        return img
    }

    createPage(drawing, page) {
        const material = this.sanitize(
            page.material.replace(/^\d+\s+/, '')
        ) || 'Paper'

        const filename = [
            this.filename,
            drawing.name,
            material
        ].join('-')

        const card = document.createElement('article')
        const title = document.createElement('strong')
        const color = document.createElement('span')

        color.style.backgroundColor = drawing.cssColor

        title.append(
            color,
            document.createTextNode(drawing.title)
        )

        const link = this.link(
            filename + '.dxf',
            Dxf.generate(drawing),
            'application/dxf'
        )

        link.append(this.preview(drawing))

        const details = document.createElement('p')

        details.textContent = [
            drawing.partCount + ' parts',
            drawing.cut.length + ' cut paths',
            drawing.score.length + ' score paths'
        ].join(' · ')

        card.append(
            title,
            link,
            details
        )

        return card
    }

    async generate() {
        this.clear()

        if (!this.model) {
            this.message('Import a GLB first.', 'error')
            return
        }

        const token = this.token

        this.button.disabled = true

        this.message('Generating paper model...')

        // Allow the browser to update the interface.
        await new Promise(resolve => {
            setTimeout(resolve, 30)
        })

        if (token !== this.token) return

        try {
            const dimension = this.model.size[
                this.axis.value
            ]

            const target = this.size.valueAsNumber

            if (
                !Number.isFinite(target) ||
                target <= 0 ||
                dimension <= 0
            ) {
                throw Error('Invalid model dimensions.')
            }

            const scale = target * 10 / dimension

            const depth = this.tabDepth.valueAsNumber

            if (
                !Number.isFinite(depth) ||
                depth < .01
            ) {
                throw Error('Invalid tab depth.')
            }

            Config.TAB_DEPTH = depth

            const pattern = new Pattern(
                this.model.faces,
                scale
            )

            const pages = Layout.pack(pattern)

            const drawings = pages.map(
                (page, index) => new Drawing(
                    page,
                    index,
                    this.model.doc.materials
                )
            )

            const guide = this.link(
                this.filename + '-Assembly.pdf',
                Pdf.generate(drawings),
                'application/pdf'
            )

            guide.className = 'guide'

            this.output.append(guide)

            drawings.forEach((drawing, index) => {
                this.output.append(
                    this.createPage(
                        drawing,
                        pages[index]
                    )
                )
            })

            const messages = [
                pages.length + ' A4 sheets',
                pattern.parts.length + ' parts',
                pattern.seams + ' seams'
            ]

            if (this.model.degenerate) {
                messages.push(
                    this.model.degenerate
                    + ' degenerate triangles removed'
                )
            }

            if (pattern.ambiguous) {
                messages.push(
                    pattern.ambiguous
                    + ' ambiguous edges'
                )
            }

            if (pattern.missing) {
                messages.push(
                    pattern.missing
                    + ' seams without tabs'
                )
            }

            const warning = pattern.ambiguous
                || pattern.missing

            this.message(
                messages.join(' · '),
                warning ? 'warning' : ''
            )
        } catch (error) {
            this.clear()

            this.message(
                error.message,
                'error'
            )
        } finally {
            if (token === this.token) {
                this.button.disabled = false
            }
        }
    }
}
