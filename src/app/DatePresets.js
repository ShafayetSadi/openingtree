// Quick choices for the date range filter. A rolling preset is stored by its
// key, and its start date is worked out from today whenever it is applied.

export const DATE_PRESET_CUSTOM = 'custom'

export const DATE_PRESETS = [
    { key: '', label: 'All time' },
    { key: '7d', label: 'Last 7 days', days: 7 },
    { key: '30d', label: 'Last 30 days', days: 30 },
    { key: '3m', label: 'Last 3 months', months: 3 },
    { key: '6m', label: 'Last 6 months', months: 6 },
    { key: '1y', label: 'Last 12 months', months: 12 },
    { key: 'ytd', label: 'This year' },
]

function findPreset(key) {
    return DATE_PRESETS.find((preset) => preset.key === key)
}

export function isRollingDatePreset(key) {
    return !!key && !!findPreset(key)
}

export function datePresetLabel(key) {
    let preset = findPreset(key)
    return preset ? preset.label : null
}

// Start of the range, at local midnight so it stays the same all day (the
// cached tree is keyed by the filters, so it is reused within the day).
export function presetFromDate(key, now = new Date()) {
    let preset = findPreset(key)
    if (!preset || !preset.key) {
        return undefined
    }
    let date = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    if (preset.days) {
        date.setDate(date.getDate() - preset.days)
    } else if (preset.months) {
        date.setMonth(date.getMonth() - preset.months)
    } else if (preset.key === 'ytd') {
        date.setMonth(0, 1)
    }
    return date
}
