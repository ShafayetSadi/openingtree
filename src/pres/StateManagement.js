import * as Constants from '../app/Constants'
import {trackEvent} from '../app/Analytics'
import {copyText} from './loader/Common'
import {chessLogic} from '../app/chess/ChessLogic'
import OpeningGraph from '../app/OpeningGraph'
import {fetchBookMoves} from '../app/OpeningBook'
import CookieManager from '../app/CookieManager'
import { handleDarkMode } from './DarkMode';
import { gameKey } from '../app/GameCache'
import { simplifiedFen } from '../app/util'

var maxArrowsDrawn = 0

function turnColor() {
    return fullTurnName(this.chess.turn())
}

function fullTurnName(shortName) {
    return shortName === 'w' ? Constants.PLAYER_COLOR_WHITE : Constants.PLAYER_COLOR_BLACK
}

function playerColor() {
    return this.state.settings.playerColor
}

function brushes() {
    if(!this.playerColor() || this.playerColor() === this.turnColor()) {
        return this.forBrushes
    }
    return this.againstBrushes
}
function highlightArrow(move) {
    this.setState({highlightedMove:move})
}

function calcMovable() {
const dests = {}
    this.chess.SQUARES.forEach(s => {
        const ms = this.chess.moves({square: s, verbose: true})
        if (ms.length) dests[s] = ms.map(m => m.to)
    })
    return {
        free: false,
        dests,
        color: this.turnColor()
    }
}

function orientation() {
    return this.state.settings.orientation
}

function onMove(sanOrOrig, dest) {
    let moveObj = null
    if(dest) {
        moveObj = { from:sanOrOrig, to:dest, promotion: 'q'}
    } else {
        moveObj = sanOrOrig
    }
    const chess = this.chess
    let move = chess.move(moveObj)
    this.setState({ fen: chess.fen(), lastMove: move})
    return move
}


function onMoveAction(sanOrOrig, dest) {
    let fenBefore = this.chess.fen()
    let move = this.onMove(sanOrOrig, dest)
    trackEvent(Constants.EVENT_CATEGORY_CHESSBOARD, "Move")
    if (move && this.boardMoveListener) {
        this.boardMoveListener({ fenBefore, fenAfter: this.chess.fen(), move })
    }
}

// Called with every move made by hand on the board (not by playLine), or
// null to stop. Used when practising a position.
function setBoardMoveListener(listener) {
    this.boardMoveListener = listener
}

// Arrows to draw instead of the usual ones while the board shows this
// position: annotation is { fen, shapes: [{ orig, dest, brush }] } or null.
function setBoardAnnotation(annotation) {
    this.setState({ boardAnnotation: annotation })
}

function boardShapes(moves, highlightedMove) {
    let annotation = this.state.boardAnnotation
    if (annotation && simplifiedFen(annotation.fen) === simplifiedFen(this.state.fen)) {
        let shapes = annotation.shapes.map((shape) => ({ ...shape }))
        maxArrowsDrawn = Math.max(maxArrowsDrawn, shapes.length)
        return this.fillArray(shapes, maxArrowsDrawn)
    }
    return this.autoShapes(moves, highlightedMove)
}

// Plays a line from the starting position one move at a time, so the move
// history above the board records every move.
function playLine(sans) {
    this.reset()
    sans.forEach((san) => setTimeout(() => this.onMove(san), 0))
}

function navigateTo(fen, previousMove){
    this.chess = chessLogic(this.state.variant, fen)
    this.setState({fen:fen, lastMove:previousMove})
}
function updateProcessedGames(downloadLimit, n, parsedGame) {
    let key = gameKey(parsedGame.pgnStats)
    if(key && this.loadedGameKeys.has(key)) {
        // already in the tree: happens when fetching only games newer than
        // the cached ones, since the newest cached day is fetched again
        return (this.state.gamesProcessed < downloadLimit || downloadLimit>=Constants.MAX_DOWNLOAD_LIMIT) && this.state.downloadingGames
    }
    if(key) {
        this.loadedGameKeys.add(key)
    }
    let totalGamesProcessed = this.state.gamesProcessed+n
    this.state.openingGraph.addPGN(parsedGame.pgnStats, parsedGame.parsedMoves,
            parsedGame.latestFen,parsedGame.playerColor, this.state.variant)
    this.setState({
        gamesProcessed: totalGamesProcessed,
        downloadingGames: (totalGamesProcessed<downloadLimit || downloadLimit>=Constants.MAX_DOWNLOAD_LIMIT)?this.state.downloadingGames:false
    })
    // continue to download games if
    // 1. we have not reached download limit OR
    //    there is no download limit set (downloadLimit>MAX condition)
    // 2. user did not hit stop button
    return (totalGamesProcessed < downloadLimit || downloadLimit>=Constants.MAX_DOWNLOAD_LIMIT)&& this.state.downloadingGames
}
function moveToShape(move) {
    return {
        orig:move.orig,
                    dest: move.dest !== move.orig? move.dest:null,
                    brush: this.brushes()[move.level]
    }
}

function autoShapes(moves, highlightedMove) {
    var shapes = []
    if(highlightedMove) {
        if(!highlightedMove.orig || !highlightedMove.dest) {
            let chess = chessLogic(this.state.variant, this.state.fen)
            let move = chess.move(highlightedMove.san)
            highlightedMove.orig=move.from
            highlightedMove.dest=move.to
        }
        highlightedMove.level = 0
        shapes.push(this.moveToShape(highlightedMove))
    }
    if(moves) {
        shapes = shapes.concat(moves.filter((m)=>{
            if(!highlightedMove) {
                return true
            }
            if (highlightedMove.orig === m.orig && highlightedMove.dest === m.dest) {
                return false
            }
            return true
        }).map(this.moveToShape.bind(this)))
    }
    maxArrowsDrawn = Math.max(maxArrowsDrawn, shapes.length)
    return this.fillArray(shapes,  maxArrowsDrawn)
}

function getPlayerMoves() {
    if(!this.state.openingGraph.hasMoves) {
        return null;
    }
    var moves = this.state.openingGraph.movesForFen(this.chess.fen())
    return moves?moves.sort((a,b)=>{
        if(a.moveCount === b.moveCount) {
            return b.details.count - a.details.count
        }
        return b.moveCount-a.moveCount
    }):[]
}

function gameResults() {
    return this.state.openingGraph.gameResultsForFen(this.chess.fen())
}

function fillArray(arr, len) {
    for (var i = arr.length; i < len; i++) {
        arr.push({'orig':'i'+i, 'dest':'i'+(i+1), brush:this.brushes()[0]});
    }
    return arr;
}

function reset() {
    this.chess = chessLogic(this.state.variant)
    this.setState({fen: this.chess.fen(), lastMove:null})
}

function clear() {
    this.loadedGameKeys = new Set()
    this.state.openingGraph.clear()
    this.state.gamesProcessed = 0
    this.reset()
}

function settingsChange(name, value) {
    if(name === Constants.SETTING_NAME_MOVES_SETTINGS ) {
        let settingsToPersist = {}
        settingsToPersist[name] = value
        CookieManager.setSettingsCookie(settingsToPersist)
        this.state.openingGraph.clearBookNodes()
    } else if (name === Constants.SETTING_NAME_DARK_MODE) {
        CookieManager.setDarkModeCookie(value)
    }

    let settings = this.state.settings
    settings[name] = value;
    this.setState({ settings });

    if (name === Constants.SETTING_NAME_DARK_MODE) {
        setImmediate(()=>handleDarkMode(value));
    }
}

function launch(url) {
    return () => {
        window.open(url, "_blank")
    }
}


function showError(message, trackingEvent, subMessage, action, severity) {
    let errorActionText, errorAction
    let messageSeverity = severity || Constants.ERROR_SEVERITY_ERROR
    if(action === Constants.ERROR_ACTION_VISIT_OLD_SITE) {
        errorActionText="Visit old site"
        errorAction = launch("https://www.openingtree.com/old")
    } else if(action !== Constants.ERROR_ACTION_NONE){
        errorActionText="Report this"
        errorAction = this.toggleFeedback(true)
    }
    this.setState({message:message, subMessage:subMessage,
        errorAction:errorAction, errorActionText:errorActionText,
        messageSeverity:messageSeverity})
    let eventName = messageSeverity+"Shown"
    if(trackingEvent) {
        eventName = eventName+":"+trackingEvent
    }
    trackEvent(Constants.EVENT_CATEGORY_MESSAGE_SHOWN,eventName, message)
}

function showInfo(message, trackingLabel) {
    this.setState({message:message, messageSeverity:Constants.ERROR_SEVERITY_SUCCESS})
    trackEvent(Constants.EVENT_CATEGORY_MESSAGE_SHOWN,"infoShown",
        trackingLabel?trackingLabel:message)
}

function closeError() {
    this.setState({message:'', subMessage:''})
}

function toggleFeedback(diagnosticsOpen) {
    return () => {
        let feedbackOpen = this.state.feedbackOpen
        if(!feedbackOpen) {
            trackEvent(Constants.EVENT_CATEGORY_GLOBAL_HEADER, "feedbackOpen")
        }
        this.closeError()
        this.setState({feedbackOpen:!feedbackOpen,
                diagnosticsDataOpen:diagnosticsOpen})
    }
}

// stoppedByUser marks a load as incomplete, so it is not treated as the
// full set of games when fetching only newer games later
function setDownloading(val, stoppedByUser) {
    this.setState({downloadingGames:val, downloadStoppedByUser: !val && !!stoppedByUser})
}

function toggleDiagnosticsData() {
    this.setState({diagnosticsDataOpen:!this.state.diagnosticsDataOpen})
}

function copyDiagnostics() {
    copyText("diagnosticsText")
    this.showInfo("Copied Diagnostics data")
}


function importGameState(importState) {
    this.loadedGameKeys = new Set(importState.openingGraph.graph.pgnStats.map(gameKey).filter(Boolean))
    let newSettings=importState.settings
    //transfer objects from current settings that do not need serialization
    newSettings.movesSettings=this.state.settings.movesSettings
    this.setState({
      settings:importState.settings,
      openingGraph:importState.openingGraph,
      gamesProcessed:importState.gamesProcessed,
      variant:importState.variant?importState.variant:Constants.VARIANT_STANDARD
    })
    setImmediate(this.reset.bind(this))// setImmediate because we want the variant change to take effect
  }
  function getChessboardWidth(){
    // getting nearest multiple of 8 because chessground has
    // css alignment issues if board width is not a multple of 8

    return `${nearestMultipleOf8(getChessboardWidthInternal())}px`
  }
  function nearestMultipleOf8(n){
      while(n%8!==0) {
          n++;
      }
      return n;
  }
  function getChessboardWidthInternal(){
    // have to manually set the width to pixels instead of "vw" value
    // this is because chessground component does not behave well with "vw" values
    if (window.innerWidth<=768) {
      return Math.round(window.innerWidth*95/100) //95vw
    } else if ((window.innerWidth<=1424)) {
      return Math.round(Math.min(window.innerWidth*48/100,Math.max(512,window.innerHeight-100))) // 40vw
    } else {
      return Math.round(Math.min(712,Math.max(512,window.innerHeight-100)))// innherHeight-100 to leave some space for header and footer
    }

  }

function getDiagnosticsValue() {
  return `--------------------
  ${navigator.userAgent}
  -------------------
  ${JSON.stringify(this.state)}
  -------------------
  `
}
function getRedditLink() {
    return `https://www.reddit.com/message/compose/?to=${Constants.OPENING_TREE_REDDIT}&subject=${this.getSubject()}&message=%0D%0A%0D%0A%0D%0A${this.getBody()}`
}

function getEmailLink() {
    return `mailto:${Constants.OPENING_TREE_EMAIL}?subject=${this.getSubject()}&body=%0D%0A%0D%0A%0D%0A${this.getBody()}`
}

function getSubject() {
    return this.state.diagnosticsDataOpen?"Possible Openingtree bug":"Feedback on Openingtree"
}
function getBody() {
    return this.state.diagnosticsDataOpen?this.getDiagnosticsValue():""
}

function variantChange(newVariant) {
    this.setState({variant:newVariant, openingGraph:new OpeningGraph(newVariant)})
    setImmediate(this.reset.bind(this))
}

// fetch the book moves openinggraph directly if they are available
// otherwise
//  1. fetch them from lichess
//  2. store them in openinggraph
//  3. update the component so that getBookMoves gets called again
function getBookMoves() {
    let moves = this.state.openingGraph.getBookNode(this.chess.fen())
    if(this.state.settings.movesSettings.openingBookType === Constants.OPENING_BOOK_TYPE_OFF) {
        return {fetch:'off'}
    }

    if(!moves) {
        moves = this.forceFetchBookMoves()
    }
    return moves
}

function forceFetchBookMoves() {
    let moves = fetchBookMoves(this.state.fen, this.state.variant, this.state.settings.movesSettings, (moves)=>{
        this.state.openingGraph.addBookNode(this.chess.fen(), moves)
        this.setState({update:this.state.update+1})
    })
    this.state.openingGraph.addBookNode(this.chess.fen(), moves)
    setImmediate(()=>this.setState({update:this.state.update+1}))
    return moves
}

function mergePlayerAndBookMoves(playerMovesToShow, bookMovesToShow) {
    if(!playerMovesToShow) {
        return
    }
    let bookMovesMap = createMap(bookMovesToShow.moves)
    playerMovesToShow.forEach((move)=>{
        let bookMove = bookMovesMap.get(move.san)
        if(!bookMove) {
            return
        }
        move.compareTo = {
            bookScore:getCompareScores(bookMove),
            userScore:getCompareScores(move),
            values:getCompareToValues(bookMove)
        }
        bookMove.compareTo = {
            bookScore:getCompareScores(bookMove),
            userScore:getCompareScores(move),
            values:getCompareToValues(move)
        }
    })
}
function getCompareScores(move){
    return (move.details.whiteWins+move.details.draws/2)/move.details.count*100
}

function getCompareToValues(move) {
    return [move.details.whiteWins/move.details.count*100,
        (move.details.whiteWins+move.details.draws)/move.details.count*100]
}

function createMap(movesToShow){
    let map = new Map()
    if(!movesToShow) {
        return map
    }
    movesToShow.forEach((move)=> {
        map.set(move.san, move)
    })
    return map
}


function addStateManagement(obj){
    obj.orientation  = orientation
    obj.turnColor = turnColor
    obj.calcMovable = calcMovable
    obj.onMove = onMove
    obj.onMoveAction = onMoveAction
    obj.autoShapes = autoShapes
    obj.boardShapes = boardShapes
    obj.setBoardAnnotation = setBoardAnnotation
    obj.setBoardMoveListener = setBoardMoveListener
    obj.updateProcessedGames = updateProcessedGames
    obj.settingsChange = settingsChange
    obj.reset = reset
    obj.clear = clear
    obj.navigateTo = navigateTo
    obj.playLine = playLine
    obj.playerColor = playerColor
    obj.fillArray = fillArray
    obj.brushes = brushes
    obj.moveToShape = moveToShape
    obj.getPlayerMoves = getPlayerMoves
    obj.gameResults = gameResults
    obj.showError = showError
    obj.showInfo = showInfo
    obj.closeError = closeError
    obj.toggleFeedback = toggleFeedback.bind(obj)
    obj.setDownloading = setDownloading
    obj.toggleDiagnosticsData = toggleDiagnosticsData.bind(obj)
    obj.copyDiagnostics = copyDiagnostics.bind(obj)
    obj.importGameState = importGameState
    obj.getDiagnosticsValue = getDiagnosticsValue
    obj.getChessboardWidth = getChessboardWidth
    obj.getEmailLink = getEmailLink
    obj.getSubject = getSubject
    obj.getBody = getBody.bind(obj)
    obj.getRedditLink = getRedditLink
    obj.variantChange = variantChange
    obj.getBookMoves = getBookMoves
    obj.forceFetchBookMoves = forceFetchBookMoves
    obj.mergePlayerAndBookMoves = mergePlayerAndBookMoves
    obj.highlightArrow = highlightArrow
}

export {addStateManagement}