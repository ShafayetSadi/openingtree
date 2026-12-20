// Run with `npm run test:unit` (tests the Babel output in dist/).
const test = require('node:test')
const assert = require('node:assert')

const store = {}
global.window = { localStorage: {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v) },
  removeItem: k => { delete store[k] } } }
const S = require('../../dist/app/SavedSetup.js')

function sampleSetup() {
  const filters = S.defaultAdvancedFilters()
  filters.rapid = false
  filters.rated = 'rated'
  filters.eloRange = [1045, 3000]
  filters.fromDate = new Date('2024-03-01T00:00:00Z')
  return { site: 'chesscom', playerName: 'someplayer', playerColor: 'white', variant: 'standard', advancedFilters: filters }
}

test('saves and restores a setup, including filters and dates', () => {
  const setup = sampleSetup()
  const written = S.saveSetup(setup, null)
  assert(written)
  assert.strictEqual(S.saveSetup(setup, written), written, 'unchanged setup is not rewritten')
  const loaded = S.loadSavedSetup()
  assert.strictEqual(loaded.playerName, 'someplayer')
  assert.strictEqual(loaded.advancedFilters.rapid, false)
  assert.strictEqual(loaded.advancedFilters.rated, 'rated')
  assert.deepStrictEqual(loaded.advancedFilters.eloRange, [1045, 3000])
  assert(loaded.advancedFilters.fromDate instanceof Date)
  assert.strictEqual(loaded.advancedFilters.fromDate.toISOString(), '2024-03-01T00:00:00.000Z')
  assert.strictEqual(loaded.advancedFilters.toDate, undefined)
})

test('does not save incomplete or unsupported setups', () => {
  const setup = sampleSetup()
  assert.strictEqual(S.saveSetup({ ...setup, playerColor: '' }, null), null)
  assert.strictEqual(S.saveSetup({ ...setup, site: 'pgnfile' }, null), null)
})

test('ignores corrupt data and repairs bad fields', () => {
  store['openingtree.savedSetup.v1'] = '{bad json'
  assert.strictEqual(S.loadSavedSetup(), null)
  store['openingtree.savedSetup.v1'] = JSON.stringify({ version: 1, site: 'lichess', playerName: 'x', playerColor: 'black', variant: 'evil', advancedFilters: { eloRange: 'oops', blitz: false } })
  const loaded = S.loadSavedSetup()
  assert.strictEqual(loaded.variant, 'standard')
  assert.deepStrictEqual(loaded.advancedFilters.eloRange, [0, 3000])
  assert.strictEqual(loaded.advancedFilters.blitz, false)
})

test('turning remembering off clears the setup and stops saving', () => {
  const setup = sampleSetup()
  S.saveSetup(setup, null)
  S.setRememberSetupEnabled(false)
  assert.strictEqual(store['openingtree.savedSetup.v1'], undefined)
  assert.strictEqual(S.saveSetup(setup, null), null)
  assert.strictEqual(S.loadSavedSetup(), null)
  S.setRememberSetupEnabled(true)
})

test('blocked storage never throws', () => {
  const saved = global.window
  global.window = {}
  Object.defineProperty(global.window, 'localStorage', { get() { throw new Error('blocked') } })
  try {
    assert.strictEqual(S.loadSavedSetup(), null)
    assert.strictEqual(S.saveSetup(sampleSetup(), null), null)
  } finally {
    global.window = saved
  }
})

test('a rolling date preset is worked out again from today on load', () => {
  const setup = sampleSetup()
  setup.advancedFilters.datePreset = '7d'
  setup.advancedFilters.fromDate = new Date('2020-01-01T00:00:00Z')
  const loaded = S.deserializeSetup(S.serializeSetup(setup))
  assert.strictEqual(loaded.advancedFilters.datePreset, '7d')
  const now = new Date()
  const expected = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7)
  assert.strictEqual(loaded.advancedFilters.fromDate.getTime(), expected.getTime())
  assert.strictEqual(loaded.advancedFilters.toDate, undefined)
})

test('custom dates are kept and unknown presets are dropped', () => {
  const setup = sampleSetup()
  setup.advancedFilters.datePreset = 'custom'
  let loaded = S.deserializeSetup(S.serializeSetup(setup))
  assert.strictEqual(loaded.advancedFilters.datePreset, 'custom')
  assert.strictEqual(loaded.advancedFilters.fromDate.toISOString(), '2024-03-01T00:00:00.000Z')
  setup.advancedFilters.datePreset = 'bogus'
  loaded = S.deserializeSetup(S.serializeSetup(setup))
  assert.strictEqual(loaded.advancedFilters.datePreset, '')
})
