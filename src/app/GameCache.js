import * as Constants from './Constants'
import { serializeSetup } from './SavedSetup'

// Keeps the built opening tree for recent setups in IndexedDB, so a returning
// visitor sees their games instantly and only has to fetch games played since.

const DB_NAME = 'openingtree'
// 3: a build that was briefly deployed opened the database at version 2 and
// added a 'reviews' store; the version can never go back down, so upgrade
// past it and drop that store
const DB_VERSION = 3
const OLD_STORES = ['reviews']
const STORE = 'trees'
const RECORD_VERSION = 1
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
            OLD_STORES.forEach((name) => {
                if (db.objectStoreNames.contains(name)) {
                    db.deleteObjectStore(name)
                }
            })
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

function run(mode, action) {
    return openDb().then((db) => {
        if (!db) {
            return null
        }
        return new Promise((resolve) => {
            let result = null
            try {
                let tx = db.transaction(STORE, mode)
                let store = tx.objectStore(STORE)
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
