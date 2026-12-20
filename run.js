class Migration {
    static deps = {
        Config: [],
        Geometry: ['Config'],
        Glb: ['Geometry'],
        Pattern: ['Config', 'Geometry'],
        Layout: ['Config'],
        Drawing: ['Config', 'Geometry'],
        Dxf: ['Config', 'Geometry'],
        Pdf: ['Config'],
        App: ['Glb', 'Pattern', 'Layout', 'Drawing', 'Dxf', 'Pdf']
    }

    static tabCode = `
    // Prefer the largest usable contact area on either side.
    tab(a, b) {
        const candidates = []

        for (const edge of [a, b]) {
            for (const factor of Config.TAB_FACTORS) {
                const shape = this.tabShape(edge, factor)

                if (shape) {
                    candidates.push(shape)
                }
            }
        }

        candidates.sort(
            (a, b) => b.area - a.area
        )

        for (const { edge, polygon } of candidates) {
            if (!this.fit(edge.face.part, polygon)) {
                continue
            }

            edge.tab = polygon

            return true
        }

        return false
    }

    // Clip the trapezoid against the unfolded destination triangle.
    tabShape(edge, factor) {
        const G = Pattern
        const { a, b, mate } = edge

        const length = G.distance(a, b)

        if (length <= Config.EPSILON) {
            return null
        }

        // Build a local coordinate system along the shared edge.
        const u = G.mul(
            G.sub(b, a),
            1 / length
        )

        const v = [
            u[1],
            -u[0]
        ]

        // Unfold the destination triangle around the shared edge.
        const points = this.unfold(
            mate,
            b,
            a
        )

        const tip = points[
            (mate.i + 2) % 3
        ]

        const offset = G.sub(tip, a)

        const x = G.dot(offset, u)
        const h = G.dot(offset, v)

        if (h <= Config.EPSILON) {
            return null
        }

        // Combine the triangle and trapezoid boundaries.
        const left = Math.max(
            1,
            x / h
        )

        const right = Math.max(
            1,
            (length - x) / h
        )

        // Compute the intersection of both lateral boundaries.
        const peak = length / (left + right)

        const depth = Math.min(
            peak,
            Config.TAB_DEPTH,
            length * Config.TAB_RATIO
        ) * factor

        if (depth < Config.TAB_MIN_DEPTH) {
            return null
        }

        const start = left * depth
        const end = length - right * depth

        // Convert local coordinates back into island coordinates.
        const at = distance => G.add(
            a,
            G.add(
                G.mul(u, distance),
                G.mul(v, depth)
            )
        )

        const polygon = [
            a,
            at(start)
        ]

        // Collapse coincident vertices into a single triangular tip.
        if (end - start > Config.EPSILON) {
            polygon.push(at(end))
        }

        polygon.push(b)

        const area = depth
            * (length + Math.max(0, end - start))
            / 2

        return {
            edge,
            polygon,
            area
        }
    }`

    static build(source) {
        const modules = {}

        for (let body of source.split(/(?=^class )/m)) {
            const name = body.match(/^class (\w+)/)[1]

            const imports = this.deps[name].map(
                dep => "import " + dep + " from './" + dep + ".js'"
            )

            if (name === 'Config') {
                body = body.replace(
                    'static FLAT_EPSILON = 1e-10',
                    `static EDGE_EPSILON = 1e-6
    static FLAT_ANGLE = .1
    static TAB_FACTORS = [1, .75, .5, .25, .125]

    static get flatCosine() {
        return Math.cos(
            this.FLAT_ANGLE * Math.PI / 180
        )
    }`
                )
            }

            if (name === 'Pattern') {
                body = body
                    .replace(
                        /cosine\s*> 1 - Config\.FLAT_EPSILON/,
                        'cosine >= Config.flatCosine'
                    )
                    .replaceAll(
                        '< 1e-7',
                        '<= Config.EDGE_EPSILON'
                    )
                    .replace(
                        /    \/\/ Try both sides[\s\S]*$/,
                        () => this.tabCode + '\n}'
                    )
            }

            const prefix = imports.length
                ? imports.join('\n') + '\n\n'
                : ''

            modules[name] = prefix
                + 'export default '
                + body.trim()
                + '\n'
        }

        return modules
    }

    static run() {
        const fs = require('node:fs')
        const crypto = require('node:crypto')
        const { execFileSync } = require('node:child_process')

        process.chdir(__dirname)

        const html = fs.readFileSync(
            'index.html',
            'utf8'
        )

        const oldTag = '<script src="app.js" defer></script>'
        const newTag = '<script type="module" src="./js/App.js"></script>'

        // Prevent duplicate migrations.
        if (
            html.includes(newTag) &&
            !fs.existsSync('app.js') &&
            Object.keys(this.deps).every(
                name => fs.existsSync('js/' + name + '.js')
            )
        ) {
            console.log('Already migrated.')

            return
        }

        // Validate the current project structure.
        if (
            html.split(oldTag).length !== 2 ||
            fs.existsSync('js')
        ) {
            throw Error(
                'Unexpected index.html or existing js directory.'
            )
        }

        const source = fs.readFileSync(
            'app.js',
            'utf8'
        )
            .replace(/\r\n/g, '\n')
            .trim()

        // Verify the source version before modifying any files.
        const hash = crypto
            .createHash('sha256')
            .update(source)
            .digest('hex')

        const expectedHash = '817e6cce06ade7c93ca30a79d6d8868c6e4f94b1c41c95253261efb599a795e7'

        if (hash !== expectedHash) {
            throw Error(
                'Unknown app.js version. No files changed.'
            )
        }

        console.log('Source version verified.')

        const modules = this.build(source)

        // Check every generated module before writing files.
        for (const [name, code] of Object.entries(modules)) {
            execFileSync(
                process.execPath,
                ['--input-type=module', '--check'],
                { input: code }
            )

            console.log('Validated: js/' + name + '.js')
        }

        // Preserve the original files.
        const backup = fs.mkdtempSync('.unfold-backup-')

        console.log('Backup: ' + backup)

        fs.copyFileSync(
            'index.html',
            backup + '/index.html'
        )

        fs.copyFileSync(
            'app.js',
            backup + '/app.js'
        )

        // Stage all generated files before replacing the originals.
        fs.mkdirSync(backup + '/modules')

        for (const [name, code] of Object.entries(modules)) {
            fs.writeFileSync(
                backup + '/modules/' + name + '.js',
                code,
                'utf8'
            )
        }

        fs.writeFileSync(
            backup + '/new.html',
            html.replace(oldTag, newTag),
            'utf8'
        )

        fs.renameSync(
            backup + '/modules',
            'js'
        )

        let updated = false

        try {
            fs.renameSync(
                backup + '/new.html',
                'index.html'
            )

            updated = true

            fs.unlinkSync('app.js')
        } catch (error) {
            // Restore the previous project structure.
            if (updated) {
                fs.copyFileSync(
                    backup + '/index.html',
                    'index.html'
                )
            }

            fs.renameSync(
                'js',
                backup + '/modules'
            )

            throw error
        }

        console.log('')
        console.log('Migration complete.')
        console.log('Created modules: ' + Object.keys(modules).length)
        console.log('Updated: index.html')
        console.log('Removed: app.js')
        console.log('Original files: ' + backup)
    }

    static {
        this.run()
    }
}