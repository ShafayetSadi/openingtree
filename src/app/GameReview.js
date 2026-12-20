import * as Constants from './Constants'
import { chessLogic } from './chess/ChessLogic'

// Turns engine evaluations of a game into the moments worth studying: moves
// where the player threw away a good position, and moves where the opponent
// blundered and the player did not take advantage.
//
// A review stores one evaluation per position, from White's side, before
// each move and after the last one: { cp } or { mate }, plus the engine's
// best move and line (UCI) where there is one.

// bump to throw away saved reviews when the format or analysis changes
export const REVIEW_VERSION = 1
export const REVIEW_DEPTH = 12

// How much a move lowers the mover's chance of winning, in percentage
// points. The same thresholds as lichess.
export const INACCURACY = 5
export const MISTAKE = 10
export const BLUNDER = 15
// from here on the player is clearly winning
const WINNING = 85

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const MATE_CP = 10000

// Chance of winning (0-100) for a centipawn score, as lichess estimates it.
export function winPercent(cp) {
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

// A score as centipawns, with mates as very large scores (sooner = larger).
export function scoreToCp(score) {
    if (score.mate !== undefined && score.mate !== null) {
        return score.mate > 0 ? MATE_CP - score.mate : -MATE_CP - score.mate
    }
    return score.cp
}

// Engine scores are for the side to move; reviews keep them for White.
export function whiteScore(score, turn) {
    if (turn === 'w') {
        return { ...score }
    }
    return score.mate !== undefined && score.mate !== null ? { mate: -score.mate } : { cp: -score.cp }
}

export function winFor(evaluation, color) {
    let white = winPercent(scoreToCp(evaluation))
    return color === Constants.PLAYER_COLOR_WHITE ? white : 100 - white
}

// The evaluation of a finished position, or null if the engine is needed.
export function terminalEvaluation(chess) {
    if (chess.in_checkmate()) {
        // the side to move has been mated
        return { cp: chess.turn() === 'w' ? -MATE_CP : MATE_CP }
    }
    if (chess.in_stalemate() || chess.insufficient_material()) {
        return { cp: 0 }
    }
    return null
}

// Where a game's review is saved. Games from a site are known by their url;
// others (PGN files) by their players, date and moves.
export function reviewKey(game, depth = REVIEW_DEPTH) {
    let id = game.url || `h${hash([game.white, game.black, game.date, game.moves].join('|'))}`
    return `${REVIEW_VERSION}:${depth}:${id}`
}

export function gameSans(game) {
    return game && game.moves ? game.moves.split(' ').filter(Boolean) : []
}

// Positions before each move and after the last, with the moves played.
export function replay(sans) {
    let chess = chessLogic(Constants.VARIANT_STANDARD)
    let positions = []
    for (let san of sans) {
        let fen = chess.fen()
        let move = chess.move(san, { sloppy: true })
        if (!move) {
            return null
        }
        positions.push({ fen, move })
    }
    positions.push({ fen: chess.fen(), move: null, terminal: terminalEvaluation(chess) })
    return positions
}

export function moveToUci(move) {
    return move.from + move.to + (move.promotion || '')
}

// Plays UCI moves from a position and returns their SAN, stopping at the
// first one that does not fit.
export function uciToSan(fen, ucis, max = ucis.length) {
    let chess = chessLogic(Constants.VARIANT_STANDARD, fen)
    let sans = []
    for (let uci of ucis.slice(0, max)) {
        let move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
        if (!move) {
            break
        }
        sans.push(move.san)
    }
    return sans
}

// Finds the moments to study in one reviewed game, plus counts for the
// summary. playerColor is the side the player had.
export function reviewGame(game, evals, playerColor, gameIndex) {
    let sans = gameSans(game)
    let positions = replay(sans)
    if (!positions || !evals || evals.length !== positions.length) {
        return null
    }
    let opponentColor = playerColor === Constants.PLAYER_COLOR_WHITE
        ? Constants.PLAYER_COLOR_BLACK : Constants.PLAYER_COLOR_WHITE
    let moverOf = (ply) => ply % 2 === 0 ? Constants.PLAYER_COLOR_WHITE : Constants.PLAYER_COLOR_BLACK

    let losses = positions.slice(0, -1).map((position, ply) => {
        if (evals[ply].best && evals[ply].best === moveToUci(position.move)) {
            // the engine's own move loses nothing, whatever a deeper search says
            return 0
        }
        let mover = moverOf(ply)
        return Math.max(0, winFor(evals[ply], mover) - winFor(evals[ply + 1], mover))
    })

    let stats = emptyStats()
    stats.games = 1
    let moments = []
    let bestWin = 0
    positions.slice(0, -1).forEach((position, ply) => {
        let mover = moverOf(ply)
        if (mover !== playerColor) {
            // the opponent blundered: did the player take advantage?
            if (losses[ply] >= BLUNDER && ply + 1 < losses.length) {
                stats.chances++
                if (losses[ply + 1] < MISTAKE) {
                    stats.taken++
                }
            }
            return
        }
        stats.moves++
        bestWin = Math.max(bestWin, winFor(evals[ply], playerColor))
        let loss = losses[ply]
        if (loss >= BLUNDER) stats.blunders++
        else if (loss >= MISTAKE) stats.mistakes++
        else if (loss >= INACCURACY) stats.inaccuracies++
        if (loss < MISTAKE) {
            return
        }
        let phase = phaseOf(position.fen, ply)
        stats.byPhase[phase]++
        let missedChance = ply > 0 && losses[ply - 1] >= BLUNDER
        if (missedChance) {
            stats.missed++
        }
        moments.push(buildMoment({
            game, gameIndex, sans, positions, evals, ply, loss, phase,
            missedChance, playerColor, opponentColor,
        }))
    })
    let won = (game.result === '1-0' && playerColor === Constants.PLAYER_COLOR_WHITE) ||
        (game.result === '0-1' && playerColor === Constants.PLAYER_COLOR_BLACK)
    if (bestWin >= WINNING && !won) {
        stats.thrownWins++
    }
    return { moments, stats }
}

function buildMoment({ game, gameIndex, sans, positions, evals, ply, loss, phase, missedChance, playerColor, opponentColor }) {
    let position = positions[ply]
    let before = evals[ply]
    let after = evals[ply + 1]
    let bestLine = before.pv ? uciToSan(position.fen, before.pv.split(' '), 6) : []
    let bestSan = bestLine[0] || null
    let moment = {
        id: `${reviewKey(game)}:${ply}`,
        game,
        gameIndex,
        ply,
        moveNumber: Math.floor(ply / 2) + 1,
        fen: position.fen,
        sansBefore: sans.slice(0, ply),
        playedSan: position.move.san,
        played: { from: position.move.from, to: position.move.to },
        bestSan,
        best: before.best ? { from: before.best.slice(0, 2), to: before.best.slice(2, 4) } : null,
        bestUci: before.best || null,
        bestLine,
        winBefore: winFor(before, playerColor),
        winAfter: winFor(after, playerColor),
        evalBefore: formatScore(before, playerColor),
        evalAfter: formatScore(after, playerColor),
        loss,
        severity: loss >= BLUNDER ? 'blunder' : 'mistake',
        missedChance,
        opponentSan: missedChance ? positions[ply - 1].move.san : null,
        phase,
    }
    moment.reasons = reasons(moment, positions, evals, playerColor, opponentColor)
    return moment
}

// Short explanations of what went wrong, from the engine lines.
function reasons(moment, positions, evals, playerColor, opponentColor) {
    let { ply, fen, bestSan, bestLine } = moment
    let before = evals[ply]
    let after = evals[ply + 1]
    let list = []
    let mateFor = (evaluation, color) => {
        if (evaluation.mate === undefined || evaluation.mate === null) return null
        let mate = color === Constants.PLAYER_COLOR_WHITE ? evaluation.mate : -evaluation.mate
        return mate > 0 ? mate : null
    }
    if (moment.missedChance) {
        list.push(`Your opponent had just blundered with ${moveLabel(ply - 1, moment.opponentSan)}.`)
    }
    let bestMate = mateFor(before, playerColor)
    let theirMate = mateFor(after, opponentColor)
    let baseline = materialBalance(fen, playerColor)
    if (bestMate && bestSan) {
        list.push(`You had mate in ${bestMate}, starting with ${bestSan}.`)
    } else if (bestLine.length > 0) {
        let gain = materialAfter(fen, bestLine, playerColor) - baseline
        if (gain >= 2) {
            list.push(`${bestSan} wins ${material(gain)}.`)
        }
    }
    let afterFen = positions[ply + 1].fen
    if (theirMate) {
        list.push(theirMate === 1 ? 'Your move allowed mate in one.' : `Your move allowed mate in ${theirMate}.`)
    } else if (after.pv) {
        let reply = uciToSan(afterFen, after.pv.split(' '), 4)
        let balance = materialAfter(afterFen, reply, playerColor)
        // count what the player's own move took, so a capture that loses
        // more back still shows as losing material
        let lost = baseline - balance
        if (lost >= 2 && reply.length > 0) {
            list.push(`It lets them win ${material(lost)} with ${reply[0]}.`)
        }
    }
    if (list.length === 0 || (list.length === 1 && moment.missedChance)) {
        if (moment.winBefore >= 60 && moment.winAfter <= 40) {
            list.push(`It turns a good position into a bad one. ${bestSan ? `${bestSan} was better.` : ''}`.trim())
        } else if (bestSan) {
            list.push(`${bestSan} was much stronger.`)
        }
    }
    return list
}

// "12. Nf3" or "12... Nf6"
export function moveLabel(ply, san) {
    let number = Math.floor(ply / 2) + 1
    return ply % 2 === 0 ? `${number}. ${san}` : `${number}... ${san}`
}

// Player's material minus the opponent's, in pawns.
export function materialBalance(fen, playerColor) {
    let board = fen.split(' ')[0]
    let mine = playerColor === Constants.PLAYER_COLOR_WHITE ? 'w' : 'b'
    let balance = 0
    for (let char of board) {
        let value = PIECE_VALUES[char.toLowerCase()]
        if (value === undefined) continue
        let side = char === char.toUpperCase() ? 'w' : 'b'
        balance += side === mine ? value : -value
    }
    return balance
}

function materialAfter(fen, sans, playerColor) {
    let chess = chessLogic(Constants.VARIANT_STANDARD, fen)
    sans.forEach((san) => chess.move(san))
    return materialBalance(chess.fen(), playerColor)
}

function material(points) {
    if (points >= 9) return 'the queen'
    if (points >= 5) return 'a rook'
    if (points >= 3) return 'a piece'
    return points >= 2 ? 'two pawns' : 'a pawn'
}

export function phaseOf(fen, ply) {
    let board = fen.split(' ')[0]
    let pieces = 0
    for (let char of board) {
        let piece = char.toLowerCase()
        if (piece !== 'p' && piece !== 'k' && PIECE_VALUES[piece]) {
            pieces += PIECE_VALUES[piece]
        }
    }
    // about a rook and a minor piece each, or less
    if (pieces <= 16) return 'endgame'
    if (ply < 24) return 'opening'
    return 'middlegame'
}

// "+1.2", "-0.4", "M3" (you mate) or "-M2" (you get mated), for the player.
export function formatScore(evaluation, playerColor) {
    let sign = playerColor === Constants.PLAYER_COLOR_WHITE ? 1 : -1
    if (evaluation.mate !== undefined && evaluation.mate !== null) {
        let mate = evaluation.mate * sign
        return mate > 0 ? `M${mate}` : `-M${-mate}`
    }
    let cp = evaluation.cp * sign
    if (Math.abs(cp) >= MATE_CP) {
        return cp > 0 ? 'Won' : 'Lost'
    }
    let pawns = (cp / 100).toFixed(1)
    return cp > 0 ? `+${pawns}` : pawns === '-0.0' ? '0.0' : pawns
}

export function emptyStats() {
    return {
        games: 0, moves: 0, blunders: 0, mistakes: 0, inaccuracies: 0, missed: 0,
        chances: 0, taken: 0, thrownWins: 0,
        byPhase: { opening: 0, middlegame: 0, endgame: 0 },
    }
}

export function addStats(total, stats) {
    Object.keys(total).forEach((key) => {
        if (key === 'byPhase') {
            Object.keys(total.byPhase).forEach((phase) => { total.byPhase[phase] += stats.byPhase[phase] })
        } else {
            total[key] += stats[key]
        }
    })
    return total
}

function hash(text) {
    let h = 5381
    for (let i = 0; i < text.length; i++) {
        h = ((h << 5) + h + text.charCodeAt(i)) | 0
    }
    return (h >>> 0).toString(36)
}
