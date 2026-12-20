export default class Config {
    static WIDTH = 210
    static HEIGHT = 297

    static MARGIN_LEFT = 6
    static MARGIN_RIGHT = 6
    static MARGIN_TOP = 10
    static MARGIN_BOTTOM = 6

    static GAP = 2

    static TAB_DEPTH = 5
    static TAB_MIN_DEPTH = .2
    static TAB_RATIO = .32
    static TAB_TARGET_DEPTH = 2
    static TAB_TARGET_AREA = 8

    static EPSILON = 1e-8
    static EDGE_EPSILON = 1e-6
    static FLAT_ANGLE = .1
    static TAB_FACTORS = [1, .75, .5, .25, .125]

    static get flatCosine() {
        return Math.cos(
            this.FLAT_ANGLE * Math.PI / 180
        )
    }

    static CUT_COLOR = '#ff0000'
    static SCORE_COLOR = '#0000ff'

    static CUT_INDEX = 1
    static SCORE_INDEX = 5

    static get availableWidth() {
        return this.WIDTH
            - this.MARGIN_LEFT
            - this.MARGIN_RIGHT
    }

    static get availableHeight() {
        return this.HEIGHT
            - this.MARGIN_TOP
            - this.MARGIN_BOTTOM
    }
}
