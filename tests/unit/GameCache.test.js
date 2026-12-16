// Run with `npm run test:unit` (tests the Babel output in dist/).
const test = require('node:test')
const assert = require('node:assert')

global.window = {}
const G = require('../../dist/app/GameCache.js')
const C = require('../../dist/app/Constants.js')

const noLimit = { [C.FILTER_NAME_DOWNLOAD_LIMIT]: C.MAX_DOWNLOAD_LIMIT }
const stats = [{ date: '2025.03.27', url: 'a' }, { date: '2025.01.02', url: 'b' }, { date: '????.??.??' }]

test('reads PGN dates and finds the newest game', () => {
  assert.strictEqual(G.parsePgnDate('2025.03.27').getDate(), 27)
  assert.strictEqual(G.parsePgnDate('????.??.??'), null)
  assert.strictEqual(G.parsePgnDate(undefined), null)
  assert.strictEqual(G.latestGameDate(stats).getMonth(), 2)
})

test('fetches new games from the day before the newest saved game', () => {
  const from = G.incrementalFromDate({ complete: true, pgnStats: stats }, noLimit)
  assert.strictEqual(from.getDate(), 26)
  assert.strictEqual(from.getMonth(), 2)
})

test('needs a full reload for incomplete, limited or undated trees', () => {
  assert.strictEqual(G.incrementalFromDate({ complete: false, pgnStats: stats }, noLimit), null)
  assert.strictEqual(G.incrementalFromDate({ complete: true, pgnStats: stats }, { [C.FILTER_NAME_DOWNLOAD_LIMIT]: 500 }), null)
  assert.strictEqual(G.incrementalFromDate({ complete: true, pgnStats: [{ date: '?' }] }, noLimit), null)
})

test('a later "from" date chosen by the user wins', () => {
  const userFrom = new Date(2025, 5, 1)
  assert.strictEqual(G.incrementalFromDate({ complete: true, pgnStats: stats }, { ...noLimit, [C.FILTER_NAME_FROM_DATE]: userFrom }), userFrom)
})

test('cache keys ignore username case but not filters or colour', () => {
  const base = { site: 'chesscom', playerName: 'Tester', playerColor: 'white', variant: 'standard', advancedFilters: {} }
  assert.strictEqual(G.treeCacheKey(base), G.treeCacheKey({ ...base, playerName: ' tester ' }))
  assert.notStrictEqual(G.treeCacheKey(base), G.treeCacheKey({ ...base, advancedFilters: { rapid: false } }))
  assert.notStrictEqual(G.treeCacheKey(base), G.treeCacheKey({ ...base, playerColor: 'black' }))
  assert.strictEqual(G.gameKey({ url: 'x' }), 'x')
  assert.strictEqual(G.gameKey({ url: null }), null)
})

test('without IndexedDB everything resolves quietly', async () => {
  assert.deepStrictEqual(await Promise.all([G.loadTree('k'), G.saveTree({ key: 'k' }), G.clearTrees()]), [null, null, null])
})
