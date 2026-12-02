const mongoose = require('mongoose')
const User = require('./models/user')
const Prospect = require('./models/prospect')
const Activity = require('./models/activity')
const Task = require('./models/task')
const dates = require('../config/crm-dates')
const { readContact } = require('../config/contact')
const outreach = require('../config/outreach')
const money = require('../config/money')

const STAGES = ['new', 'contacted', 'interested', 'won', 'lost']
const CONTACT_METHODS = ['email', 'phone', 'meeting', 'other']
// What a person can write. `stage` entries are only created by changeStage.
const ENTRY_METHODS = ['note', 'email', 'phone', 'meeting', 'other']
const FEED_STEP = 20, FEED_MAX = 1000
const OUTREACH_FOLLOW_UP_DAYS = 4
const NOTICES = {
    saved: 'Saved.', updated: 'Entry updated.', deleted: 'Entry deleted.',
    taskUpdated: 'Follow-up updated.', taskDeleted: 'Follow-up deleted.',
    contactSaved: 'Contact saved.', stageSaved: 'Stage updated.', outreachLogged: 'Outreach logged.'
}

class Conflict extends Error {}

function ownerFilter(req) {
    return { prospect: req.params.id, user: req.session.userId }
}

// "Show older" raises the feed size in steps of 20.
function requestedShow(value) {
    const number = typeof value === 'string' && /^\d{1,4}$/.test(value) ? Number(value) : FEED_STEP
    return Math.min(FEED_MAX, Math.max(FEED_STEP, Math.ceil(number / FEED_STEP) * FEED_STEP))
}

async function inTransaction(work) {
    const session = await mongoose.startSession()
    try {
        let result
        await session.withTransaction(async () => { result = await work(session) })
        return result
    } finally { await session.endSession() }
}

// Recalculated rather than incremented, so edits and deletes stay correct.
async function refreshLastContact(prospectId, userId, session) {
    const latest = await Activity.findOne({ prospect: prospectId, user: userId, method: { $in: CONTACT_METHODS } })
        .sort({ occurredOn: -1 }).select('occurredOn').session(session).lean()
    await Prospect.updateOne({ _id: prospectId, user: userId },
        { $set: { lastContactOn: latest?.occurredOn || null } }, { session })
}

// The status filter means a double submit or a second tab can't log the
// same change twice: the second write matches nothing and rolls back.
async function changeStage(session, { prospectId, userId, from, to }) {
    if (from === to) return false
    const status = from === 'new' ? { $in: ['new', null] } : from
    const result = await Prospect.updateOne({ _id: prospectId, user: userId, status }, { $set: { status: to } }, { session })
    if (!result.modifiedCount) throw new Conflict('Stage changed somewhere else.')
    await Activity.create([{ user: userId, prospect: prospectId, method: 'stage', occurredOn: dates.today(), fromStage: from, toStage: to }], { session })
    return true
}

// Moves the legacy notes string into one "note" entry dated the day the
// prospect was saved. Safe to repeat: a migrated prospect has no notes field.
async function migrateProspectNotes(prospectId, userId) {
    const prospect = await Prospect.findOne({ _id: prospectId, user: userId, notes: { $exists: true } })
        .select('+notes createdAt').lean()
    if (!prospect) return false
    const text = typeof prospect.notes === 'string' ? prospect.notes.trim() : ''
    const savedOn = prospect.createdAt ? new Date(prospect.createdAt) : new Date()
    try {
        await inTransaction(async session => {
            if (text) await Activity.create([{ user: userId, prospect: prospectId, method: 'note', summary: text,
                occurredOn: dates.today(Number.isFinite(savedOn.getTime()) ? savedOn : new Date()), importedFrom: 'notes' }], { session })
            const result = await Prospect.updateOne({ _id: prospectId, user: userId, notes: { $exists: true } }, { $unset: { notes: 1 } }, { session })
            if (!result.modifiedCount) throw new Conflict('Already migrated.')
        })
    } catch (error) {
        if (error instanceof Conflict) return false
        throw error
    }
    return Boolean(text)
}

async function ownedProspect(req, res) {
    if (!req.session.userId) { res.redirect('/login'); return null }
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        res.status(404).send('Prospect not found.'); return null
    }
    const prospect = await Prospect.findOne({ _id: req.params.id, user: req.session.userId }).lean()
    if (!prospect) res.status(404).send('Prospect not found.')
    return prospect
}

function feedTime(value) {
    const time = value ? new Date(value).getTime() : 0
    return Number.isFinite(time) ? time : 0
}

// One chronological list. Completed follow-ups and the audit are read from
// their own records, so reopening a follow-up or re-running an audit can't
// leave a stale copy in the timeline.
function buildFeed({ activities, completedTasks, audit, show }) {
    const items = [
        ...activities.map(record => ({ kind: record.method === 'stage' ? 'stage' : 'entry', day: record.occurredOn, at: record.createdAt, record })),
        ...completedTasks.map(record => ({ kind: 'task', day: dates.today(new Date(record.completedAt)), at: record.completedAt, record }))
    ]
    if (audit?.generatedAt) items.push({ kind: 'audit', day: dates.today(new Date(audit.generatedAt)), at: audit.generatedAt, record: audit })
    return items.sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : feedTime(b.at) - feedTime(a.at)).slice(0, show)
}

function businessView(req, options) {
    if (options.forceView) return options.forceView
    if (['overview', 'timeline', 'audit'].includes(req.query.view)) return req.query.view
    if (req.query.view === 'crm') return 'timeline'
    if (req.query.auditNotice || req.query.auditError || req.query.analysisError === '1') return 'audit'
    // Opening an editor or "Show older" belongs to the timeline.
    if (req.query.editActivity !== undefined || req.query.editTask !== undefined || req.query.show) return 'timeline'
    return 'overview'
}

async function renderBusiness(req, res, options = {}) {
    if (!req.session.userId) return res.redirect('/login')
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(404).send('Prospect not found.')
    // Unmigrated notes are moved on first view. A failure leaves them intact.
    try { await migrateProspectNotes(req.params.id, req.session.userId) } catch {}
    const prospect = await Prospect.findOne({ _id: req.params.id, user: req.session.userId })
        .select('+desktopAnalysis.screenshot +websiteAudit').lean()
    if (!prospect) return res.status(404).send('Prospect not found.')
    const user = await User.findById(req.session.userId).select('firstName lastName')
    if (!user) return res.redirect('/login')
    try {
        const url = new URL(prospect.website)
        prospect.website = ['http:', 'https:'].includes(url.protocol) ? url.href : null
    } catch { prospect.website = null }

    const filter = ownerFilter(req)
    const show = requestedShow(options.show ?? req.query.show)
    const [activityCount, completedCount, activities, completedTasks, openTasks] = await Promise.all([
        Activity.countDocuments(filter),
        Task.countDocuments({ ...filter, completedAt: { $ne: null } }),
        Activity.find(filter).sort({ occurredOn: -1, createdAt: -1, _id: -1 }).limit(show).lean(),
        Task.find({ ...filter, completedAt: { $ne: null } }).sort({ completedAt: -1, _id: -1 }).limit(show).lean(),
        Task.find({ ...filter, completedAt: null }).sort({ dueOn: 1, createdAt: 1, _id: 1 }).lean()
    ])
    const audit = prospect.websiteAudit?.generatedAt ? prospect.websiteAudit : null
    const feed = buildFeed({ activities, completedTasks, audit, show })
    const feedTotal = activityCount + completedCount + (audit ? 1 : 0)

    const editId = options.activityEditId ?? req.query.editActivity
    let activityEdit = null
    if (editId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(editId)) return res.status(404).send('Activity not found.')
        activityEdit = await Activity.findOne({ ...filter, _id: editId, method: { $ne: 'stage' } }).lean()
        if (!activityEdit) return res.status(404).send('Activity not found.')
        if (options.activityEditValues) activityEdit = { ...activityEdit, ...options.activityEditValues }
    }
    const taskEditId = options.taskEditId ?? req.query.editTask
    let taskEdit = null
    if (taskEditId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(taskEditId)) return res.status(404).send('Follow-up not found.')
        taskEdit = await Task.findOne({ ...filter, _id: taskEditId }).lean()
        if (!taskEdit) return res.status(404).send('Follow-up not found.')
        if (options.taskEditValues) taskEdit = { ...taskEdit, ...options.taskEditValues }
    }

    const currentDay = dates.today()
    const stage = STAGES.includes(prospect.status) ? prospect.status : 'new'
    let draft = null
    if (req.query.draft === '1' || options.draftValues) {
        const built = outreach.buildOutreachDraft({ prospect, sender: { firstName: user.firstName, lastName: user.lastName } })
        const values = options.draftValues || {
            subject: built.subject, body: built.body, logFollowUp: true,
            followUpDueOn: dates.addDays(currentDay, OUTREACH_FOLLOW_UP_DAYS), stage: stage === 'new' ? 'contacted' : ''
        }
        draft = { ...built, values, error: options.draftError || '',
            mailto: outreach.mailtoHref({ to: built.to, subject: values.subject, body: values.body }) }
    }
    return res.status(options.status || 200).render('business', {
        firstName: user.firstName, prospect, businessView: draft ? 'timeline' : businessView(req, options),
        analysisError: req.query.analysisError === '1',
        auditNotice: typeof req.query.auditNotice === 'string' ? req.query.auditNotice : '',
        auditError: typeof req.query.auditError === 'string' ? req.query.auditError : '',
        formatFindingText: options.formatFindingText,
        crm: {
            stages: STAGES, stage, entryMethods: ENTRY_METHODS, draft,
            formatMoney: money.formatMoney, valueError: options.valueError || '',
            valueInput: options.valueInput ?? (typeof prospect.estimatedValue === 'number' ? String(prospect.estimatedValue) : ''),
            contactValues: options.contactValues || prospect.contact || { name: '', role: '', email: '', phone: '' },
            contactError: options.contactError || '',
            notice: NOTICES[req.query.notice] || '',
            feed, feedTotal, show, hasMore: feedTotal > show, nextShow: Math.min(FEED_MAX, show + FEED_STEP),
            openTasks, openCount: openTasks.length, nextTask: openTasks[0] || null,
            lastContactOn: prospect.lastContactOn || null,
            daysSinceContact: prospect.lastContactOn ? dates.daysBetween(prospect.lastContactOn, currentDay) : null,
            today: currentDay, formatDate: dates.formatDate,
            dueState: date => dates.dueState(date, currentDay),
            entryError: options.entryError || '',
            entryValues: options.entryValues || { method: 'note', occurredOn: currentDay, summary: '', followUpTitle: '', followUpDueOn: '', stage: '' },
            activityEdit, activityEditError: options.activityEditError || '', deleteError: options.deleteError || '',
            taskEdit, taskEditError: options.taskEditError || '', taskError: options.taskError || '', taskErrorId: options.taskErrorId || ''
        }
    })
}

const QUIET_DAYS = 14
const ACTIVE_STAGES = ['new', 'contacted', 'interested']

// The Today dashboard: what's due, what's coming this week, which active
// prospects are going quiet, and a one-line pipeline count.
async function todayData(userId) {
    const today = dates.today()
    const weekEnd = dates.addDays(today, 7)
    const [prospects, openTasks] = await Promise.all([
        Prospect.find({ user: userId }).select('name status lastContactOn estimatedValue createdAt').lean(),
        Task.find({ user: userId, completedAt: null }).sort({ dueOn: 1, createdAt: 1, _id: 1 }).select('prospect title dueOn').lean()
    ])
    const byId = new Map(prospects.map(prospect => [String(prospect._id), prospect]))
    const counts = Object.fromEntries(STAGES.map(name => [name, 0]))
    const values = Object.fromEntries(STAGES.map(name => [name, 0]))
    for (const prospect of prospects) {
        prospect.stage = STAGES.includes(prospect.status) ? prospect.status : 'new'
        counts[prospect.stage]++
        if (typeof prospect.estimatedValue === 'number') values[prospect.stage] += prospect.estimatedValue
    }
    // Only follow-ups whose prospect belongs to this user are shown.
    const tasks = openTasks.filter(task => byId.has(String(task.prospect)))
        .map(task => ({ ...task, prospect: byId.get(String(task.prospect)) }))
    const scheduled = new Set(tasks.map(task => String(task.prospect._id)))
    const quiet = prospects.filter(prospect => ACTIVE_STAGES.includes(prospect.stage) && !scheduled.has(String(prospect._id)))
        .map(prospect => {
            const savedOn = prospect.createdAt ? dates.today(new Date(prospect.createdAt)) : null
            const since = prospect.lastContactOn || savedOn
            return { ...prospect, days: since ? dates.daysBetween(since, today) : null, neverContacted: !prospect.lastContactOn }
        })
        .filter(prospect => prospect.days !== null && prospect.days >= QUIET_DAYS)
        .sort((a, b) => b.days - a.days)
    return {
        due: tasks.filter(task => task.dueOn <= today),
        upcoming: tasks.filter(task => task.dueOn > today && task.dueOn <= weekEnd),
        quiet, quietDays: QUIET_DAYS, counts, total: prospects.length, stages: STAGES,
        values, openValue: ACTIVE_STAGES.reduce((sum, name) => sum + values[name], 0), wonValue: values.won,
        formatMoney: money.formatMoney,
        today, todayLabel: dates.longDate(today),
        formatDate: dates.formatDate, dueState: date => dates.dueState(date, today)
    }
}

// The prospects list: one row per prospect with stage, last contact, the
// earliest open follow-up and the mobile speed score. Counts feed the filters.
async function prospectsData(userId, stage = '') {
    const all = await Prospect.find({ user: userId })
        .select('name industry location status lastContactOn estimatedValue mobileAnalysis.performance createdAt')
        .sort({ createdAt: -1, _id: -1 }).lean()
    const counts = Object.fromEntries(STAGES.map(name => [name, 0]))
    for (const prospect of all) {
        prospect.stage = STAGES.includes(prospect.status) ? prospect.status : 'new'
        counts[prospect.stage]++
    }
    const rows = stage ? all.filter(prospect => prospect.stage === stage) : all
    const tasks = rows.length ? await Task.find({ user: userId, completedAt: null, prospect: { $in: rows.map(row => row._id) } })
        .sort({ dueOn: 1, createdAt: 1, _id: 1 }).select('prospect title dueOn').lean() : []
    const nextByProspect = new Map()
    for (const task of tasks) if (!nextByProspect.has(String(task.prospect))) nextByProspect.set(String(task.prospect), task)
    const today = dates.today()
    for (const row of rows) {
        row.nextTask = nextByProspect.get(String(row._id)) || null
        row.daysSinceContact = row.lastContactOn ? dates.daysBetween(row.lastContactOn, today) : null
    }
    // Most urgent next step first. Rows without one keep newest-saved order.
    rows.sort((a, b) => {
        if (a.nextTask && b.nextTask) return a.nextTask.dueOn < b.nextTask.dueOn ? -1 : a.nextTask.dueOn > b.nextTask.dueOn ? 1 : 0
        return a.nextTask ? -1 : b.nextTask ? 1 : 0
    })
    return {
        prospects: rows, counts, total: all.length, selectedStage: stage, stages: STAGES,
        formatMoney: money.formatMoney, formatDate: dates.formatDate, dueState: date => dates.dueState(date, today)
    }
}

function registerRoutes(app, formatFindingText) {
    const render = (req, res, options) => renderBusiness(req, res, { ...options, formatFindingText })
    const text = value => typeof value === 'string' ? value.trim() : ''
    const timeline = (req, params, hash = 'timeline-heading') =>
        `/prospects/${req.params.id}?${new URLSearchParams({ view: 'timeline', ...params })}#${hash}`
    const showParam = body => String(requestedShow(body?.show))

    const entryValues = body => ({
        method: text(body?.method), occurredOn: text(body?.occurredOn), summary: text(body?.summary),
        followUpTitle: text(body?.followUpTitle), followUpDueOn: text(body?.followUpDueOn), stage: text(body?.stage)
    })
    const entryValidation = values => {
        if (!ENTRY_METHODS.includes(values.method)) return 'Choose an entry type.'
        if (!dates.isCalendarDate(values.occurredOn) || values.occurredOn > dates.today()) return 'Choose a date, today or earlier.'
        if (!values.summary || values.summary.length > 5000) return 'Write 1 to 5,000 characters.'
        return ''
    }
    const followUpValidation = values => {
        if (!values.title || values.title.length > 200) return 'Give the follow-up a title, up to 200 characters.'
        if (!dates.isCalendarDate(values.dueOn)) return 'Choose a follow-up date.'
        return ''
    }
    const taskValues = body => ({ title: text(body?.title), dueOn: text(body?.dueOn) })

    app.post('/prospects/:id/contact', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const { values, error } = readContact(req.body)
            if (error) return await render(req, res, { status: 400, contactError: error, contactValues: values })
            try {
                const prospect = await Prospect.findOneAndUpdate(
                    { _id: req.params.id, user: req.session.userId },
                    { $set: { contact: values } },
                    { returnDocument: 'after', runValidators: true }
                )
                if (!prospect) return res.status(404).send('Prospect not found.')
            } catch {
                return await render(req, res, { status: 500, contactError: 'Couldn\'t save the contact. Try again.', contactValues: values })
            }
            return res.redirect(303, timeline(req, { notice: 'contactSaved' }, 'summary-contact'))
        } catch { return res.status(500).send('Couldn\'t save the contact. Try again.') }
    })

    // Estimated value, edited from the summary band. Empty clears it.
    app.post('/prospects/:id/value', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const view = ['overview', 'timeline', 'audit'].includes(req.body?.view) ? req.body.view : 'overview'
            const { value, error } = money.parseMoney(req.body?.estimatedValue)
            if (error) return await render(req, res, { status: 400, valueError: error, valueInput: text(req.body?.estimatedValue), forceView: view })
            const prospect = await Prospect.findOneAndUpdate({ _id: req.params.id, user: req.session.userId },
                { $set: { estimatedValue: value } }, { returnDocument: 'after', runValidators: true })
            if (!prospect) return res.status(404).send('Prospect not found.')
            return res.redirect(303, `/prospects/${req.params.id}?view=${view}#summary-value`)
        } catch { return res.status(500).send('Couldn\'t save the value. Try again.') }
    })

    // The stage control in the summary band. Submitting the current stage is a no-op.
    app.post('/prospects/:id/status', async (req, res) => {
        try {
            const prospect = await ownedProspect(req, res)
            if (!prospect) return
            const to = req.body?.status
            if (!STAGES.includes(to)) return res.status(400).send('Choose a valid stage.')
            const from = STAGES.includes(prospect.status) ? prospect.status : 'new'
            let changed = false
            try {
                changed = await inTransaction(session => changeStage(session, { prospectId: req.params.id, userId: req.session.userId, from, to }))
            } catch (error) {
                if (!(error instanceof Conflict)) throw error
            }
            return res.redirect(303, timeline(req, changed ? { notice: 'stageSaved' } : {}))
        } catch { return res.status(500).send('Couldn\'t update the stage. Try again.') }
    })

    // One entry, plus an optional follow-up and stage move, saved together
    // or not at all. Used by the composer and by "Log as sent".
    async function saveEntry(req, prospect, { method, occurredOn, summary, followUp, stage }) {
        const ids = { prospectId: req.params.id, userId: req.session.userId }
        const from = STAGES.includes(prospect.status) ? prospect.status : 'new'
        await inTransaction(async session => {
            await Activity.create([{ ...ownerFilter(req), method, occurredOn, summary }], { session })
            if (followUp) await Task.create([{ ...ownerFilter(req), ...followUp }], { session })
            if (stage) await changeStage(session, { ...ids, from, to: stage })
            if (CONTACT_METHODS.includes(method)) await refreshLastContact(ids.prospectId, ids.userId, session)
        })
    }

    // The composer.
    app.post('/prospects/:id/activities', async (req, res) => {
        try {
            const prospect = await ownedProspect(req, res)
            if (!prospect) return
            const values = entryValues(req.body)
            const followUp = { title: values.followUpTitle, dueOn: values.followUpDueOn }
            const wantsFollowUp = Boolean(followUp.title || followUp.dueOn)
            const error = entryValidation(values) ||
                (wantsFollowUp ? followUpValidation(followUp) : '') ||
                (values.stage && !STAGES.includes(values.stage) ? 'Choose a valid stage.' : '')
            const retry = (status, message) => render(req, res, { status, entryError: message, entryValues: values, forceView: 'timeline' })
            if (error) return await retry(400, error)
            try {
                await saveEntry(req, prospect, { method: values.method, occurredOn: values.occurredOn, summary: values.summary,
                    followUp: wantsFollowUp ? followUp : null, stage: values.stage })
            } catch (error) {
                if (error instanceof Conflict) return await retry(409, 'The stage changed in another tab. Check it and save again.')
                return await retry(500, 'Couldn\'t save this entry. Try again.')
            }
            return res.redirect(303, timeline(req, { notice: 'saved' }))
        } catch { return res.status(500).send('Couldn\'t save this entry. Try again.') }
    })

    // "Log as sent" from the outreach draft: records the email in the
    // timeline, with an optional follow-up and stage move.
    app.post('/prospects/:id/outreach', async (req, res) => {
        try {
            const prospect = await ownedProspect(req, res)
            if (!prospect) return
            const values = {
                subject: text(req.body?.subject), body: typeof req.body?.body === 'string' ? req.body.body.replace(/\r\n/g, '\n').trim() : '',
                logFollowUp: req.body?.logFollowUp === 'on', followUpDueOn: text(req.body?.followUpDueOn), stage: text(req.body?.stage)
            }
            const error =
                !values.subject || values.subject.length > 200 || /[\r\n]/.test(values.subject) ? 'Add a subject, up to 200 characters.' :
                !values.body || values.body.length > 4700 ? 'Write a message, up to 4,700 characters.' :
                values.logFollowUp && !dates.isCalendarDate(values.followUpDueOn) ? 'Choose a follow-up date.' :
                values.stage && !STAGES.includes(values.stage) ? 'Choose a valid stage.' : ''
            const retry = (status, message) => render(req, res, { status, draftValues: values, draftError: message })
            if (error) return await retry(400, error)
            try {
                await saveEntry(req, prospect, {
                    method: 'email', occurredOn: dates.today(), summary: `Subject: ${values.subject}\n\n${values.body}`,
                    followUp: values.logFollowUp ? { title: 'Follow up on outreach email', dueOn: values.followUpDueOn } : null,
                    stage: values.stage
                })
            } catch (error) {
                if (error instanceof Conflict) return await retry(409, 'The stage changed in another tab. Check it and log again.')
                return await retry(500, 'Couldn\'t log this email. Try again.')
            }
            return res.redirect(303, timeline(req, { notice: 'outreachLogged' }))
        } catch { return res.status(500).send('Couldn\'t log this email. Try again.') }
    })

    app.post('/prospects/:id/activities/:activityId/edit', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.activityId)) return res.status(404).send('Activity not found.')
            // Stage entries record what happened, so they can be deleted but not rewritten.
            const filter = { ...ownerFilter(req), _id: req.params.activityId, method: { $ne: 'stage' } }
            if (!await Activity.exists(filter)) return res.status(404).send('Activity not found.')
            const values = entryValues(req.body)
            const edit = { method: values.method, occurredOn: values.occurredOn, summary: values.summary }
            const show = showParam(req.body)
            const retry = (status, message) => render(req, res, { status, show, activityEditId: req.params.activityId,
                activityEditError: message, activityEditValues: edit, forceView: 'timeline' })
            const error = entryValidation(values)
            if (error) return await retry(400, error)
            try {
                const updated = await inTransaction(async session => {
                    const row = await Activity.findOneAndUpdate(filter, { $set: edit }, { returnDocument: 'after', runValidators: true, session })
                    if (row) await refreshLastContact(req.params.id, req.session.userId, session)
                    return row
                })
                if (!updated) return res.status(404).send('Activity not found.')
            } catch { return await retry(500, 'Couldn\'t update this entry. Try again.') }
            return res.redirect(303, timeline(req, { show, notice: 'updated' }))
        } catch { return res.status(500).send('Couldn\'t update this entry. Try again.') }
    })

    // Any entry can be deleted, stage changes included. Deleting a stage
    // entry removes the record only; the prospect keeps its current stage.
    app.post('/prospects/:id/activities/:activityId/delete', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.activityId)) return res.status(404).send('Activity not found.')
            const show = showParam(req.body)
            try {
                const removed = await inTransaction(async session => {
                    const row = await Activity.findOneAndDelete({ ...ownerFilter(req), _id: req.params.activityId }, { session })
                    if (row && CONTACT_METHODS.includes(row.method)) await refreshLastContact(req.params.id, req.session.userId, session)
                    return row
                })
                if (!removed) return res.status(404).send('Activity not found.')
            } catch {
                return await render(req, res, { status: 500, show, deleteError: 'Couldn\'t delete this entry. Try again.', forceView: 'timeline' })
            }
            return res.redirect(303, timeline(req, { show, notice: 'deleted' }))
        } catch { return res.status(500).send('Couldn\'t delete this entry. Try again.') }
    })

    // Kept for old links and the no-JS path. The composer creates follow-ups now.
    app.post('/prospects/:id/tasks', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const values = taskValues(req.body)
            const error = followUpValidation(values)
            if (error) return await render(req, res, { status: 400, taskError: error, forceView: 'timeline' })
            try {
                await Task.create({ ...ownerFilter(req), ...values })
            } catch {
                return await render(req, res, { status: 500, taskError: 'Couldn\'t add this follow-up. Try again.', forceView: 'timeline' })
            }
            return res.redirect(303, timeline(req, { notice: 'saved' }))
        } catch { return res.status(500).send('Couldn\'t add this follow-up. Try again.') }
    })

    app.post('/prospects/:id/tasks/:taskId/edit', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const filter = { ...ownerFilter(req), _id: req.params.taskId }
            if (!await Task.exists(filter)) return res.status(404).send('Follow-up not found.')
            const values = taskValues(req.body)
            const show = showParam(req.body)
            const retry = (status, message) => render(req, res, { status, show, taskEditId: req.params.taskId,
                taskEditError: message, taskEditValues: values, forceView: 'timeline' })
            const error = followUpValidation(values)
            if (error) return await retry(400, error)
            try {
                const updated = await Task.findOneAndUpdate(filter, { $set: values }, { returnDocument: 'after', runValidators: true })
                if (!updated) return res.status(404).send('Follow-up not found.')
            } catch { return await retry(500, 'Couldn\'t update this follow-up. Try again.') }
            return res.redirect(303, timeline(req, { show, notice: 'taskUpdated' }))
        } catch { return res.status(500).send('Couldn\'t update this follow-up. Try again.') }
    })

    app.post('/prospects/:id/tasks/:taskId/delete', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const show = showParam(req.body)
            try {
                const removed = await inTransaction(session => Task.findOneAndDelete({ ...ownerFilter(req), _id: req.params.taskId }, { session }))
                if (!removed) return res.status(404).send('Follow-up not found.')
            } catch {
                return await render(req, res, { status: 500, show, deleteError: 'Couldn\'t delete this follow-up. Try again.', forceView: 'timeline' })
            }
            return res.redirect(303, timeline(req, { show, notice: 'taskDeleted' }))
        } catch { return res.status(500).send('Couldn\'t delete this follow-up. Try again.') }
    })

    // Kept for existing links; the editor handles both title and date.
    app.post('/prospects/:id/tasks/:taskId/reschedule', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const filter = { ...ownerFilter(req), _id: req.params.taskId, completedAt: null }
            if (!await Task.exists(filter)) return res.status(404).send('Follow-up not found.')
            const dueOn = text(req.body?.dueOn)
            if (!dates.isCalendarDate(dueOn)) {
                return await render(req, res, { status: 400, taskError: 'Choose a follow-up date.', taskErrorId: req.params.taskId, forceView: 'timeline' })
            }
            const task = await Task.findOneAndUpdate(filter, { $set: { dueOn } }, { returnDocument: 'after', runValidators: true })
            if (!task) return res.status(404).send('Follow-up not found.')
            return res.redirect(303, timeline(req, { notice: 'taskUpdated' }))
        } catch { return res.status(500).send('Couldn\'t reschedule this follow-up. Try again.') }
    })

    for (const action of ['complete', 'reopen']) {
        app.post(`/prospects/:id/tasks/:taskId/${action}`, async (req, res) => {
            try {
                if (!await ownedProspect(req, res)) return
                if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
                const filter = { ...ownerFilter(req), _id: req.params.taskId }
                const task = await Task.findOneAndUpdate(
                    { ...filter, completedAt: action === 'complete' ? null : { $ne: null } },
                    { $set: { completedAt: action === 'complete' ? new Date() : null } },
                    { returnDocument: 'after', runValidators: true }
                )
                // Repeat clicks are harmless and don't overwrite the completion date.
                if (!task && !await Task.exists(filter)) return res.status(404).send('Follow-up not found.')
                const destination = req.body?.returnTo === 'dashboard'
                    ? '/dashboard#follow-ups-heading'
                    : timeline(req, { show: showParam(req.body), notice: 'taskUpdated' })
                return res.redirect(303, destination)
            } catch { return res.status(500).send('Couldn\'t update this follow-up. Try again.') }
        })
    }
}

async function deleteProspect(prospectId, userId) {
    const session = await mongoose.startSession()
    let deleted = false
    try {
        // The prospect and its CRM records are removed together, or rolled back.
        await session.withTransaction(async () => {
            deleted = false
            const prospect = await Prospect.findOneAndDelete({ _id: prospectId, user: userId }, { session })
            if (!prospect) return
            await Activity.deleteMany({ prospect: prospectId, user: userId }, { session })
            await Task.deleteMany({ prospect: prospectId, user: userId }, { session })
            deleted = true
        })
        return deleted
    } finally { await session.endSession() }
}

module.exports = {
    registerRoutes, renderBusiness, todayData, prospectsData, deleteProspect,
    migrateProspectNotes, refreshLastContact, changeStage, inTransaction, buildFeed, STAGES
}
