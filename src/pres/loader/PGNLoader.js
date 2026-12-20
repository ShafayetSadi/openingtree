import React from 'react'
import { createSubObjectWithProperties } from '../../app/util'
import * as Constants from '../../app/Constants'
import { trackEvent } from '../../app/Analytics'
import Source from './Source'
import User from './User'
import Filters from './Filters'
import Actions from './Actions'
import Variants from './Variants'
import request from 'request'
import * as SitePolicy from '../../app/SitePolicy'
import cookieManager from '../../app/CookieManager'
import { Checkbox, FormControlLabel } from '@material-ui/core'
import { defaultAdvancedFilters, loadSavedSetup, saveSetup, isPersistableSetup,
    isRememberSetupEnabled, setRememberSetupEnabled } from '../../app/SavedSetup'
import { treeCacheKey, buildTreeRecord, saveTree, loadTree, clearTrees, clearReviews,
    incrementalFromDate } from '../../app/GameCache'

const SAVE_DELAY_MS = 1500

export default class PGNLoader extends React.Component {

    constructor(props) {
        super(props)
        let selectedSite = new URLSearchParams(window.location.search).get("source")
        let savedSetup = this.getRestorableSetup(selectedSite)

        this.state = {
            playerName: '',
            site: selectedSite?selectedSite:'',
            playerColor: this.props.settings.playerColor,
            isAdvancedFiltersOpen: false,
            isGamesSubsectionOpen: false,
            expandedPanel: selectedSite?'user':'source',
            notablePlayers:null,
            notableEvents:null,
            files:[],
            selectedNotableEvent:{},
            selectedNotablePlayer:{},
            lichessLoginState: Constants.LICHESS_NOT_LOGGED_IN,
            lichessLoginName: null,
            rememberSetup: isRememberSetupEnabled(),
            ...defaultAdvancedFilters()
        }
        if(savedSetup) {
            Object.assign(this.state, savedSetup.advancedFilters, {
                site: savedSetup.site,
                playerName: savedSetup.playerName,
                playerColor: savedSetup.playerColor,
                // every step is already filled in, so collapse the panels
                // and leave "Analyze games" one click away
                expandedPanel: ''
            })
        }
        if(this.state.site === Constants.SITE_LICHESS) {
            this.fetchLichessLoginStatus()
        }
        this.lastSavedSetup = null
        this.restoredSetup = !!savedSetup
        this.activeLoad = null
        this.actionsRef = React.createRef()
    }

    componentDidMount() {
        if(this.restoredSetup) {
            this.restoreCachedTree()
        }
    }

    currentSetup() {
        return {
            site: this.state.site,
            playerName: this.state.playerName,
            playerColor: this.state.playerColor,
            variant: this.props.variant,
            advancedFilters: this.advancedFilters()
        }
    }

    // Shows the games from the last visit straight away, without downloading.
    restoreCachedTree() {
        if(!this.state.rememberSetup) {
            return
        }
        let key = treeCacheKey(this.currentSetup())
        loadTree(key).then((record) => {
            // skip if the user already started loading games meanwhile
            if(!record || this.activeLoad || this.props.isDownloading || this.props.gamesProcessed > 0) {
                return
            }
            this.applyCachedRecord(record, key)
            trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "RestoredFromCache", record.site)
        })
    }

    // "Analyze games" with games already saved for this exact setup: show them
    // at once, then fetch only newer games in the background. Resolves to
    // false when the games have to be downloaded instead.
    analyzeFromCache() {
        let actions = this.actionsRef.current
        let setup = this.currentSetup()
        if(!actions || !this.state.rememberSetup || !isPersistableSetup(setup)) {
            return Promise.resolve(false)
        }
        let key = treeCacheKey(setup)
        return loadTree(key).then((record) => {
            // a load stopped early is missing games: download everything
            if(!record || !record.complete) {
                return false
            }
            actions.cancelLoads()
            this.props.setDownloading(false)
            this.applyCachedRecord(record, key)
            actions.markLoaded()
            trackEvent(Constants.EVENT_CATEGORY_MAIN_ACTION, "LoadFromCache", record.site)
            let fromDate = incrementalFromDate(record, setup.advancedFilters)
            if(fromDate) {
                // wait for the restored games to reach the state first
                setImmediate(() => actions.update(fromDate, true))
            }
            return true
        })
    }

    applyCachedRecord(record, key) {
        // a save still waiting belongs to the games being replaced
        clearTimeout(this.saveTimer)
        this.pendingSave = null
        this.finishedLoad = null
        this.activeLoad = null
        this.props.openingGraph.setEntries(record.nodes, record.pgnStats, record.playerColor)
        this.props.importCallback({
            settings: {
                ...this.props.settings,
                playerName: record.playerName,
                playerColor: record.playerColor,
                orientation: record.playerColor
            },
            gamesProcessed: record.gamesProcessed,
            openingGraph: this.props.openingGraph,
            variant: record.variant
        })
        this.props.onCacheInfo({key: key, savedAt: record.savedAt, complete: record.complete, fromCache: true})
        this.props.switchToMovesTab()
    }

    // Called by Actions when games start loading, before anything is cleared.
    onLoadStart(incremental, quiet) {
        // a new load replaces the games a pending save would have stored
        clearTimeout(this.saveTimer)
        this.pendingSave = null
        this.finishedLoad = null
        let setup = this.currentSetup()
        if(incremental) {
            this.props.onCacheInfo((info) => info && {...info, updating: true})
        } else {
            this.props.onCacheInfo(null)
        }
        if(!this.state.rememberSetup || !isPersistableSetup(setup)) {
            this.activeLoad = null
            return
        }
        this.activeLoad = {
            key: treeCacheKey(setup),
            setup: setup,
            incremental: incremental,
            quiet: !!quiet,
            gamesAtStart: incremental ? this.props.gamesProcessed : 0
        }
    }

    saveLoadedTree(load) {
        let complete = !this.props.downloadStoppedByUser
        if(load.incremental) {
            let added = this.props.gamesProcessed - load.gamesAtStart
            if(added > 0) {
                this.props.showInfo(`Added ${added} new ${added === 1 ? 'game' : 'games'}`)
            } else if(!load.quiet) {
                this.props.showInfo('No new games found')
            }
        }
        if(this.props.gamesProcessed <= 0 || !this.state.rememberSetup) {
            return
        }
        let record = buildTreeRecord(load.key, load.setup, this.props.openingGraph,
            this.props.gamesProcessed, complete)
        saveTree(record).then(() => {
            this.props.onCacheInfo({key: load.key, savedAt: record.savedAt, complete: complete, fromCache: false})
        })
    }

    // "Check for new games": fetch only games newer than the loaded ones when
    // that is safe, otherwise load everything again.
    checkForNewGames(cacheInfo) {
        let actions = this.actionsRef.current
        if(!actions || this.props.isDownloading) {
            return
        }
        let setup = this.currentSetup()
        let sameSetup = cacheInfo && cacheInfo.key === treeCacheKey(setup)
        let fromDate = sameSetup ? incrementalFromDate({
            complete: cacheInfo.complete,
            pgnStats: this.props.openingGraph.graph.pgnStats
        }, setup.advancedFilters) : null
        if(fromDate) {
            actions.update(fromDate)
        } else {
            actions.load()
        }
    }

    // A saved setup is restored unless the URL asks for a different source
    // (for example ?source=lichess when returning from the lichess login page).
    getRestorableSetup(selectedSite) {
        let savedSetup = loadSavedSetup()
        if(!savedSetup) {
            return null
        }
        if(selectedSite && selectedSite !== savedSetup.site) {
            return null
        }
        return savedSetup
    }

    componentDidUpdate(prevProps) {
        this.persistSetup()
        if(prevProps.isDownloading && !this.props.isDownloading && this.activeLoad) {
            let load = this.activeLoad
            this.activeLoad = null
            this.finishedLoad = load
            // the reader reports "done" just before parsing its last game, and
            // a stop lets already-parsed games through; let those land first
            this.scheduleSave(load)
        } else if(this.finishedLoad && !this.props.isDownloading &&
            this.props.gamesProcessed > 0 && prevProps.gamesProcessed !== this.props.gamesProcessed) {
            // games still trickling in after the load ended: keep the saved
            // copy in step with what is shown
            // (a save still waiting keeps its own details, e.g. the
            // "Added N new games" message of an update)
            this.scheduleSave(this.pendingSave || {...this.finishedLoad, incremental: false})
        }
    }

    scheduleSave(load) {
        clearTimeout(this.saveTimer)
        this.pendingSave = load
        this.saveTimer = setTimeout(() => {
            this.pendingSave = null
            this.saveLoadedTree(load)
        }, SAVE_DELAY_MS)
    }

    componentWillUnmount() {
        clearTimeout(this.saveTimer)
    }

    persistSetup() {
        if(!this.state.rememberSetup) {
            return
        }
        let saved = saveSetup({
            site: this.state.site,
            playerName: this.state.playerName,
            playerColor: this.state.playerColor,
            variant: this.props.variant,
            advancedFilters: this.advancedFilters()
        }, this.lastSavedSetup)
        if(saved) {
            this.lastSavedSetup = saved
        }
    }

    rememberSetupChange(event) {
        let rememberSetup = event.target.checked
        setRememberSetupEnabled(rememberSetup)
        if(!rememberSetup) {
            clearTimeout(this.saveTimer)
            this.pendingSave = null
            this.finishedLoad = null
            clearTrees()
            clearReviews()
            this.activeLoad = null
            this.props.onCacheInfo(null)
        }
        this.lastSavedSetup = null
        this.setState({rememberSetup: rememberSetup})
        trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "RememberSetup", rememberSetup ? "on" : "off")
    }

    advancedFilters() {
        return createSubObjectWithProperties(this.state,
            [Constants.TIME_CONTROL_ULTRA_BULLET, Constants.TIME_CONTROL_BULLET,
            Constants.TIME_CONTROL_BLITZ, Constants.TIME_CONTROL_RAPID,
            Constants.TIME_CONTROL_CORRESPONDENCE, Constants.TIME_CONTROL_DAILY,
            Constants.TIME_CONTROL_CLASSICAL, Constants.FILTER_NAME_RATED,
            Constants.FILTER_NAME_DOWNLOAD_LIMIT,
            Constants.FILTER_NAME_ELO_RANGE, Constants.FILTER_NAME_OPPONENT,
            Constants.FILTER_NAME_FROM_DATE, Constants.FILTER_NAME_TO_DATE,
            Constants.FILTER_NAME_DATE_PRESET])
    }


    handleExpansionChange(panel) {
        return (event, newExpanded) => {
            this.setState({ expandedPanel: newExpanded ? panel : false });
        };
    }

    exportOpeningTreeObject(){
        return {
            header:{
                version:2,// current openingtree file version. used to check compatibility of files
                timestamp:Math.floor(Date.now() / 1000),
                gamesProcessed:this.props.gamesProcessed,
                settings:this.props.settings,
                playerName:this.state.playername,
                site: this.state.site,
                advancedFilters:this.advancedFilters(),
                variant:this.props.variant
            },
            arrays: [[...this.props.openingGraph.graph.nodes.entries()],
                        [...this.props.openingGraph.graph.pgnStats]]
        }
    }

    importOpeningTreeObject(openingTreeSave) {
        let saveVersion = 1;
        if(openingTreeSave.header.version) {
            saveVersion = openingTreeSave.header.version
        }
        if(saveVersion < Constants.OPENING_TREE_FILE_CURRENT_VERSION) {
            this.props.showError("This is an old format of openingtree file.", null, 
                "You can try loading it by visiting the old website", Constants.ERROR_ACTION_VISIT_OLD_SITE)
            return false
        }
        this.setState({
            ...openingTreeSave.header.advancedFilters,
            playerColor:openingTreeSave.header.settings.playerColor,
            site:openingTreeSave.header.site,
            playerName:openingTreeSave.header.settings.playerName,
        })
        this.props.openingGraph.setEntries(openingTreeSave.arrays[0], openingTreeSave.arrays[1],
            openingTreeSave.header.settings.playerColor)
        this.props.importCallback({
            settings:openingTreeSave.header.settings,
            gamesProcessed:openingTreeSave.header.gamesProcessed,
            openingGraph:this.props.openingGraph,
            variant:openingTreeSave.header.variant
        })
        return true
    }

    playerDetailsChange(playerName, files, selectedNotableEvent, selectedNotablePlayer, selectedOnlineTournament) {
        this.setState({
            playerName: playerName,
            expandedPanel:SitePolicy.isFilterPanelEnabled(this.state.site, playerName, selectedNotablePlayer)?'filters':'',
            files:files,
            selectedNotableEvent:selectedNotableEvent,
            selectedNotablePlayer:selectedNotablePlayer,
            playerColor:'',
            selectedOnlineTournament:selectedOnlineTournament
        })
        trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "PlayerNameSaved")
    }
    fetchGOATGames(url, callback){
        request.get(url, (error, response) =>{
            if(error) {
                this.props.showError("Could not fetch player list. Failed to connect to DB.")
                callback([])
                return 
            }
            let gamesDetails
            try{
                gamesDetails = JSON.parse(response.body).list
            } catch (e) {
                console.log(e)
            }
            if(!gamesDetails) {
                this.props.showError("Failed to load games.")
                callback([])
            } else {
                callback(gamesDetails)
            }
        })
    }



    siteChange(newSite) {
        if(newSite === Constants.SITE_PLAYER_DB && !this.state.notablePlayers) {
            this.fetchGOATGames('https://goatchess.github.io/list.json', (gamesDetails)=>{
                this.setState({notablePlayers:gamesDetails})
            })
        }
        if(newSite === Constants.SITE_EVENT_DB && !this.state.notableEvents) {
            this.fetchGOATGames('https://goatevents.github.io/list.json', (gamesDetails)=>{
                this.setState({notableEvents:gamesDetails})
            })
        }
        if(newSite === Constants.SITE_LICHESS) {
            this.fetchLichessLoginStatus()
        }

        this.setState({ site: newSite, expandedPanel:'user'})
        trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "ChangeSite", newSite)
    }
    fetchLichessLoginStatus(){
        let lichessAccessToken = cookieManager.getLichessAccessToken()
        if(lichessAccessToken) {
            trackEvent(Constants.EVENT_CATEGORY_LICHESS_LOGIN, "lichessTokenFound")

            this.setState({lichessLoginState:Constants.LICHESS_STATE_PENDING})
            
            request.get("https://lichess.org/api/account", {timeout:5000, auth:{bearer:cookieManager.getLichessAccessToken()}}, (error, response)=>{
                if(!error && response) {
                    let responseObj = JSON.parse(response.body) 
                    if(responseObj && responseObj.username) {
                        this.setState({
                            lichessLoginState:Constants.LICHESS_LOGGED_IN,
                            lichessLoginName:responseObj.username
                        })
                        trackEvent(Constants.EVENT_CATEGORY_LICHESS_LOGIN, "lichessFetchSuccess")
                        return
                    } 
                } 
                trackEvent(Constants.EVENT_CATEGORY_LICHESS_LOGIN, "lichessFetchFailed")
                this.setState({lichessLoginState:Constants.LICHESS_FAILED_FETCH})
            })
        } else {
            trackEvent(Constants.EVENT_CATEGORY_LICHESS_LOGIN, "lichessNoToken")
        }
    }
    logoutOfLichess() {
        cookieManager.deleteLichessAccessToken()
        this.setState({
            lichessLoginState:Constants.LICHESS_NOT_LOGGED_IN,
            lichessLoginName:''
        })
        trackEvent(Constants.EVENT_CATEGORY_LICHESS_LOGIN, "lichessLogout")
    }

    filtersChange(filters) {
        this.setState({...filters, expandedPanel:''})
        trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "FitlersSaved", this.state.site)
    }
    variantChange(newVariant) {
        this.setState({expandedPanel:'source'})
        this.props.variantChange(newVariant)
        trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "VariantChange", newVariant)
    }

    render() {
        return <div><div className="pgnloadersection">
            <Variants expandedPanel={this.state.expandedPanel}
                handleExpansionChange={this.handleExpansionChange('variant').bind(this)}
                variantChange={this.variantChange.bind(this)} variant={this.props.variant}/>
            <Source expandedPanel={this.state.expandedPanel}
                handleExpansionChange={this.handleExpansionChange('source').bind(this)}
                site={this.state.site} siteChange={this.siteChange.bind(this)}
                variant={this.props.variant}/>
            <User expandedPanel={this.state.expandedPanel} playerName={this.state.playerName}
                handleExpansionChange={this.handleExpansionChange('user').bind(this)} 
                showError={this.props.showError} files={this.state.files} notablePlayers={this.state.notablePlayers}
                notableEvents={this.state.notableEvents} site={this.state.site} playerDetailsChange={this.playerDetailsChange.bind(this)}
                pgnUrl={this.state.pgnUrl} selectedPlayer={this.state.selectedNotablePlayer} selectedEvent={this.state.selectedNotableEvent}
                lichessLoginState={this.state.lichessLoginState} lichessLoginName={this.state.lichessLoginName}
                logoutOfLichess={this.logoutOfLichess.bind(this)} refreshLichessStatus={this.fetchLichessLoginStatus.bind(this)}
                selectedOnlineTournament={this.state.selectedOnlineTournament} oauthManager={this.props.oauthManager}
            />
            <Filters expandedPanel={this.state.expandedPanel} playerColor={this.state.playerColor}
                handleExpansionChange={this.handleExpansionChange('filters').bind(this)}
                site={this.state.site} playerName={this.state.playerName} advancedFilters={this.advancedFilters()}
                filtersChange={this.filtersChange.bind(this)}
                selectedNotablePlayer={this.state.selectedNotablePlayer} />
            <FormControlLabel className="rememberSetup"
                control={<Checkbox size="small" color="primary"
                    checked={this.state.rememberSetup}
                    onChange={this.rememberSetupChange.bind(this)} />}
                label="Remember my setup and games on this device" />
            </div>
            <Actions ref={this.actionsRef} onLoadStart={this.onLoadStart.bind(this)}
                analyzeFromCache={this.analyzeFromCache.bind(this)}
                expandedPanel={this.state.expandedPanel} playerColor={this.state.playerColor} files={this.state.files}
                playerName={this.state.playerName} site={this.state.site} advancedFilters={this.advancedFilters()}
                notify={this.props.notify} showError={this.props.showError} onChange={this.props.onChange}
                setDownloading={this.props.setDownloading} clear={this.props.clear} isDownloading={this.props.isDownloading}
                switchToMovesTab={this.props.switchToMovesTab} gamesProcessed={this.props.gamesProcessed} 
                selectedNotablePlayer={this.state.selectedNotablePlayer} selectedNotableEvent={this.state.selectedNotableEvent}
                exportOpeningTreeObject={this.exportOpeningTreeObject.bind(this)} showInfo={this.props.showInfo}
                importOpeningTreeObject={this.importOpeningTreeObject.bind(this)} selectedOnlineTournament={this.state.selectedOnlineTournament}
                variant={this.props.variant}/>
        </div>
    }

}