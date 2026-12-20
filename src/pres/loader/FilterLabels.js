import {timeControlLabel} from './TimeControlLabels'
import * as Constants from '../../app/Constants'
import { datePresetLabel } from '../../app/DatePresets'

export const getTimeControlLabel = timeControlLabel

export function getRatedLabel(rated) {
    if(rated === 'all') {
        return "Rated and casual"
    } else if (rated === 'rated') {
        return "Rated only"
    } else if (rated === 'casual') {
        return "Casual only"
    }
}

export function getELORangeLabel(selectedEloRange) {
    if(selectedEloRange[0] === 0 && selectedEloRange[1]===Constants.MAX_ELO_RATING) {
        return "Any rating"
    } else if (selectedEloRange[0] === 0) {
        return `Below ${selectedEloRange[1]}`
    } else if (selectedEloRange[1] === Constants.MAX_ELO_RATING) {
        return `Above ${selectedEloRange[0]}`
    } else {
        return `Between ${selectedEloRange[0]} and ${selectedEloRange[1]}`
    }
}

export function opponentNameLabel(value) {
    return value?value:"All opponents"
}
export function getDownloadLimitLabel(downloadLimit) {
    return downloadLimit>= Constants.MAX_DOWNLOAD_LIMIT?"No limit":`${downloadLimit} games`
}

function shortDate(date) {
    return date.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})
}

export function getDateRangeLabel(preset, fromDate, toDate) {
    let presetLabel = datePresetLabel(preset)
    if (preset && presetLabel) {
        return presetLabel
    }
    if (fromDate && toDate) {
        return `${shortDate(fromDate)} – ${shortDate(toDate)}`
    } else if (fromDate) {
        return `Since ${shortDate(fromDate)}`
    } else if (toDate) {
        return `Until ${shortDate(toDate)}`
    }
    return 'All time'
}
