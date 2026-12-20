import * as Constants from './Constants'
import { isRollingDatePreset, presetFromDate } from './DatePresets'

// Persists the loader setup (source, username, color, advanced filters, variant)
// in localStorage so a returning visitor does not have to fill the form again.

const SETUP_KEY = 'openingtree.savedSetup.v1'
const REMEMBER_KEY = 'openingtree.rememberSetup'
const SETUP_VERSION = 1

// Only online sources can be restored: files cannot be re-read after a reload,
// and the notable player/event lists are fetched on demand.
const PERSISTABLE_SITES = [Constants.SITE_LICHESS, Constants.SITE_CHESS_DOT_COM]
const DATE_FILTERS = [Constants.FILTER_NAME_FROM_DATE, Constants.FILTER_NAME_TO_DATE]
const KNOWN_VARIANTS = [Constants.VARIANT_STANDARD, Constants.VARIANT_RACING_KINGS,
    Constants.VARIANT_THREE_CHECK, Constants.VARIANT_KING_OF_THE_HILL, Constants.VARIANT_CRAZYHOUSE]

export function defaultAdvancedFilters() {
    return {
        [Constants.TIME_CONTROL_ULTRA_BULLET]: true,
        [Constants.TIME_CONTROL_BULLET]: true,
        [Constants.TIME_CONTROL_BLITZ]: true,
        [Constants.TIME_CONTROL_RAPID]: true,
        [Constants.TIME_CONTROL_CLASSICAL]: true,
        [Constants.TIME_CONTROL_CORRESPONDENCE]: true,
        [Constants.TIME_CONTROL_DAILY]: true,
        [Constants.FILTER_NAME_RATED]: 'all',
        [Constants.FILTER_NAME_DOWNLOAD_LIMIT]: Constants.MAX_DOWNLOAD_LIMIT,
        [Constants.FILTER_NAME_ELO_RANGE]: [0, Constants.MAX_ELO_RATING],
        [Constants.FILTER_NAME_OPPONENT]: '',
        [Constants.FILTER_NAME_FROM_DATE]: undefined,
        [Constants.FILTER_NAME_TO_DATE]: undefined,
        // '' (no preset), 'custom' (dates picked by hand) or a rolling preset
        // such as '7d', which is turned into a fromDate again on every load
        [Constants.FILTER_NAME_DATE_PRESET]: '',
    }
}

export function isPersistableSetup(setup) {
    return !!setup && PERSISTABLE_SITES.includes(setup.site) &&
        !!setup.playerName && !!setup.playerColor
}

function storage() {
    try {
        return window.localStorage
    } catch (e) {
        // access can throw when site data is blocked
        return null
    }
}

export function isRememberSetupEnabled() {
    let store = storage()
    try {
        return !store || store.getItem(REMEMBER_KEY) !== 'false'
    } catch (e) {
        return true
    }
}

export function setRememberSetupEnabled(enabled) {
    let store = storage()
    if (!store) {
        return
    }
    try {
        store.setItem(REMEMBER_KEY, enabled ? 'true' : 'false')
        if (!enabled) {
            store.removeItem(SETUP_KEY)
        }
    } catch (e) {
        console.log(e)
    }
}

export function serializeSetup(setup) {
    let advancedFilters = {}
    Object.keys(defaultAdvancedFilters()).forEach((key) => {
        let value = setup.advancedFilters ? setup.advancedFilters[key] : undefined
        if (DATE_FILTERS.includes(key)) {
            value = value instanceof Date && !isNaN(value) ? value.toISOString() : null
        }
        advancedFilters[key] = value === undefined ? null : value
    })
    return JSON.stringify({
        version: SETUP_VERSION,
        site: setup.site,
        playerName: setup.playerName,
        playerColor: setup.playerColor,
        variant: setup.variant || Constants.VARIANT_STANDARD,
        advancedFilters: advancedFilters,
    })
}

export function deserializeSetup(json) {
    let raw
    try {
        raw = JSON.parse(json)
    } catch (e) {
        return null
    }
    if (!raw || raw.version !== SETUP_VERSION || !isPersistableSetup(raw)) {
        return null
    }
    if (raw.playerColor !== Constants.PLAYER_COLOR_WHITE &&
        raw.playerColor !== Constants.PLAYER_COLOR_BLACK) {
        return null
    }
    let defaults = defaultAdvancedFilters()
    let advancedFilters = {}
    let savedFilters = raw.advancedFilters || {}
    Object.keys(defaults).forEach((key) => {
        let value = savedFilters[key]
        if (DATE_FILTERS.includes(key)) {
            let date = value ? new Date(value) : null
            advancedFilters[key] = date && !isNaN(date) ? date : undefined
        } else if (value === null || value === undefined ||
            typeof value !== typeof defaults[key] ||
            Array.isArray(value) !== Array.isArray(defaults[key])) {
            advancedFilters[key] = defaults[key]
        } else {
            advancedFilters[key] = value
        }
    })
    // a rolling range like "last 7 days" means last 7 days from today, not from
    // the day it was saved
    let preset = advancedFilters[Constants.FILTER_NAME_DATE_PRESET]
    if (isRollingDatePreset(preset)) {
        advancedFilters[Constants.FILTER_NAME_FROM_DATE] = presetFromDate(preset)
        advancedFilters[Constants.FILTER_NAME_TO_DATE] = undefined
    } else if (preset !== 'custom') {
        advancedFilters[Constants.FILTER_NAME_DATE_PRESET] = ''
    }
    return {
        site: raw.site,
        playerName: String(raw.playerName),
        playerColor: raw.playerColor,
        variant: KNOWN_VARIANTS.includes(raw.variant) ? raw.variant : Constants.VARIANT_STANDARD,
        advancedFilters: advancedFilters,
    }
}

export function loadSavedSetup() {
    if (!isRememberSetupEnabled()) {
        return null
    }
    let store = storage()
    if (!store) {
        return null
    }
    try {
        let json = store.getItem(SETUP_KEY)
        return json ? deserializeSetup(json) : null
    } catch (e) {
        return null
    }
}

// Returns the serialized value that was written, or null if nothing was saved.
// Callers can compare it with the last value to avoid redundant writes.
export function saveSetup(setup, lastSerialized) {
    if (!isRememberSetupEnabled() || !isPersistableSetup(setup)) {
        return null
    }
    let serialized = serializeSetup(setup)
    if (serialized === lastSerialized) {
        return serialized
    }
    let store = storage()
    if (!store) {
        return null
    }
    try {
        store.setItem(SETUP_KEY, serialized)
        return serialized
    } catch (e) {
        console.log(e)
        return null
    }
}
