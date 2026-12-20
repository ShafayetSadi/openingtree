import FormControl from '@material-ui/core/FormControl';
import FormGroup from '@material-ui/core/FormGroup';
import Checkbox from '@material-ui/core/Checkbox';
import React from 'react'
import {Collapse, Container, Row, Col, Badge} from 'reactstrap'
import { FormControlLabel, Slider, Chip } from '@material-ui/core';
import * as Constants from '../../app/Constants'
import {getTimeControlLabel, getELORangeLabel, getRatedLabel, 
    getDownloadLimitLabel, opponentNameLabel, getDateRangeLabel} from './FilterLabels'
import { DATE_PRESETS, DATE_PRESET_CUSTOM } from '../../app/DatePresets'
import * as Common from '../../app/Common'
import { trackEvent } from '../../app/Analytics'
import { TextField } from '@material-ui/core'
import DatePicker from 'react-datepicker'
import "react-datepicker/dist/react-datepicker.css";

export default class AdvancedFilters extends React.Component {
    constructor(props) {
        super(props)
        this.state = {
            currentlyOpenAdvancedFilter:'',
            // text typed in the rating boxes, applied on blur or Enter
            eloDraft: null,
        }
        this.downloadLimitMarks=[
            {
                value:0,
                label:"0"
            }, {
                value:Constants.MAX_DOWNLOAD_LIMIT,
                label:`No limit`
            }]
        this.eloRangeMarks=[0, 1000, 1500, 2000, 2500, Constants.MAX_ELO_RATING]
            .map((value) => ({value, label: value === Constants.MAX_ELO_RATING ? `${value}+` : `${value}`}))
        this.eloPresets = [
            {label: 'Any', range: [0, Constants.MAX_ELO_RATING]},
            {label: 'Under 1200', range: [0, 1200]},
            {label: '1200–1600', range: [1200, 1600]},
            {label: '1600–2000', range: [1600, 2000]},
            {label: '2000+', range: [2000, Constants.MAX_ELO_RATING]},
        ]
    
    }
    setCurrentlyOpenAdvancedFilter(filterName) {
        return () => {
            if(this.state.currentlyOpenAdvancedFilter === filterName) {
                //close if already open
                filterName = ''
            }
            this.setState({currentlyOpenAdvancedFilter:filterName})
            trackEvent(Constants.EVENT_CATEGORY_PGN_LOADER, "AdvancedFilterChange", filterName)
        }
    }

    getFilters(site){
        return <div>
            {this.subSectionComponent('Mode', getRatedLabel(this.props.advancedFilters.rated), this.props.toggleRated)}
            {this.subSectionComponent('Time control', getTimeControlLabel(this.props.site, this.props.advancedFilters), 
                    this.setCurrentlyOpenAdvancedFilter('timeControl').bind(this),
                <Collapse isOpen={this.state.currentlyOpenAdvancedFilter === 'timeControl'}>
                    {this.getTimeControlFilters(site, 4)}
                </Collapse>
            )}
            {this.subSectionComponent('Date range', getDateRangeLabel(this.props.advancedFilters[Constants.FILTER_NAME_DATE_PRESET],
                    this.props.advancedFilters[Constants.FILTER_NAME_FROM_DATE], this.props.advancedFilters[Constants.FILTER_NAME_TO_DATE]),
                this.setCurrentlyOpenAdvancedFilter('dateRange').bind(this),
                <Collapse isOpen={this.state.currentlyOpenAdvancedFilter === 'dateRange'}>
                    {this.getDateRangeFilter()}
                </Collapse>)}
            {this.subSectionComponent('Opponent rating range', getELORangeLabel(this.props.advancedFilters[Constants.FILTER_NAME_ELO_RANGE]), 
                this.setCurrentlyOpenAdvancedFilter('eloRange').bind(this),
                <Collapse isOpen={this.state.currentlyOpenAdvancedFilter === 'eloRange'}>
                    {this.getEloRangeFilters()}
                </Collapse>)}
            {this.subSectionComponent('Opponent name', opponentNameLabel(this.props.advancedFilters[Constants.FILTER_NAME_OPPONENT]), 
                this.setCurrentlyOpenAdvancedFilter('opponent').bind(this),
                <Collapse isOpen={this.state.currentlyOpenAdvancedFilter === 'opponent'}>
                    {this.getOpponentNameFilter()}
                </Collapse>, true)}
            {this.subSectionComponent('Download limit', getDownloadLimitLabel(this.props.advancedFilters[Constants.FILTER_NAME_DOWNLOAD_LIMIT]), 
                this.setCurrentlyOpenAdvancedFilter('downloadLimit').bind(this),
                <Collapse isOpen={this.state.currentlyOpenAdvancedFilter === 'downloadLimit'}>
                    {this.getDownloadLimitFilters()}
                </Collapse>)}
      </div>
    }

    getDownloadLimitFilters() {
        return <Slider className = "sliderCustom"
            value={this.props.advancedFilters[Constants.FILTER_NAME_DOWNLOAD_LIMIT]}
            onChange={this.props.handleDownloadLimitChange}
            valueLabelDisplay="auto"
            valueLabelFormat={(val)=>val>=Constants.MAX_DOWNLOAD_LIMIT?"All":val}
            step={100}
            min={0}
            marks={this.downloadLimitMarks}
            max={Constants.MAX_DOWNLOAD_LIMIT}
        />
    }
    chip(label, selected, onClick) {
        return <Chip key={label} label={label} size="small" clickable
            className={`filterChip${selected ? ' filterChipSelected' : ''}`}
            color={selected ? 'primary' : 'default'}
            variant={selected ? 'default' : 'outlined'}
            onClick={onClick}/>
    }

    getDateRangeFilter() {
        let filters = this.props.advancedFilters
        let preset = filters[Constants.FILTER_NAME_DATE_PRESET] || ''
        let fromDate = filters[Constants.FILTER_NAME_FROM_DATE]
        let toDate = filters[Constants.FILTER_NAME_TO_DATE]
        // dates saved before presets existed have no preset key
        let isCustom = preset === DATE_PRESET_CUSTOM || (!preset && (fromDate || toDate))
        let today = new Date()
        return <div className="filterPanel">
            <div className="filterChips">
                {DATE_PRESETS.map((p) => this.chip(p.label, !isCustom && preset === p.key,
                    () => this.props.handleDatePreset(p.key)))}
                {this.chip('Custom…', isCustom, () => this.props.handleDatePreset(DATE_PRESET_CUSTOM))}
            </div>
            {isCustom ? <div className="customDateRange">
                <label className="dateField">
                    <span className="smallText">From</span>
                    <DatePicker placeholderText="Any" selected={fromDate} isClearable
                        selectsStart startDate={fromDate} endDate={toDate} maxDate={toDate || today}
                        onChange={this.props.handleFromDate}/>
                </label>
                <label className="dateField">
                    <span className="smallText">To</span>
                    <DatePicker placeholderText="Now" selected={toDate} isClearable
                        selectsEnd startDate={fromDate} endDate={toDate} minDate={fromDate} maxDate={today}
                        onChange={this.props.handleToDate}/>
                </label>
            </div> : null}
        </div>
    }

    setEloRange(range) {
        this.setState({eloDraft: null})
        this.props.handleEloRangeChange(null, range)
    }

    eloDraftChange(index) {
        return (event) => {
            let range = this.props.advancedFilters[Constants.FILTER_NAME_ELO_RANGE]
            let draft = this.state.eloDraft || range.map((v, i) => this.eloFieldText(v, i))
            draft = [...draft]
            draft[index] = event.target.value
            this.setState({eloDraft: draft})
        }
    }

    eloFieldText(value, index) {
        if (index === 0 && value === 0) return ''
        if (index === 1 && value === Constants.MAX_ELO_RATING) return ''
        return `${value}`
    }

    commitEloDraft() {
        let draft = this.state.eloDraft
        if (!draft) {
            return
        }
        let clamp = (text, fallback) => {
            let n = parseInt(text, 10)
            return isNaN(n) ? fallback : Math.max(0, Math.min(Constants.MAX_ELO_RATING, n))
        }
        let min = clamp(draft[0], 0)
        let max = clamp(draft[1], Constants.MAX_ELO_RATING)
        this.setEloRange(min <= max ? [min, max] : [max, min])
    }

    getEloRangeFilters() {
        let range = this.props.advancedFilters[Constants.FILTER_NAME_ELO_RANGE]
        let draft = this.state.eloDraft
        let fieldValue = (index) => draft ? draft[index] : this.eloFieldText(range[index], index)
        let onKeyDown = (event) => { if (event.key === 'Enter') this.commitEloDraft() }
        return <div className="filterPanel">
            <div className="filterChips">
                {this.eloPresets.map((p) => this.chip(p.label,
                    range[0] === p.range[0] && range[1] === p.range[1], () => this.setEloRange(p.range)))}
            </div>
            <div className="eloInputs">
                <TextField size="small" variant="outlined" margin="dense" label="Min" placeholder="0"
                    type="number" inputProps={{min: 0, max: Constants.MAX_ELO_RATING, step: 50}}
                    value={fieldValue(0)} onChange={this.eloDraftChange(0)}
                    onBlur={this.commitEloDraft.bind(this)} onKeyDown={onKeyDown}/>
                <span className="eloDash">–</span>
                <TextField size="small" variant="outlined" margin="dense" label="Max" placeholder="No limit"
                    type="number" inputProps={{min: 0, max: Constants.MAX_ELO_RATING, step: 50}}
                    value={fieldValue(1)} onChange={this.eloDraftChange(1)}
                    onBlur={this.commitEloDraft.bind(this)} onKeyDown={onKeyDown}/>
            </div>
            <Slider className="eloSlider"
                value={range}
                onChange={(event, value) => this.setEloRange(value)}
                valueLabelDisplay="auto"
                valueLabelFormat={(val) => val >= Constants.MAX_ELO_RATING ? `${val}+` : val}
                step={50}
                marks={this.eloRangeMarks}
                min={0}
                max={Constants.MAX_ELO_RATING}
            />
        </div>
    }
    getOpponentNameFilter() {
        return <TextField
            className="playernameField" name="opponentName" id="opponentNameTextBox" 
            margin="dense" onChange={this.props.handleOpponentNameChange}
            label={"Opponent Name"} variant="outlined" value={this.props.advancedFilters[Constants.FILTER_NAME_OPPONENT]}/>
    }

    getTimeControlFilters(site){
        let firstRow = null, middleRow = null, lastRow = null
        let colWidth = null
        if(site === 'lichess') {
            firstRow = [Constants.TIME_CONTROL_BULLET,
                        Constants.TIME_CONTROL_ULTRA_BULLET]
            middleRow = [Constants.TIME_CONTROL_BLITZ,
                        Constants.TIME_CONTROL_CLASSICAL]
            lastRow = [Constants.TIME_CONTROL_RAPID,
                        Constants.TIME_CONTROL_CORRESPONDENCE]
            colWidth = '4'
                    
        } else {
            firstRow = [Constants.TIME_CONTROL_BULLET,
                        Constants.TIME_CONTROL_BLITZ]
            lastRow = [Constants.TIME_CONTROL_RAPID, 
                        Constants.TIME_CONTROL_DAILY]
            colWidth = '6'
        }
        return <FormControl><FormGroup><Container>
            {this.getTimeControlFilterRow(firstRow,colWidth,'first')}
            {middleRow?this.getTimeControlFilterRow(middleRow,colWidth,'middle'):null}
            {this.getTimeControlFilterRow(lastRow,colWidth,'last')}
          </Container>
        </FormGroup></FormControl>
      
    }

    getTimeControlFilterRow(controls,firstColumnWidth, position){
        let clsName = 'topBottomNegativeMargin'
        if(position === "first") {
            clsName = 'bottomNegativeMargin'
        } else if (position === "last") {
            clsName = 'topNegativeMargin'
        } 
        return <Row className={clsName}>
            {controls.map((control) => 
            <Col sm={firstColumnWidth} key={`ctrl${control}`}>
                
            <FormControlLabel className = "nomargin"
                control={<Checkbox checked={this.props.advancedFilters[control]} color="primary" 
                onChange={this.props.handleTimeControlChange} name={control} />}
                label={Common.TIME_CONTROL_LABELS[control]}
          /></Col>)}</Row>
    }

    subSectionComponent(title, label, changeCallback, children, newBadge) {
        return <div className="pgnloadersection">{title}: <span className="smallText">[<span className="linkStyle" onClick={changeCallback}>change</span>]</span> {newBadge?<Badge className="sourceName" color="info">New!</Badge>:null}
            <div><b>{label}</b></div>{children}
            </div>
    }


    render() {
        return this.getFilters(this.props.site)
    }

}