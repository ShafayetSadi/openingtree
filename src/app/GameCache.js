import * as Constants from './Constants'
import { serializeSetup } from './SavedSetup'

// Keeps the built opening tree for recent setups in IndexedDB, so a returning
// visitor sees their games instantly and only has to fetch games played since.

const DB_NAME = 'openingtree'
const DB_VERSION = 2
const STORE = 'trees'
// engine analysis of single games, see GameReview.js
const REVIEW_STORE = 'reviews'
// 2: games keep their moves, which the Mistakes tab needs
const RECORD_VERSION = 2
// each tree can be a few MB; keep only the most recently used ones
const MAX_TREES = 5

let dbPromise = null

function openDb() {
    if (dbPromise) {
        return dbPromise
    }
    dbPromise = new Promise((resolve) => {
        let request
        try {
            if (!window.indexedDB) {
                resolve(null)
                return
            }
            request = window.indexedDB.open(DB_NAME, DB_VERSION)
        } catch (e) {
            // indexedDB can throw when site data is blocked
            resolve(null)
            return
        }
        request.onupgradeneeded = () => {
            let db = request.result
            if (!db.objectStoreNames.contains(STORE)) {
                let store = db.createObjectStore(STORE, { keyPath: 'key' })
                store.createIndex('savedAt', 'savedAt')
            }
            if (!db.objectStoreNames.contains(REVIEW_STORE)) {
                db.createObjectStore(REVIEW_STORE, { keyPath: 'key' })
            }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        request.onblocked = () => resolve(null)
    }).then((db) => {
        if (!db) {
            // allow a retry on the next call
            dbPromise = null
        }
        return db
    })
    return dbPromise
}

function run(mode, action, storeName = STORE) {
    return openDb().then((db) => {
        if (!db) {
            return null
        }
        return new Promise((resolve) => {
            let result = null
            try {
                let tx = db.transaction(storeName, mode)
                let store = tx.objectStore(storeName)
                let request = action(store)
                if (request) {
                    request.onsuccess = () => { result = request.result }
                }
                tx.oncomplete = () => resolve(result === undefined ? null : result)
                tx.onerror = () => resolve(null)
                tx.onabort = () => resolve(null)
            } catch (e) {
                console.log(e)
                resolve(null)
            }
        })
    })
}

// The cache key is the whole setup: a tree built with different filters is a
// different tree. Usernames are case-insensitive on both sites.
export function treeCacheKey(setup) {
    return serializeSetup({ ...setup, playerName: (setup.playerName || '').trim().toLowerCase() })
}

// Identifies a game so the same game is not counted twice when fetching only
// newer games. Games without a url cannot be told apart safely, so they are
// never treated as duplicates.
export function gameKey(pgnStats) {
    return pgnStats && pgnStats.url ? pgnStats.url : null
}

// PGN dates look like "2024.03.01"; unknown parts are "??".
export function parsePgnDate(pgnDate) {
    let match = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(pgnDate || '')
    if (!match) {
        return null
    }
    let date = new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]))
    return isNaN(date) ? null : date
}

export function latestGameDate(pgnStats) {
    let latest = null
    ;(pgnStats || []).forEach((stats) => {
        let date = parsePgnDate(stats && stats.date)
        if (date && (!latest || date > latest)) {
            latest = date
        }
    })
    return latest
}

// Start date for fetching only newer games: the day before the newest cached
// game, so games from that day are fetched again and skipped as duplicates.
// Returns null when an update has to fetch everything again instead.
export function incrementalFromDate(record, advancedFilters) {
    if (!record || !record.complete) {
        return null
    }
    // with a download limit the tree holds the N most recent games, so new
    // games would push old ones out: that needs a full reload
    if (advancedFilters[Constants.FILTER_NAME_DOWNLOAD_LIMIT] < Constants.MAX_DOWNLOAD_LIMIT) {
        return null
    }
    let latest = latestGameDate(record.pgnStats)
    if (!latest) {
        return null
    }
    let fromDate = new Date(latest.getTime() - Constants.MILLISECS_IN_DAY)
    let userFromDate = advancedFilters[Constants.FILTER_NAME_FROM_DATE]
    if (userFromDate instanceof Date && userFromDate > fromDate) {
        fromDate = userFromDate
    }
    return fromDate
}

export function buildTreeRecord(key, setup, openingGraph, gamesProcessed, complete) {
    return {
        key: key,
        version: RECORD_VERSION,
        savedAt: Date.now(),
        site: setup.site,
        playerName: setup.playerName,
        playerColor: setup.playerColor,
        variant: setup.variant,
        gamesProcessed: gamesProcessed,
        complete: complete,
        nodes: [...openingGraph.graph.nodes.entries()],
        pgnStats: openingGraph.graph.pgnStats,
    }
}

export function saveTree(record) {
    return run('readwrite', (store) => store.put(record))
        .then(() => pruneTrees())
}

export function loadTree(key) {
    return run('readonly', (store) => store.get(key)).then((record) => {
        if (!record || record.version !== RECORD_VERSION ||
            !Array.isArray(record.nodes) || !Array.isArray(record.pgnStats)) {
            return null
        }
        return record
    })
}

export function clearTrees() {
    return run('readwrite', (store) => store.clear())
}

function pruneTrees() {
    // the savedAt index lists keys oldest first without loading the trees
    return run('readonly', (store) => store.index('savedAt').getAllKeys()).then((keys) => {
        if (!keys || keys.length <= MAX_TREES) {
            return null
        }
        let stale = keys.slice(0, keys.length - MAX_TREES)
        return run('readwrite', (store) => {
            stale.forEach((key) => store.delete(key))
            return null
        })
    })
}

// Engine analysis is kept per game, whatever setup loaded it. Reviews are
// small (a few KB a game), so they are not pruned.
export function loadReview(key) {
    return run('readonly', (store) => store.get(key), REVIEW_STORE)
}

export function saveReview(record) {
    return run('readwrite', (store) => store.put(record), REVIEW_STORE)
}

export function clearReviews() {
    return run('readwrite', (store) => store.clear(), REVIEW_STORE)
}
