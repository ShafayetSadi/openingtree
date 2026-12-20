import React from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faUser } from '@fortawesome/free-solid-svg-icons'
import * as Constants from '../../app/Constants'
import { parsePgnDate } from '../../app/GameCache'
import GameReviewer from '../../app/GameReviewer'
import {
    INACCURACY, addStats, emptyStats, formatScore, moveLabel, moveToUci,
    reviewGame, reviewKey, whiteScore, winFor,
} from '../../app/GameReview'

const GAME_COUNTS = [10, 25, 50, 100, 250]
const PAGE = 25
// a move tried while practising counts as right if it is this close to best
const GOOD_ENOUGH = INACCURACY

// Checks the player's games with Stockfish and lists their mistakes and the
// opponent blunders they did not punish; each one can be practised on the
// board.
export default class Mistakes extends React.Component {
    constructor(props) {
        super(props)
        this.reviewer = new GameReviewer()
        this.state = {
            status: this.reviewer.status,
            gameCount: 25,
            filter: 'all',
            sort: 'loss',
            shown: PAGE,
            selectedId: null,
            practice: null, // { id, result: 'waiting'|'checking'|'right'|'wrong', message }
            savedLoaded: false,
        }
        this.reviewCache = new Map()
        this.gamesCache = null
    }

    componentDidMount() {
        this.unsubscribe = this.reviewer.subscribe((status) => this.setState({ status }))
        this.loadSavedIfReady()
    }

    componentDidUpdate(prevProps) {
        if (prevProps.openingGraph !== this.props.openingGraph ||
            prevProps.openingGraph.graph !== this.props.openingGraph.graph ||
            prevProps.settings.playerColor !== this.props.settings.playerColor) {
            // a different set of games: forget what was worked out for the old one
            this.reviewer.stop()
            this.stopPractice()
            this.reviewCache = new Map()
            this.setState({ savedLoaded: false, selectedId: null, shown: PAGE })
        }
        if (prevProps.isDownloading && !this.props.isDownloading) {
            this.setState({ savedLoaded: false })
        }
        this.loadSavedIfReady()
    }

    componentWillUnmount() {
        this.unsubscribe()
        this.reviewer.stop()
        this.reviewer.engine.terminate()
        this.props.setBoardMoveListener(null)
    }

    loadSavedIfReady() {
        if (this.state.savedLoaded || !this.props.isOpen || this.props.isDownloading || !this.canReview()) {
            return
        }
        this.setState({ savedLoaded: true })
        this.reviewer.loadSaved(this.games())
    }

    canReview() {
        let { settings, variant, gamesProcessed } = this.props
        return gamesProcessed > 0 && variant === Constants.VARIANT_STANDARD &&
            (settings.playerColor === Constants.PLAYER_COLOR_WHITE ||
                settings.playerColor === Constants.PLAYER_COLOR_BLACK)
    }

    // Loaded games that have their moves, newest first.
    games() {
        let pgnStats = this.props.openingGraph.graph.pgnStats
        let key = [pgnStats, pgnStats.length]
        if (!this.gamesCache || this.gamesCache.key[0] !== key[0] || this.gamesCache.key[1] !== key[1]) {
            let games = pgnStats
                .filter((game) => game && game.moves)
                .map((game, order) => ({ game, order, date: parsePgnDate(game.date) }))
                .sort((a, b) => ((b.date || 0) - (a.date || 0)) || (a.order - b.order))
                .map((entry) => entry.game)
            this.gamesCache = { key, games }
        }
        return this.gamesCache.games
    }

    // Review results for the games analyzed so far.
    results() {
        let playerColor = this.props.settings.playerColor
        let stats = emptyStats()
        let moments = []
        this.games().forEach((game) => {
            let evals = this.reviewer.evalsFor(game)
            if (!evals) {
                return
            }
            let key = reviewKey(game)
            let cached = this.reviewCache.get(key)
            if (!cached || cached.evals !== evals) {
                cached = { evals, result: reviewGame(game, evals, playerColor, game.index) }
                this.reviewCache.set(key, cached)
            }
            if (cached.result) {
                addStats(stats, cached.result.stats)
                moments.push(...cached.result.moments)
            }
        })
        return { stats, moments }
    }

    start() {
        let games = this.games().slice(0, this.state.gameCount)
        this.reviewer.run(games)
    }

    // --- choosing and practising a moment

    select(moment) {
        this.stopPractice()
        this.setState({ selectedId: moment.id })
        this.showOnBoard(moment, true)
    }

    showOnBoard(moment, withArrows) {
        let { settings, settingsChange } = this.props
        if (settings.orientation !== settings.playerColor) {
            settingsChange('orientation', settings.playerColor)
        }
        this.props.playLine(moment.sansBefore)
        let shapes = []
        if (withArrows) {
            shapes.push({ orig: moment.played.from, dest: moment.played.to, brush: 'red' })
            if (moment.best) {
                shapes.push({ orig: moment.best.from, dest: moment.best.to, brush: 'green' })
            }
        }
        this.props.setBoardAnnotation({ fen: moment.fen, shapes })
    }

    startPractice(moment) {
        this.setState({ selectedId: moment.id, practice: { id: moment.id, result: 'waiting', message: null } })
        this.showOnBoard(moment, false)
        this.props.setBoardMoveListener((boardMove) => this.tryMove(moment, boardMove))
    }

    stopPractice() {
        clearTimeout(this.resetTimer)
        this.props.setBoardMoveListener(null)
        if (this.state.practice) {
            this.setState({ practice: null })
        }
    }

    tryMove(moment, { fenBefore, fenAfter, move }) {
        let practice = this.state.practice
        if (!practice || practice.id !== moment.id || practice.result === 'right' ||
            fenBefore.split(' ').slice(0, 4).join(' ') !== moment.fen.split(' ').slice(0, 4).join(' ')) {
            return
        }
        let uci = moveToUci(move)
        if (uci === moment.bestUci) {
            this.solved(moment, `Yes! ${move.san} is the engine's move.`)
            return
        }
        this.setPractice(moment, 'checking', `Checking ${move.san}…`)
        this.reviewer.evaluate(fenAfter).then((result) => {
            let turn = fenAfter.split(' ')[1]
            let evaluation = whiteScore(result.score, turn)
            let win = winFor(evaluation, this.props.settings.playerColor)
            if (win >= moment.winBefore - GOOD_ENOUGH) {
                this.solved(moment, `${move.san} works too (${formatScore(evaluation, this.props.settings.playerColor)}).`)
                return
            }
            let again = move.san === moment.playedSan
                ? `${move.san} is what you played in the game. `
                : `${move.san} leaves you at ${formatScore(evaluation, this.props.settings.playerColor)}. `
            this.setPractice(moment, 'wrong', `${again}Try again.`)
            this.resetTimer = setTimeout(() => {
                if (this.state.practice && this.state.practice.id === moment.id) {
                    this.showOnBoard(moment, false)
                }
            }, 1200)
        }).catch(() => this.setPractice(moment, 'waiting', null))
    }

    solved(moment, message) {
        this.props.setBoardMoveListener(null)
        this.setPractice(moment, 'right', message)
    }

    setPractice(moment, result, message) {
        if (this.state.practice && this.state.practice.id === moment.id) {
            this.setState({ practice: { id: moment.id, result, message } })
        }
    }

    // --- rendering

    render() {
        let { settings, variant, gamesProcessed, isDownloading, isOpen } = this.props
        if (!gamesProcessed) {
            return <div className="infoMessage">No games loaded yet. Choose a player in the
                <span className="navLinkButton" onClick={() => this.props.switchToUserTab()}> <FontAwesomeIcon icon={faUser} /> Setup</span> tab,
                then click Analyze games.</div>
        }
        if (variant !== Constants.VARIANT_STANDARD) {
            return <div className="infoMessage">Mistakes are only found in standard chess games.</div>
        }
        if (settings.playerColor !== Constants.PLAYER_COLOR_WHITE &&
            settings.playerColor !== Constants.PLAYER_COLOR_BLACK) {
            return <div className="infoMessage">Finding mistakes needs a player and a color.
                Pick White or Black in the Setup tab.</div>
        }
        if (isDownloading) {
            return <div className="infoMessage">You can check your games for mistakes when they finish loading.</div>
        }
        if (!isOpen) {
            return null
        }
        let games = this.games()
        if (games.length === 0) {
            return <div className="infoMessage">These games were saved before move lists were kept.
                Load them again from the Setup tab to check them for mistakes.</div>
        }
        let { stats, moments } = this.results()
        return <div className="mistakes">
            {this.controls(games, stats)}
            {stats.games > 0 && this.summary(stats)}
            {stats.games > 0 && this.list(moments)}
        </div>
    }

    controls(games, stats) {
        let { status, gameCount } = this.state
        let counts = GAME_COUNTS.filter((n) => n < games.length).concat([games.length])
        let selected = Math.min(gameCount, games.length)
        let toCheck = games.slice(0, selected).filter((game) => !this.reviewer.evalsFor(game)).length
        return <div className="mistakesHeader">
            {status.running
                ? <div className="mistakesProgress">
                    <div className="mistakesProgressText">
                        Checking game {Math.min(status.done + 1, status.total)} of {status.total}
                        {status.positions > 0 ? `, move ${Math.ceil((status.position + 1) / 2)} of ${Math.ceil(status.positions / 2)}` : ''}
                    </div>
                    <div className="mistakesBar">
                        <span style={{ width: `${progressPercent(status)}%` }} />
                    </div>
                    <button type="button" className="mistakesButton" onClick={() => this.reviewer.stop()}>Stop</button>
                </div>
                : <div className="mistakesStart">
                    <label>
                        Check your last{' '}
                        <select value={selected}
                            onChange={(e) => this.setState({ gameCount: parseInt(e.target.value) })}>
                            {counts.map((n) => <option key={n} value={n}>{n === games.length && n > 10 ? `${n} (all)` : n}</option>)}
                        </select>
                        {' '}games with Stockfish
                    </label>
                    <button type="button" className="mistakesButton primary" disabled={toCheck === 0}
                        onClick={() => this.start()}>
                        {toCheck === 0 ? 'Done' : stats.games > 0 ? `Check ${toCheck} more` : 'Find my mistakes'}
                    </button>
                    <span className="mistakesHint">
                        {toCheck > 0
                            ? `About ${estimate(toCheck)}. Keeps running on other tabs; finished games are saved.`
                            : 'All of these games have been checked.'}
                    </span>
                </div>}
            {status.error && <div className="mistakesError">Stockfish stopped: {status.error}</div>}
        </div>
    }

    summary(stats) {
        let perGame = (n) => (n / stats.games).toFixed(1)
        let takenPercent = stats.chances ? Math.round(stats.taken / stats.chances * 100) : null
        let phases = ['opening', 'middlegame', 'endgame']
        let phaseTotal = phases.reduce((sum, phase) => sum + stats.byPhase[phase], 0)
        return <div className="mistakesSummary">
            <div className="mistakesTiles">
                <Tile value={perGame(stats.blunders)} label="blunders a game" />
                <Tile value={perGame(stats.mistakes)} label="mistakes a game" />
                <Tile value={takenPercent === null ? '–' : `${takenPercent}%`}
                    label={`of ${stats.chances} opponent blunders punished`} />
                <Tile value={stats.thrownWins} label="winning positions not won" />
            </div>
            {phaseTotal > 0 && <div className="mistakesPhases">
                <span className="mistakesPhasesLabel">Where they happen</span>
                <span className="phaseBar">
                    {phases.map((phase) => <span key={phase} className={`phase-${phase}`}
                        style={{ flexGrow: stats.byPhase[phase] }} />)}
                </span>
                <span className="phaseLegend">
                    {phases.map((phase) => <span key={phase}>
                        <i className={`phase-${phase}`} />{capitalize(phase)} {Math.round(stats.byPhase[phase] / phaseTotal * 100)}%
                    </span>)}
                </span>
            </div>}
            <p className="mistakesAdvice">{advice(stats)}</p>
            <p className="mistakesFootnote">From {stats.games} checked game{stats.games === 1 ? '' : 's'}.</p>
        </div>
    }

    list(moments) {
        let { filter, sort, shown } = this.state
        let counts = {
            all: moments.length,
            blunders: visibleMoments(moments, 'blunders').length,
            missed: visibleMoments(moments, 'missed').length,
        }
        let visible = visibleMoments(moments, filter, sort)
        if (moments.length === 0) {
            return <div className="infoMessage">No mistakes found in the checked games. Nice!</div>
        }
        return <div>
            <div className="mistakesFilters">
                {[['all', 'All'], ['blunders', 'Your blunders'], ['missed', 'Missed chances']].map(([key, label]) =>
                    <button type="button" key={key} className={`chip ${filter === key ? 'active' : ''}`}
                        onClick={() => this.setState({ filter: key, shown: PAGE })}>
                        {label} <span className="chipCount">{counts[key]}</span>
                    </button>)}
                <select className="mistakesSort" value={sort} aria-label="Sort"
                    onChange={(e) => this.setState({ sort: e.target.value })}>
                    <option value="loss">Biggest first</option>
                    <option value="recent">Newest first</option>
                </select>
            </div>
            <ol className="mistakeList">
                {visible.slice(0, shown).map((moment) => this.row(moment))}
            </ol>
            {visible.length > shown && <button type="button" className="mistakesMore"
                onClick={() => this.setState({ shown: shown + PAGE })}>
                Show more ({visible.length - shown} left)
            </button>}
        </div>
    }

    row(moment) {
        let selected = this.state.selectedId === moment.id
        let practice = this.state.practice && this.state.practice.id === moment.id ? this.state.practice : null
        let opponent = this.props.settings.playerColor === Constants.PLAYER_COLOR_WHITE ? moment.game.black : moment.game.white
        let kind = moment.missedChance ? 'Missed chance' : moment.severity === 'blunder' ? 'Blunder' : 'Mistake'
        let kindClass = moment.missedChance ? 'missed' : moment.severity
        return <li key={moment.id} className={selected ? 'selected' : ''}>
            <button type="button" className="mistake" onClick={() => this.select(moment)} aria-expanded={selected}>
                <span className="mistakeMain">
                    <span className="mistakeTitle">
                        <span className={`mistakeKind ${kindClass}`}>{kind}</span>
                        {moveLabel(moment.ply, moment.playedSan)}
                    </span>
                    <span className="mistakeMeta">
                        {capitalize(moment.phase)} · vs {opponent || '?'}{moment.game.date ? ` · ${formatDate(moment.game.date)}` : ''}
                    </span>
                </span>
                <span className="mistakeEval" title="Engine evaluation for you, before and after the move">
                    {moment.evalBefore} <span aria-hidden="true">→</span><span className="srOnly"> to </span> <b>{moment.evalAfter}</b>
                </span>
            </button>
            {selected && <div className="mistakeDetail">
                {practice ? this.practiceView(moment, practice) : <React.Fragment>
                    <ul className="mistakeReasons">
                        {moment.reasons.map((reason, i) => <li key={i}>{reason}</li>)}
                    </ul>
                    {moment.bestSan && <p className="mistakeBest">
                        <span className="arrowKey red" /> You played <b>{moment.playedSan}</b>
                        <span className="arrowKey green" /> Best: <b>{moment.bestSan}</b>
                        {moment.bestLine.length > 1 && <span className="mistakeLine"> ({formatLine(moment.ply, moment.bestLine)})</span>}
                    </p>}
                    <div className="mistakeActions">
                        <button type="button" className="mistakesButton primary" onClick={() => this.startPractice(moment)}>
                            Practise this position
                        </button>
                        {moment.bestLine.length > 0 && <button type="button" className="mistakesButton"
                            onClick={() => this.props.playLine(moment.sansBefore.concat(moment.bestLine))}>
                            Play the best line
                        </button>}
                        {moment.game.url && <a className="mistakesButton" href={moment.game.url}
                            target="_blank" rel="noopener noreferrer">Open game</a>}
                    </div>
                </React.Fragment>}
            </div>}
        </li>
    }

    practiceView(moment, practice) {
        let side = this.props.settings.playerColor === Constants.PLAYER_COLOR_WHITE ? 'White' : 'Black'
        let prompt = moment.missedChance
            ? `Your opponent just played ${moveLabel(moment.ply - 1, moment.opponentSan)}. How do you punish it?`
            : `Find a better move for ${side} than ${moment.playedSan}.`
        return <div className="practice">
            <p className="practicePrompt">{prompt} Make your move on the board.</p>
            {practice.message && <p className={`practiceResult ${practice.result}`} role="status">{practice.message}</p>}
            <div className="mistakeActions">
                {practice.result === 'right'
                    ? <React.Fragment>
                        {moment.bestLine.length > 0 && <button type="button" className="mistakesButton"
                            onClick={() => this.props.playLine(moment.sansBefore.concat(moment.bestLine))}>
                            Play the best line
                        </button>}
                        {this.nextButton(moment)}
                    </React.Fragment>
                    : <React.Fragment>
                        <button type="button" className="mistakesButton" onClick={() => this.select(moment)}>
                            Show the answer
                        </button>
                        {this.nextButton(moment)}
                    </React.Fragment>}
            </div>
        </div>
    }

    nextButton(moment) {
        let next = this.nextMoment(moment)
        if (!next) {
            return null
        }
        return <button type="button" className="mistakesButton primary" onClick={() => this.startPractice(next)}>
            Next position
        </button>
    }

    // the one after this in the list as shown now
    nextMoment(moment) {
        let { moments } = this.results()
        let { filter, sort } = this.state
        let visible = visibleMoments(moments, filter, sort)
        let at = visible.findIndex((m) => m.id === moment.id)
        return at >= 0 && at + 1 < visible.length ? visible[at + 1] : null
    }
}

// filter: 'all', 'blunders' (not counting missed chances) or 'missed'
function visibleMoments(moments, filter, sort) {
    let visible = moments.filter((m) => filter === 'all' ||
        (filter === 'missed' ? m.missedChance : m.severity === 'blunder' && !m.missedChance))
    if (sort) {
        visible.sort(sort === 'loss'
            ? (a, b) => b.loss - a.loss
            : (a, b) => (gameTime(b.game) - gameTime(a.game)) || (b.ply - a.ply))
    }
    return visible
}

function Tile({ value, label }) {
    return <div className="mistakesTile">
        <span className="mistakesTileValue">{value}</span>
        <span className="mistakesTileLabel">{label}</span>
    </div>
}

// One suggestion, aimed at the biggest problem the numbers show.
function advice(stats) {
    let phases = Object.entries(stats.byPhase).sort((a, b) => b[1] - a[1])
    let total = phases.reduce((sum, [, n]) => sum + n, 0)
    if (stats.chances >= 3 && stats.taken / stats.chances < 0.6) {
        return 'Your opponents blunder often, and you miss many of those chances. After every move they make, ' +
            'ask: what did that move stop defending? Look at every check and capture before choosing your move.'
    }
    if (stats.blunders / stats.games >= 1) {
        return 'Most points are lost to blunders. Before you move, check what your move leaves undefended ' +
            'and what checks and captures your opponent has in reply.'
    }
    if (stats.thrownWins >= 2) {
        return 'You reach winning positions but do not always win them. When ahead, trade pieces, ' +
            'keep your king safe and look for your opponent\'s threats before your own.'
    }
    if (total >= 5 && phases[0][1] / total >= 0.5) {
        let tips = {
            opening: 'Most mistakes come in the opening: the Weak spots tab shows which lines to study.',
            middlegame: 'Most mistakes come in the middlegame: daily tactics puzzles help most here.',
            endgame: 'Most mistakes come in the endgame: practise basic endgames (king activity, passed pawns, rook endings).',
        }
        return tips[phases[0][0]]
    }
    return 'Work through the positions below. Practise each one until you find the move without the answer.'
}

function progressPercent(status) {
    if (!status.total) {
        return 0
    }
    let within = status.positions ? status.position / status.positions : 0
    return Math.min(100, (status.done + within) / status.total * 100)
}

// about a second a game on a fast computer; allow for slower ones
function estimate(games) {
    let minutes = Math.round(games * 2 / 60)
    return minutes < 1 ? 'a minute' : minutes === 1 ? '1 minute' : `${minutes} minutes`
}

function gameTime(game) {
    let date = parsePgnDate(game.date)
    return date ? date.getTime() : 0
}

function formatDate(pgnDate) {
    let date = parsePgnDate(pgnDate)
    return date ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : pgnDate
}

// "12. Nf3 Nc6 13. Bb5" for a line starting at this ply
function formatLine(ply, sans) {
    return sans.map((san, i) => {
        let at = ply + i
        if (at % 2 === 0) return `${Math.floor(at / 2) + 1}. ${san}`
        return i === 0 ? `${Math.floor(at / 2) + 1}... ${san}` : san
    }).join(' ')
}

function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1)
}
