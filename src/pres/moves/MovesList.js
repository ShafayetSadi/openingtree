import React from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faUser } from '@fortawesome/free-solid-svg-icons'
import MovesTable from './MovesTable'
import ResultsTable from './ResultsTable';
import * as Constants from '../../app/Constants'
import { trackEvent } from '../../app/Analytics'

export default class MovesList extends React.Component {

    render(){
        if(!this.props.playerMoves) {
            if(this.props.isDownloading) {
                return <div>{this.statusBar()}
                    <div className="infoMessage">Waiting for the first games…</div></div>
            }
            return <div className = "infoMessage" >No games loaded yet. Choose a player in the
                <span className = "navLinkButton" onClick={()=>this.props.switchToUserTab()}> <FontAwesomeIcon icon={faUser} /> Setup</span> tab, then click Analyze games.</div>
        }
        return <div>{this.statusBar()}
                {(this.props.gameResults && this.props.gameResults.length>0)?this.resultsTable():null}
                {this.movesTable()}</div>
    }

    // One line saying what the table is built from, so the context is not
    // hidden away in the Setup tab.
    statusBar() {
        let { gamesProcessed, isDownloading, settings, cacheInfo } = this.props
        let count = `${gamesProcessed} ${gamesProcessed === 1 ? 'game' : 'games'}`
        let color = settings.playerColor === Constants.PLAYER_COLOR_WHITE ? 'White'
            : settings.playerColor === Constants.PLAYER_COLOR_BLACK ? 'Black' : null
        let source = settings.playerName
            ? <span> by <b>{settings.playerName}</b>{color ? <span> as {color}</span> : null}</span>
            : null
        let cacheNote = null
        if(!isDownloading && cacheInfo && cacheInfo.fromCache) {
            cacheNote = <span className="movesStatusNote">Saved {savedWhen(cacheInfo.savedAt)}</span>
        }
        if(!isDownloading && cacheInfo && !cacheInfo.complete) {
            cacheNote = <span className="movesStatusNote">Loading was stopped early</span>
        }
        let checkingForNew = isDownloading && cacheInfo && cacheInfo.updating
        if(checkingForNew) {
            cacheNote = <span className="movesStatusNote">Checking for new games…</span>
        }
        return <div className="movesStatus" role="status">
            <span className="movesStatusText">
                <span>
                    {isDownloading ? <span className="loadingDot" aria-hidden="true" /> : null}
                    {isDownloading && !checkingForNew ? 'Loading ' : ''}{count}{source}
                </span>
                {cacheNote}
            </span>
            <span className="movesStatusActions">
                {isDownloading
                    ? <button type="button" className="textButton" onClick={this.stopLoading.bind(this)}>Stop</button>
                    : null}
                {!isDownloading && cacheInfo
                    ? <button type="button" className="textButton" onClick={this.checkForNewGames.bind(this)}>
                        {cacheInfo.complete ? 'Check for new games' : 'Load all games'}</button>
                    : null}
                <button type="button" className="textButton" onClick={() => this.props.switchToUserTab()}>Change setup</button>
            </span>
        </div>
    }

    stopLoading() {
        this.props.setDownloading(false, true)
        trackEvent(Constants.EVENT_CATEGORY_MAIN_ACTION, "StopDownloading", "movesTab")
    }

    checkForNewGames() {
        this.props.checkForNewGames()
    }

    movesTable() {
        return <MovesTable movesToShow={this.props.playerMoves} namespace='moves'
                launchGame={this.props.launchGame} settings={this.props.settings}
                turnColor={this.props.turnColor} onMove={this.props.onMove}
                clickedEventName="MoveClicked" tableFooter={this.tableFooter()}
                highlightMove={this.props.highlightMove} 
                compareToClicked={this.props.switchToBookTab}
                compareToAlt="Indicator for book moves - Click me"
                settingsChange={this.props.settingsChange}
                variant={this.props.variant}
                highlightArrow={this.props.highlightArrow}
                />
    }
    resultsTable() {
        return <ResultsTable gameResults={this.props.gameResults}
                launchGame={this.props.launchGame}/>
    }

    tableFooter() {
        let hasMoves = (this.props.playerMoves && this.props.playerMoves.length>0)
        if(this.props.settings.playerName) {
            if(hasMoves) {
                return <span>
                    Showing moves that have been  played {this.props.turnColor === this.props.settings.playerColor? "by" : "by others against"} <b>{this.props.settings.playerName}</b> in 
                    this position. <b>{this.props.settings.playerName}</b> is playing as <b>{this.props.settings.playerColor}</b>.
                    </span>
            } else {
                return <span>No moves found played by {this.props.turnColor === this.props.settings.playerColor? "by" : "by others against"} <b>{this.props.settings.playerName}</b> in 
                    this position. <b>{this.props.settings.playerName}</b> is playing as <b>{this.props.settings.playerColor}</b>.</span>
            }
        } else {
            if(hasMoves) {
                return <span>
                    Showing all moves that have been played by <b>{this.props.turnColor}</b> in this position.
                    </span>
            } else {
                return <span>
                    No moves found played by <b>{this.props.turnColor}</b> in this position.
                    </span>
            }
        }
    }

}

function savedWhen(timestamp) {
    let saved = new Date(timestamp)
    let now = new Date()
    if(saved.toDateString() === now.toDateString()) {
        return `today at ${saved.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}`
    }
    let options = {day: 'numeric', month: 'short'}
    if(saved.getFullYear() !== now.getFullYear()) {
        options.year = 'numeric'
    }
    return `on ${saved.toLocaleDateString(undefined, options)}`
}
