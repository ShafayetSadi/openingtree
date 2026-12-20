// Run with `npm run test:unit` (tests the Babel output in dist/).
const test = require('node:test')
const assert = require('node:assert')

global.window = {}
const R = require('../../dist/app/GameReview.js')
const { parseInfo } = require('../../dist/app/Engine.js')

// White leaves the queen on b5 to be taken (5. d3??) and Black, the player,
// misses it (5... h6).
const game = { moves: 'e4 e5 Nf3 Nc6 Qe2 Nf6 Qb5 a6 d3 h6', result: '1-0', white: 'opp', black: 'me', date: '2025.01.01', url: 'https://example.org/g1' }
const cps = [30, 30, 30, 30, 20, 20, 0, 0, 0, -900, -50]
const evals = cps.map(cp => ({ cp }))
evals[9] = { cp: -900, best: 'a6b5', pv: 'a6b5 c2c4' }
evals[10] = { cp: -50, best: 'b5a4', pv: 'b5a4 b7b5' }

test('win chances follow the lichess curve', () => {
  assert.strictEqual(R.winPercent(0), 50)
  assert(R.winPercent(300) > 75 && R.winPercent(300) < 80)
  assert(Math.abs(R.winPercent(-200) + R.winPercent(200) - 100) < 1e-9)
  assert.strictEqual(R.winFor({ mate: 3 }, 'white') > 99.9, true)
  assert.strictEqual(R.winFor({ mate: 3 }, 'black') < 0.1, true)
})

test('engine scores are turned to White\'s side', () => {
  assert.deepStrictEqual(R.whiteScore({ cp: 40 }, 'b'), { cp: -40 })
  assert.deepStrictEqual(R.whiteScore({ mate: -2 }, 'b'), { mate: 2 })
  assert.deepStrictEqual(R.whiteScore({ cp: 40 }, 'w'), { cp: 40 })
})

test('reads UCI info lines and skips unfinished bounds', () => {
  assert.deepStrictEqual(parseInfo('info depth 12 seldepth 18 multipv 1 score cp -35 nodes 9 pv e2e4 e7e5'),
    { score: { cp: -35 }, pv: ['e2e4', 'e7e5'] })
  assert.deepStrictEqual(parseInfo('info depth 3 score mate 2 pv h5f7').score, { mate: 2 })
  assert.strictEqual(parseInfo('info depth 9 score cp 20 lowerbound nodes 5 pv e2e4'), null)
  assert.strictEqual(parseInfo('info string NNUE enabled'), null)
})

test('a missed chance after an opponent blunder', () => {
  const review = R.reviewGame(game, evals, 'black', 0)
  assert.strictEqual(review.moments.length, 1)
  const m = review.moments[0]
  assert.strictEqual(m.playedSan, 'h6')
  assert.strictEqual(m.ply, 9)
  assert.strictEqual(m.severity, 'blunder')
  assert.strictEqual(m.missedChance, true)
  assert.strictEqual(m.opponentSan, 'd3')
  assert.strictEqual(m.bestSan, 'axb5')
  assert.deepStrictEqual(m.sansBefore, game.moves.split(' ').slice(0, 9))
  assert.strictEqual(m.evalBefore, '+9.0')
  assert.strictEqual(m.evalAfter, '+0.5')
  assert(m.reasons.some(r => r.includes('blundered with 5. d3')), m.reasons.join(' | '))
  assert(m.reasons.some(r => r === 'axb5 wins the queen.'), m.reasons.join(' | '))
  const s = review.stats
  assert.strictEqual(s.chances, 1)
  assert.strictEqual(s.taken, 0)
  assert.strictEqual(s.missed, 1)
  assert.strictEqual(s.blunders, 1)
  assert.strictEqual(s.thrownWins, 1, 'was winning and lost')
  assert.strictEqual(s.moves, 5)
})

test('playing the engine move counts as no loss, and taking the chance counts', () => {
  const took = { ...game, moves: 'e4 e5 Nf3 Nc6 Qe2 Nf6 Qb5 a6 d3 axb5', result: '0-1' }
  const tookEvals = evals.slice()
  tookEvals[10] = { cp: -880 }
  const review = R.reviewGame(took, tookEvals, 'black', 0)
  assert.strictEqual(review.moments.length, 0)
  assert.strictEqual(review.stats.chances, 1)
  assert.strictEqual(review.stats.taken, 1)
  assert.strictEqual(review.stats.thrownWins, 0)
})

test('from White\'s side the same game has no player mistakes but one blunder', () => {
  const review = R.reviewGame(game, evals, 'white', 0)
  assert.strictEqual(review.stats.blunders, 1)
  assert.strictEqual(review.moments[0].playedSan, 'd3')
  assert.strictEqual(review.moments[0].missedChance, false)
})

test('reviews that do not fit the game are ignored', () => {
  assert.strictEqual(R.reviewGame(game, evals.slice(1), 'black', 0), null)
  assert.strictEqual(R.reviewGame({ ...game, moves: 'e4 e4' }, evals, 'black', 0), null)
})

test('finished positions are scored without the engine', () => {
  const mated = R.replay('f3 e5 g4 Qh4#'.split(' '))
  assert.deepStrictEqual(mated[mated.length - 1].terminal, { cp: -10000 })
  assert.strictEqual(R.replay(['e4'])[1].terminal, null)
  assert.strictEqual(R.formatScore({ cp: -10000 }, 'white'), 'Lost')
  assert.strictEqual(R.formatScore({ mate: -2 }, 'black'), 'M2')
})

test('saved reviews are keyed by url, or by the game itself', () => {
  assert(R.reviewKey(game).endsWith(game.url))
  const noUrl = { ...game, url: null }
  assert.strictEqual(R.reviewKey(noUrl), R.reviewKey({ ...noUrl }))
  assert.notStrictEqual(R.reviewKey(noUrl), R.reviewKey({ ...noUrl, moves: 'e4 e5' }))
})

test('material and phase', () => {
  assert.strictEqual(R.materialBalance('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1', 'black'), 9)
  assert.strictEqual(R.phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 0), 'opening')
  assert.strictEqual(R.phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 40), 'middlegame')
  assert.strictEqual(R.phaseOf('4k3/pp3r2/8/8/8/8/PP6/4KR2 w - - 0 1', 40), 'endgame')
})
