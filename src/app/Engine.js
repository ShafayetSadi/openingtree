// Runs Stockfish (public/stockfish) in a Web Worker and evaluates one
// position at a time. Requests wait in a queue; urgent ones (checking a move
// the user just tried) go to the front.

const ENGINE_URL = `${process.env.PUBLIC_URL || ''}/stockfish/stockfish.js`

export default class Engine {
    constructor() {
        this.worker = null
        this.ready = null
        this.queue = []
        this.current = null
        this.listener = null
    }

    start() {
        if (this.ready) {
            return this.ready
        }
        this.ready = new Promise((resolve, reject) => {
            try {
                // not `new Worker(...)`: worker-plugin would try to bundle
                // the prebuilt engine, which is served as a static file
                let WorkerClass = window.Worker
                this.worker = new WorkerClass(ENGINE_URL)
            } catch (e) {
                reject(e)
                return
            }
            this.listener = (line) => {
                if (line === 'uciok') {
                    this.send('setoption name Hash value 32')
                    this.send('isready')
                } else if (line === 'readyok') {
                    this.listener = (l) => this.onLine(l)
                    resolve()
                }
            }
            this.worker.onmessage = (e) => this.listener && this.listener(String(e.data))
            this.worker.onerror = (e) => {
                let error = new Error('The chess engine could not start')
                reject(error)
                this.fail(error)
            }
            this.send('uci')
        })
        return this.ready
    }

    send(command) {
        this.worker.postMessage(command)
    }

    // Resolves to { score: { cp } or { mate }, bestMove, pv } for the side to
    // move. bestMove and pv are in UCI notation (e2e4, e7e8q).
    evaluate(fen, depth, urgent = false) {
        return new Promise((resolve, reject) => {
            let job = { fen, depth, resolve, reject }
            if (urgent) {
                this.queue.unshift(job)
            } else {
                this.queue.push(job)
            }
            this.start().then(() => this.next(), reject)
        })
    }

    // Drops queued work that has not started.
    cancelPending() {
        let pending = this.queue
        this.queue = []
        pending.forEach((job) => job.reject(cancelled()))
    }

    next() {
        if (this.current || this.queue.length === 0) {
            return
        }
        this.current = { ...this.queue.shift(), info: null }
        this.send(`position fen ${this.current.fen}`)
        this.send(`go depth ${this.current.depth}`)
    }

    onLine(line) {
        let job = this.current
        if (!job) {
            return
        }
        if (line.startsWith('info ') && line.includes(' pv ') && !/ multipv [2-9]/.test(line)) {
            let info = parseInfo(line)
            if (info) {
                job.info = info
            }
        } else if (line.startsWith('bestmove')) {
            let bestMove = line.split(' ')[1]
            this.current = null
            let info = job.info || { score: { cp: 0 }, pv: [] }
            job.resolve({
                score: info.score,
                bestMove: bestMove && bestMove !== '(none)' ? bestMove : null,
                pv: info.pv,
            })
            this.next()
        }
    }

    fail(error) {
        let jobs = (this.current ? [this.current] : []).concat(this.queue)
        this.current = null
        this.queue = []
        jobs.forEach((job) => job.reject(error))
    }

    terminate() {
        this.fail(cancelled())
        if (this.worker) {
            this.worker.terminate()
        }
        this.worker = null
        this.ready = null
    }
}

export function isCancelled(error) {
    return !!(error && error.cancelled)
}

function cancelled() {
    let error = new Error('cancelled')
    error.cancelled = true
    return error
}

// "info depth 12 ... score cp -35 ... pv e2e4 e7e5" -> { score: { cp: -35 }, pv: [...] }
export function parseInfo(line) {
    let parts = line.split(' ')
    let scoreAt = parts.indexOf('score')
    let pvAt = parts.indexOf('pv')
    if (scoreAt < 0 || pvAt < 0) {
        return null
    }
    // upper/lowerbound scores come from an unfinished search
    if (parts[scoreAt + 3] === 'lowerbound' || parts[scoreAt + 3] === 'upperbound') {
        return null
    }
    let value = parseInt(parts[scoreAt + 2])
    let score = parts[scoreAt + 1] === 'mate' ? { mate: value } : { cp: value }
    return { score, pv: parts.slice(pvAt + 1).filter(Boolean) }
}
