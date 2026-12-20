export default class Config {
    static WIDTH = 210
    static HEIGHT = 297

    static GAP = 2

    static TAB_INSET = 2
    static TAB_MIN_BASE = 5
    static TAB_DEPTH = 7

    static EPSILON = 1e-8
    static EDGE_EPSILON = 1e-6
    static FLAT_ANGLE = .1
    static SCORE_ANGLE = 1
    static PLANE_TOLERANCE = .001

    static get flatCosine() {
        return Math.cos(
            this.FLAT_ANGLE * Math.PI / 180
        )
    }

    static CUT_COLOR = '#ff0000'
    static SCORE_COLOR = '#0000ff'

    static CUT_INDEX = 1
    static SCORE_INDEX = 5
}
