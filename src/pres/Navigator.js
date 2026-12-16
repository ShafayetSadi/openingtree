import React from 'react'
import ChessEcoCodes from 'chess-eco-codes'
import OpeningManager from '../app/OpeningManager'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faStepForward, faStepBackward } from '@fortawesome/free-solid-svg-icons'
import * as Constants from '../app/Constants'
import {trackEvent} from '../app/Analytics'

export default class Navigator extends React.Component {

    constructor(props){
        super(props)
        this.openingManager = new OpeningManager(this.props.variant)
        this.state = {
            currentMove:0,
        }
        window.addEventListener("keydown",this.keyHandler.bind(this))
    }
    keyHandler(e){
        let target = e.target
        if (target && (target.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) {
            // arrow keys move the text cursor while typing, not the board
            return
        }
        switch(e.keyCode) {
            case 37:
                this.previous(e, "keyboard");
                break
            case 39:
                this.next(e, "keyboard")
                break
            default:
                break
        }
    }

    // TODO: Put scroll handler behind setting
    // scrollHandler(e) {
    //     e.preventDefault();

    //     if (e.deltaY > 0) {
    //         this.next(e, "wheel");
    //     }

    //     else if (e.deltaY < 0) {
    //         this.previous(e, "wheel");
    //     }
    // }

    shouldComponentUpdate(newProps) {
        //console.log(newProps)
        if(newProps.variant !== this.props.variant) {
            this.openingManager = new OpeningManager(newProps.variant)
            return true

        }
        if(newProps.fen !== this.openingManager.fen()) {
            if(newProps.move === null) {
                // called when "clear" or "starting position" actions are hit
                this.openingManager = new OpeningManager(newProps.variant)
                return true
            }
            this.openingManager.addPly(newProps.fen, newProps.move)
            return true
        }
        return true
    }

    previous(e, device) {
        let newState = this.openingManager.moveBack()
        this.props.onChange(newState.fen, newState.move)
        this.setState({
            currentMove: this.openingManager.currentMove()
        })
        trackEvent(Constants.EVENT_CATEGORY_NAVIGATOR, "Previous", device || "mouse")
    }

    next(e, device) {
        let newState = this.openingManager.moveForward()
        this.props.onChange(newState.fen, newState.move)
        this.setState({currentMove:this.openingManager.currentMove()})
        trackEvent(Constants.EVENT_CATEGORY_NAVIGATOR, "Next", device || "mouse")
    }

    moveTo(index) {
        return () => {
            let newState = this.openingManager.moveTo(index+1)
            this.props.onChange(newState.fen, newState.move)
            this.setState({currentMove:this.openingManager.currentMove()})
            trackEvent(Constants.EVENT_CATEGORY_NAVIGATOR, "move", null, index)
        }
    }

    render(){
        let opening = ChessEcoCodes(this.openingManager.fen())
        if (opening) {
            this.opening = opening.name
            this.openingCode = opening.code
        }
        let moves = this.openingManager.pgnListSoFar() || []
        let atStart = this.openingManager.currentIndex === 0
        let atEnd = this.openingManager.currentIndex >= this.openingManager.plys.length - 1
        if (atStart) {
            // the eco lookup keeps the last match; reset it at the starting position
            this.opening = null
            this.openingCode = null
        }
        return <div id="navigator" className="lineBar">
            <div className="lineHeader">
                <div className="openingName">
                    {this.openingCode ? <span className="ecoCode">{this.openingCode}</span> : null}
                    <span>{this.opening || "Starting position"}</span>
                </div>
                <div className="lineButtons">
                    <button type="button" className="lineButton" onClick={this.previous.bind(this)}
                        disabled={atStart} title="Previous move (left arrow)" aria-label="Previous move">
                        <FontAwesomeIcon icon={faStepBackward} />
                    </button>
                    <button type="button" className="lineButton" onClick={this.next.bind(this)}
                        disabled={atEnd} title="Next move (right arrow)" aria-label="Next move">
                        <FontAwesomeIcon icon={faStepForward} />
                    </button>
                </div>
            </div>
            {moves.length === 0 ? null :
            <ol className="lineMoves">
                {moves.map((move, index) =>
                    <li key={`${move.moveNumber}`}>
                        <span className="lineMoveNumber">{move.moveNumber}.</span>
                        {this.plyButton(move.whitePly, index*2)}
                        {move.blackPly ? this.plyButton(move.blackPly, index*2+1) : null}
                    </li>)}
            </ol>}
        </div>
    }

    plyButton(san, plyIndex) {
        let isCurrent = this.openingManager.currentIndex-1 === plyIndex
        return <button type="button" onClick={this.moveTo(plyIndex).bind(this)}
            className={`linePly${isCurrent ? ' currentPly' : ''}`}
            aria-current={isCurrent ? 'step' : undefined}>{san}</button>
    }

    // TODO: Put scroll handler behind setting
    // componentDidUpdate () {
    //     const chessBoard = document.querySelector('cg-board');
    //     const navigator = document.querySelector('#navigator');

    //     if (chessBoard) chessBoard.onwheel = this.scrollHandler.bind(this);
    //     if (navigator) navigator.onwheel = this.scrollHandler.bind(this);
    // }
}