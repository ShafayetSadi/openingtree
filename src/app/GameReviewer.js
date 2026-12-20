import Engine, { isCancelled } from './Engine'
import { loadReview, saveReview } from './GameCache'
import {
    REVIEW_DEPTH, REVIEW_VERSION, replay, gameSans, reviewKey, whiteScore,
} from './GameReview'

// Runs the engine over games one position at a time, saving each finished
// game so it is never analyzed twice. Listeners hear about progress.
export default class GameReviewer {
    constructor() {
        this.engine = new Engine()
        this.reviews = new Map() // review key -> evals
        this.listeners = new Set()
        this.status = { running: false, done: 0, total: 0, position: 0, positions: 0, error: null }
        this.runId = 0
    }

    subscribe(listener) {
        this.listeners.add(listener)
        return () => this.listeners.delete(listener)
    }

    update(status) {
        this.status = { ...this.status, ...status }
        this.listeners.forEach((listener) => listener(this.status))
    }

    evalsFor(game) {
        return this.reviews.get(reviewKey(game)) || null
    }

    // Loads saved reviews for these games, without running the engine.
    loadSaved(games) {
        return Promise.all(games.map((game) => this.loadOne(game))).then(() => this.update({}))
    }

    loadOne(game) {
        let key = reviewKey(game)
        if (this.reviews.has(key)) {
            return Promise.resolve(true)
        }
        return loadReview(key).then((record) => {
            if (record && record.version === REVIEW_VERSION && Array.isArray(record.evals)) {
                this.reviews.set(key, record.evals)
                return true
            }
            return false
        })
    }

    // Analyzes the games in order, skipping any already done.
    run(games) {
        let runId = ++this.runId
        let stillRunning = () => runId === this.runId
        this.update({ running: true, done: 0, total: games.length, position: 0, positions: 0, error: null })
        let index = 0
        let step = () => {
            if (!stillRunning()) {
                return Promise.resolve()
            }
            if (index >= games.length) {
                this.update({ running: false })
                return Promise.resolve()
            }
            let game = games[index++]
            return this.loadOne(game)
                .then((saved) => saved ? null : this.analyze(game, stillRunning))
                .then(() => {
                    if (stillRunning()) {
                        this.update({ done: index, position: 0, positions: 0 })
                    }
                    return step()
                })
        }
        return step().catch((error) => {
            if (!isCancelled(error) && stillRunning()) {
                console.log(error)
                this.update({ running: false, error: error.message || String(error) })
            }
        })
    }

    stop() {
        this.runId++
        this.engine.cancelPending()
        this.update({ running: false })
    }

    analyze(game, stillRunning) {
        let positions = replay(gameSans(game))
        if (!positions) {
            return Promise.resolve()
        }
        let evals = []
        let next = (i) => {
            if (!stillRunning()) {
                return Promise.resolve()
            }
            if (i >= positions.length) {
                let key = reviewKey(game)
                this.reviews.set(key, evals)
                return saveReview({ key, version: REVIEW_VERSION, depth: REVIEW_DEPTH, savedAt: Date.now(), evals })
            }
            this.update({ position: i, positions: positions.length })
            let position = positions[i]
            if (position.terminal) {
                evals.push({ ...position.terminal })
                return next(i + 1)
            }
            return this.engine.evaluate(position.fen, REVIEW_DEPTH).then((result) => {
                let turn = position.fen.split(' ')[1]
                let evaluation = whiteScore(result.score, turn)
                if (result.bestMove) {
                    evaluation.best = result.bestMove
                    evaluation.pv = result.pv.slice(0, 8).join(' ')
                }
                evals.push(evaluation)
                return next(i + 1)
            })
        }
        return next(0)
    }

    // Engine check of a move tried while practising: the score after it,
    // for the side that played it.
    evaluate(fen, depth = REVIEW_DEPTH) {
        return this.engine.evaluate(fen, depth, true)
    }
}
