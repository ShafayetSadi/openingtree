import React from 'react'
import ChessEcoCodes from 'chess-eco-codes'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faUser } from '@fortawesome/free-solid-svg-icons'
import * as Constants from '../../app/Constants'
import { findWeakSpots, suggestedMinGames } from '../../app/WeakSpots'

const MIN_GAMES_CHOICES = [3, 5, 10, 20, 50]

// Lists positions from the loaded games where the player scores clearly below
// their own average; clicking one plays the line on the board.
export default class WeakSpots extends React.Component {
    constructor(props) {
        super(props)
        this.state = {
            minGames: null, // null: pick one from the number of games loaded
        }
        this.cache = null
    }

    minGames() {
        return this.state.minGames || suggestedMinGames(this.props.gamesProcessed)
    }

    // The search only reruns when its inputs change.
    weakSpots() {
        let { openingGraph, settings, variant, gamesProcessed } = this.props
        let inputs = [openingGraph, openingGraph.graph, settings.playerColor, variant, gamesProcessed, this.minGames()]
        if (!this.cache || inputs.some((value, i) => value !== this.cache.inputs[i])) {
            this.cache = {
                inputs: inputs,
                result: findWeakSpots(openingGraph, settings.playerColor, variant, { minGames: this.minGames() })
            }
        }
        return this.cache.result
    }

    render() {
        let { settings, gamesProcessed, isDownloading, isOpen } = this.props
        if (!gamesProcessed) {
            return <div className="infoMessage">No games loaded yet. Choose a player in the
                <span className="navLinkButton" onClick={() => this.props.switchToUserTab()}> <FontAwesomeIcon icon={faUser} /> Setup</span> tab,
                then click Analyze games.</div>
        }
        if (settings.playerColor !== Constants.PLAYER_COLOR_WHITE &&
            settings.playerColor !== Constants.PLAYER_COLOR_BLACK) {
            return <div className="infoMessage">Weak spots need a player and a color.
                Pick White or Black in the Setup tab.</div>
        }
        if (isDownloading) {
            // searching on every new game would slow loading down
            return <div className="infoMessage">Weak spots appear when the games finish loading.</div>
        }
        if (!isOpen) {
            return null
        }
        let { overall, spots } = this.weakSpots()
        if (!overall) {
            return null
        }
        let average = percent(overall.score)
        return <div className="weakSpots">
            <div className="weakSpotsHeader">
                <p className="weakSpotsIntro">
                    Positions where you score below your average of <b>{average}</b>.
                    Pick one to see it on the board.
                </p>
                <label className="weakSpotsMin">
                    At least{' '}
                    <select value={this.minGames()}
                        onChange={(e) => this.setState({ minGames: parseInt(e.target.value) })}>
                        {MIN_GAMES_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    {' '}games
                </label>
            </div>
            {spots.length === 0
                ? <div className="infoMessage">No weak spots with at least {this.minGames()} games: you
                    score close to your average ({average}) everywhere. Try a lower minimum.</div>
                : <ol className="weakSpotList">
                    {spots.map((spot) => this.spotRow(spot))}
                </ol>}
        </div>
    }

    spotRow(spot) {
        let opening = openingName(spot.fens)
        return <li key={spot.sans.join(' ')}>
            <button type="button" className="weakSpot" onClick={() => this.props.onSelect(spot.sans)}>
                <span className="weakSpotMain">
                    <span className="weakSpotLine">{formatLine(spot.sans)}</span>
                    <span className="weakSpotMeta">
                        {opening ? `${opening}, ` : ''}{spot.playerToMove ? 'your move' : 'their move'}
                    </span>
                </span>
                <span className="weakSpotStats">
                    <span className="weakSpotScore"><b>{percent(spot.score)}</b> in {spot.count} games</span>
                    <span className="wdlBar" role="img"
                        aria-label={`${spot.wins} won, ${spot.draws} drawn, ${spot.losses} lost`}
                        title={`${spot.wins} won, ${spot.draws} drawn, ${spot.losses} lost`}>
                        <span className="wdlWin" style={{ flexGrow: spot.wins }} />
                        <span className="wdlDraw" style={{ flexGrow: spot.draws }} />
                        <span className="wdlLoss" style={{ flexGrow: spot.losses }} />
                    </span>
                </span>
            </button>
        </li>
    }
}

function percent(score) {
    return `${Math.round(score * 100)}%`
}

// "1. e4 c5 2. Nf3 d6 3. d4"
function formatLine(sans) {
    return sans.map((san, i) => i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san).join(' ')
}

// The most specific named opening along the line.
function openingName(fens) {
    for (let i = fens.length - 1; i > 0; i--) {
        let opening = ChessEcoCodes(fens[i])
        if (opening) {
            return opening.name
        }
    }
    return null
}
