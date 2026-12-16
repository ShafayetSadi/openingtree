// Run with `npm run test:unit` (tests the Babel output in dist/).
const test = require('node:test')
const assert = require('node:assert')

global.window = {}
const OpeningGraph = require('../../dist/app/OpeningGraph.js').default
const W = require('../../dist/app/WeakSpots.js')
const { Chess } = require('chess.js')

// "tester" is the player; each game is [moves, result]
function build(color, games) {
  const g = new OpeningGraph('standard')
  games.forEach(([moves, result], i) => {
    const c = new Chess()
    const parsed = []
    moves.split(' ').forEach(m => {
      const src = c.fen()
      const mv = c.move(m)
      parsed.push({ sourceFen: src, targetFen: c.fen(), moveSan: mv.san })
    })
    const white = color === 'white' ? 'tester' : 'opp'
    const black = color === 'white' ? 'opp' : 'tester'
    g.addPGN({ result, white, black, whiteElo: '1500', blackElo: '1500', date: '2025.01.01', numberOfPlys: parsed.length, url: 'u' + i }, parsed, c.fen(), color)
  })
  return g
}
const rep = (line, results) => results.map(r => [line, r])
const line = spot => spot.sans.join(' ')

// The Sicilian with 3.d4 goes badly; everything else goes well
const games = [
  ...rep('e4 e5 Nf3 Nc6 Bc4', ['1-0', '1-0', '1-0', '1-0', '1-0', '1-0', '1/2-1/2', '0-1']),
  ...rep('e4 c5 Nf3 d6 d4', ['0-1', '0-1', '0-1', '0-1', '0-1', '1/2-1/2']),
  ...rep('e4 c5 Nc3 Nc6', ['1-0', '1-0', '0-1']),
  ...rep('d4 d5 c4', ['1-0', '1-0', '1-0', '1-0', '1-0', '0-1']),
]
const asWhite = build('white', games)

test('finds the deepest weak position and not the parents it explains', () => {
  const { overall, spots } = W.findWeakSpots(asWhite, 'white', 'standard', { minGames: 5 })
  assert.strictEqual(overall.count, 23)
  assert.deepStrictEqual(spots.map(line), ['e4 c5 Nf3 d6 d4'])
  assert.strictEqual(spots[0].count, 6)
  assert.strictEqual(spots[0].losses, 5)
  assert.strictEqual(spots[0].draws, 1)
  assert.strictEqual(spots[0].fens.length, 6)
})

test('keeps a weak position whose losses are spread over thin lines', () => {
  const spread = build('white', [
    ...rep('e4 e5 Nf3', ['1-0', '1-0', '1-0', '1-0', '1-0', '1-0']),
    ...rep('e4 c5 Nf3 d6', ['0-1', '0-1']), ...rep('e4 c5 Nf3 Nc6', ['0-1', '0-1']),
    ...rep('e4 c5 Nf3 e6', ['0-1', '1/2-1/2']), ...rep('e4 c5 Nc3', ['0-1']),
  ])
  const spots = W.findWeakSpots(spread, 'white', 'standard', { minGames: 5 }).spots
  assert(spots.some(s => line(s) === 'e4 c5 Nf3' || line(s) === 'e4 c5'), JSON.stringify(spots.map(line)))
  assert(!spots.some(s => line(s) === 'e4'))
})

test('respects the minimum number of games', () => {
  const { spots } = W.findWeakSpots(asWhite, 'white', 'standard', { minGames: 7 })
  assert(!spots.some(s => s.count < 7))
})

test('scores from the player\'s side', () => {
  const asBlack = build('black', games)
  const { spots } = W.findWeakSpots(asBlack, 'black', 'standard', { minGames: 5 })
  assert(!spots.some(s => line(s).startsWith('e4 c5 Nf3')))
})

test('reads positions reached by a single game', () => {
  const one = build('white', [['e4 e5', '0-1']])
  assert.deepStrictEqual(W.resultsFor(one, new Chess().fen(), 'white'), { count: 1, wins: 0, draws: 0, losses: 1, score: 0 })
})

test('handles an empty tree and suggests sensible minimums', () => {
  assert.deepStrictEqual(W.findWeakSpots(new OpeningGraph('standard'), 'white', 'standard'), { overall: null, spots: [] })
  assert.strictEqual(W.suggestedMinGames(119), 5)
  assert.strictEqual(W.suggestedMinGames(20), 3)
})
