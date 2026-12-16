import * as Constants from './Constants'
import { chessLogic, rootFen } from './chess/ChessLogic'
import { simplifiedFen } from './util'

// Finds positions in the loaded games that the player reaches often and
// scores clearly worse in than on average.

export const DEFAULT_OPTIONS = {
    minGames: 5,
    // the opening: up to 8 moves each
    maxPlies: 16,
    limit: 10,
    // ignore positions within this many points of the player's average
    margin: 0.05,
}

// Win/draw/loss counts from the player's side for one position, or null if
// no game reached it.
export function resultsFor(openingGraph, fullFen, playerColor) {
    let node = openingGraph.getNodeFromGraph(fullFen, false)
    let details = node && node.details
    if (details === undefined || details === null) {
        return null
    }
    let whiteWins = 0, blackWins = 0, draws = 0
    if (Number.isInteger(details)) {
        // a position reached by one game stores just that game's index
        let game = openingGraph.graph.pgnStats[details]
        if (!game) {
            return null
        }
        if (game.result === '1-0') whiteWins = 1
        else if (game.result === '0-1') blackWins = 1
        else draws = 1
    } else {
        whiteWins = details.whiteWins || 0
        blackWins = details.blackWins || 0
        draws = details.draws || 0
    }
    let asWhite = playerColor === Constants.PLAYER_COLOR_WHITE
    let wins = asWhite ? whiteWins : blackWins
    let losses = asWhite ? blackWins : whiteWins
    let count = wins + losses + draws
    if (count === 0) {
        return null
    }
    return { count, wins, draws, losses, score: (wins + draws / 2) / count }
}

export function findWeakSpots(openingGraph, playerColor, variant, options = {}) {
    let opts = { ...DEFAULT_OPTIONS, ...options }
    let start = rootFen(variant)
    let overall = resultsFor(openingGraph, start, playerColor)
    if (!overall || !openingGraph.hasMoves) {
        return { overall: null, spots: [] }
    }
    let playerTurn = playerColor === Constants.PLAYER_COLOR_WHITE ? 'w' : 'b'

    // breadth first, so each position is listed with its shortest line
    let candidates = []
    let seen = new Set([simplifiedFen(start)])
    let queue = [{ fen: start, sans: [], fens: [start] }]
    while (queue.length > 0) {
        let { fen, sans, fens } = queue.shift()
        if (sans.length >= opts.maxPlies) {
            continue
        }
        let node = openingGraph.getNodeFromGraph(fen, false)
        if (!node || !node.playedBy) {
            continue
        }
        Object.keys(node.playedBy).forEach((san) => {
            let chess = chessLogic(variant, fen)
            let move = chess.move(san, { sloppy: true })
            if (!move) {
                // can happen with transpositions (e.g. en passant)
                return
            }
            let childFen = chess.fen()
            let key = simplifiedFen(childFen)
            if (seen.has(key)) {
                return
            }
            seen.add(key)
            let results = resultsFor(openingGraph, childFen, playerColor)
            // fewer games here means fewer further down this line too
            if (!results || results.count < opts.minGames) {
                return
            }
            let line = { fen: childFen, sans: [...sans, move.san], fens: [...fens, childFen] }
            if (results.score < overall.score - opts.margin) {
                candidates.push({
                    ...line,
                    ...results,
                    playerToMove: childFen.split(' ')[1] === playerTurn,
                    impact: results.count * (overall.score - results.score),
                })
            }
            queue.push(line)
        })
    }

    // A position whose poor score comes from deeper positions already listed
    // adds nothing (e.g. 1.e4 looks weak only because of one bad Sicilian
    // line). Deepest first, take out the games of the listed positions below
    // each candidate and keep it only if what is left is still weak.
    let kept = []
    candidates
        .sort((a, b) => b.sans.length - a.sans.length)
        .forEach((candidate) => {
            let below = kept.filter((spot) => isPrefix(candidate.sans, spot.sans))
            let topmost = below.filter((spot) =>
                !below.some((other) => other !== spot && isPrefix(other.sans, spot.sans)))
            let rest = topmost.reduce((left, spot) => ({
                wins: left.wins - spot.wins,
                draws: left.draws - spot.draws,
                losses: left.losses - spot.losses,
            }), { wins: candidate.wins, draws: candidate.draws, losses: candidate.losses })
            let restCount = rest.wins + rest.draws + rest.losses
            let restScore = restCount > 0 ? (rest.wins + rest.draws / 2) / restCount : 1
            if (restCount >= opts.minGames && restScore < overall.score - opts.margin) {
                kept.push(candidate)
            }
        })
    let spots = kept
        .sort((a, b) => b.impact - a.impact)
        .slice(0, opts.limit)
    return { overall, spots }
}

// A minimum game count that suits how many games are loaded.
export function suggestedMinGames(totalGames) {
    if (totalGames >= 1000) return 20
    if (totalGames >= 300) return 10
    if (totalGames >= 60) return 5
    return 3
}

function isPrefix(shorter, longer) {
    return shorter.length < longer.length && shorter.every((san, i) => longer[i] === san)
}

