// Calendar dates stay YYYY-MM-DD strings, avoiding UTC/browser day shifts.
function isCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const date = new Date(`${value}T12:00:00.000Z`)
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function today(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now)
    const value = type => parts.find(part => part.type === type).value
    return `${value('year')}-${value('month')}-${value('day')}`
}

function formatDate(value) {
    if (!isCalendarDate(value)) return 'Date not recorded'
    return new Date(`${value}T12:00:00.000Z`).toLocaleDateString('en-US', {
        timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric'
    })
}

function dueState(dueOn, currentDay = today()) {
    return dueOn < currentDay ? 'overdue' : dueOn === currentDay ? 'today' : 'upcoming'
}

module.exports = { isCalendarDate, today, formatDate, dueState }

// Whole calendar days from `from` to `to` (both YYYY-MM-DD).
function daysBetween(from, to) {
    if (!isCalendarDate(from) || !isCalendarDate(to)) return null
    return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000)
}

module.exports.daysBetween = daysBetween

function addDays(value, days) {
    if (!isCalendarDate(value)) return null
    return new Date(Date.parse(`${value}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}

// "Wednesday, December 2"
function longDate(value) {
    if (!isCalendarDate(value)) return ''
    return new Date(`${value}T12:00:00.000Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })
}

module.exports.addDays = addDays
module.exports.longDate = longDate
