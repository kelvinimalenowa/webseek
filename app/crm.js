const mongoose = require('mongoose')
const User = require('./models/user')
const Prospect = require('./models/prospect')
const Activity = require('./models/activity')
const Task = require('./models/task')
const dates = require('../config/crm-dates')
const { readContact } = require('../config/contact')
const METHODS = ['email', 'phone', 'meeting', 'other']

function ownerFilter(req) {
    return { prospect: req.params.id, user: req.session.userId }
}

function requestedActivityPage(value) {
    return typeof value === 'string' && /^\d{1,6}$/.test(value) ? Math.max(1,Number(value)) : 1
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

async function renderBusiness(req, res, options = {}) {
    if (!req.session.userId) return res.redirect('/login')
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(404).send('Prospect not found.')
    const prospect = await Prospect.findOne({ _id: req.params.id, user: req.session.userId })
        .select('+desktopAnalysis.screenshot +websiteAudit').lean()
    if (!prospect) return res.status(404).send('Prospect not found.')
    const user = await User.findById(req.session.userId).select('firstName')
    if (!user) return res.redirect('/login')
    try {
        const url = new URL(prospect.website)
        prospect.website = ['http:', 'https:'].includes(url.protocol) ? url.href : null
    } catch { prospect.website = null }

    const filter = ownerFilter(req)
    const [activityCount, openTasks, completedTasks] = await Promise.all([
        Activity.countDocuments(filter),
        Task.find({ ...filter, completedAt: null }).sort({ dueOn: 1, createdAt: 1, _id: 1 }).lean(),
        Task.find({ ...filter, completedAt: { $ne: null } }).sort({ completedAt: -1, _id: -1 }).limit(5).lean()
    ])
    const activityPages = Math.max(1, Math.ceil(activityCount / 20))
    const requestedPage = requestedActivityPage(options.activityPage ?? req.query.activityPage)
    const activityPage = Math.min(activityPages, Math.max(1, requestedPage))
    const activities = await Activity.find(filter).sort({ occurredOn: -1, createdAt: -1, _id: -1 })
        .skip((activityPage - 1) * 20).limit(20).lean()
    const editId = options.activityEditId ?? req.query.editActivity
    let activityEdit = null
    if (editId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(editId)) return res.status(404).send('Activity not found.')
        activityEdit = await Activity.findOne({ ...filter, _id:editId }).lean()
        if (!activityEdit) return res.status(404).send('Activity not found.')
        // A separate editor keeps entered text visible even if changing the
        // date would move the record off the current timeline page.
        if (options.activityEditValues) activityEdit = { ...activityEdit, ...options.activityEditValues }
    }
    const taskEditId = options.taskEditId ?? req.query.editTask
    let taskEdit = null
    if (taskEditId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(taskEditId)) return res.status(404).send('Follow-up not found.')
        taskEdit = await Task.findOne({ ...filter, _id:taskEditId }).lean()
        if (!taskEdit) return res.status(404).send('Follow-up not found.')
        if (options.taskEditValues) taskEdit = { ...taskEdit, ...options.taskEditValues }
    }
    // A normal visit starts on Overview. POST results and validation errors
    // return users to the page containing the relevant form, even without JS.
    const explicitView = ['overview', 'audit', 'crm'].includes(req.query.view)
    let businessView = explicitView ? req.query.view : 'overview'
    if (!explicitView) {
        if (req.query.contactSaved === '1' || req.query.notesSaved === '1' || req.query.activitySaved === '1' || req.query.activityUpdated === '1' || req.query.activityDeleted === '1' || editId !== undefined || req.query.taskSaved === '1' ||
            req.query.taskUpdated === '1' || req.query.taskDeleted === '1' || taskEditId !== undefined || req.query.activityPage) businessView = 'crm'
        else if (req.query.auditNotice || req.query.auditError || req.query.analysisError === '1') businessView = 'audit'
    }
    if (activityEdit || taskEdit || options.contactError || options.activityError || options.activityEditError || options.activityDeleteError || options.taskError || options.taskEditError || options.taskDeleteError) businessView = 'crm'
    const currentDay = dates.today()
    return res.status(options.status || 200).render('business', {
        firstName: user.firstName, prospect, businessView,
        notesSaved: req.query.notesSaved === '1', analysisError: req.query.analysisError === '1',
        auditNotice: typeof req.query.auditNotice === 'string' ? req.query.auditNotice : '',
        auditError: typeof req.query.auditError === 'string' ? req.query.auditError : '',
        formatFindingText: options.formatFindingText,
        crm: {
            contactValues: options.contactValues || prospect.contact || { name:'', role:'', email:'', phone:'' },
            contactError: options.contactError || '', contactSaved: req.query.contactSaved === '1',
            activities, activityCount, activityPage, activityPages, openTasks, openCount: openTasks.length, completedTasks,
            today: currentDay, formatDate: dates.formatDate,
            dueState: date => dates.dueState(date, currentDay),
            activityError: options.activityError || '', taskError: options.taskError || '',
            activityEdit, activityEditError:options.activityEditError || '', activityDeleteError:options.activityDeleteError || '',
            activityUpdated:req.query.activityUpdated === '1', activityDeleted:req.query.activityDeleted === '1',
            taskEdit, taskEditError:options.taskEditError || '', taskDeleteError:options.taskDeleteError || '',
            taskDeleted:req.query.taskDeleted === '1',
            taskErrorId: options.taskErrorId || '',
            activityValues: options.activityValues || { method: 'email', occurredOn: currentDay, summary: '' },
            taskValues: options.taskValues || { title: '', dueOn: currentDay },
            activitySaved: req.query.activitySaved === '1', taskSaved: req.query.taskSaved === '1',
            taskUpdated: req.query.taskUpdated === '1'
        }
    })
}

async function dashboardData(userId) {
    const currentDay = dates.today()
    const filter = { user: userId, completedAt: null }
    const [tasks, overdue, dueToday, upcoming] = await Promise.all([
        Task.find(filter).sort({ dueOn: 1, createdAt: 1, _id: 1 }).limit(8)
            .populate({ path: 'prospect', select: 'name', match: { user: userId } }).lean(),
        Task.countDocuments({ ...filter, dueOn: { $lt: currentDay } }),
        Task.countDocuments({ ...filter, dueOn: currentDay }),
        Task.countDocuments({ ...filter, dueOn: { $gt: currentDay } })
    ])
    return {
        tasks: tasks.filter(task => task.prospect), overdue, dueToday, upcoming,
        total: overdue + dueToday + upcoming,
        formatDate: dates.formatDate, dueState: date => dates.dueState(date, currentDay)
    }
}

function registerRoutes(app, formatFindingText) {
    const render = (req, res, options) => renderBusiness(req, res, { ...options, formatFindingText })
    const text = value => typeof value === 'string' ? value.trim() : ''
    const activityValues = body => ({method:text(body?.method),occurredOn:text(body?.occurredOn),summary:text(body?.summary)})
    const activityValidation = values => {
        if (!METHODS.includes(values.method)) return 'Choose a contact method.'
        if (!dates.isCalendarDate(values.occurredOn) || values.occurredOn > dates.today()) return 'Choose a valid activity date, today or earlier.'
        if (!values.summary || values.summary.length > 2000) return 'Add a summary of 1–2,000 characters.'
        return ''
    }
    const taskValues = body => ({title:text(body?.title),dueOn:text(body?.dueOn)})
    const taskValidation = values => {
        if (!values.title || values.title.length > 200) return 'Add a follow-up description of 1–200 characters.'
        if (!dates.isCalendarDate(values.dueOn)) return 'Choose a valid follow-up date.'
        return ''
    }

    app.post('/prospects/:id/contact', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const { values, error } = readContact(req.body)
            if (error) return await render(req, res, { status:400, contactError:error, contactValues:values })
            try {
                const prospect = await Prospect.findOneAndUpdate(
                    { _id:req.params.id, user:req.session.userId },
                    { $set:{ contact:values } },
                    { returnDocument:'after', runValidators:true }
                )
                if (!prospect) return res.status(404).send('Prospect not found.')
            } catch {
                return await render(req, res, { status:500, contactError:'Unable to save contact details. Please try again.', contactValues:values })
            }
            return res.redirect(303, `/prospects/${req.params.id}?view=crm&contactSaved=1#contact-heading`)
        } catch { return res.status(500).send('Unable to save contact details. Please try again.') }
    })

    app.post('/prospects/:id/activities', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const values = activityValues(req.body)
            const error = activityValidation(values)
            if (error) return await render(req, res, { status: 400, activityError: error, activityValues: values })
            try {
                await Activity.create({ ...ownerFilter(req), ...values })
            } catch {
                return await render(req, res, { status: 500, activityError: 'Unable to save this activity. Please try again.', activityValues: values })
            }
            return res.redirect(303, `/prospects/${req.params.id}?activitySaved=1#activity-heading`)
        } catch { return res.status(500).send('Unable to save this activity. Please try again.') }
    })

    app.post('/prospects/:id/activities/:activityId/edit', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.activityId)) return res.status(404).send('Activity not found.')
            const filter = { ...ownerFilter(req), _id:req.params.activityId }
            if (!await Activity.exists(filter)) return res.status(404).send('Activity not found.')
            const values = activityValues(req.body)
            const page = String(requestedActivityPage(req.body?.activityPage))
            const error = activityValidation(values)
            const retry = (status,message) => render(req,res,{status,activityPage:page,activityEditId:req.params.activityId,
                activityEditError:message,activityEditValues:values})
            if (error) return await retry(400,error)
            try {
                const updated = await Activity.findOneAndUpdate(filter,{$set:values},{returnDocument:'after',runValidators:true})
                if (!updated) return res.status(404).send('Activity not found.')
            } catch { return await retry(500,'Unable to update this activity. Please try again.') }
            return res.redirect(303,`/prospects/${req.params.id}?view=crm&activityPage=${page}&activityUpdated=1#activity-heading`)
        } catch { return res.status(500).send('Unable to update this activity. Please try again.') }
    })

    app.post('/prospects/:id/activities/:activityId/delete', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.activityId)) return res.status(404).send('Activity not found.')
            const page = String(requestedActivityPage(req.body?.activityPage))
            try {
                const removed = await Activity.findOneAndDelete({ ...ownerFilter(req), _id:req.params.activityId })
                if (!removed) return res.status(404).send('Activity not found.')
            } catch {
                return await render(req,res,{status:500,activityPage:page,activityDeleteError:'Unable to delete this activity. Please try again.'})
            }
            return res.redirect(303,`/prospects/${req.params.id}?view=crm&activityPage=${page}&activityDeleted=1#activity-heading`)
        } catch { return res.status(500).send('Unable to delete this activity. Please try again.') }
    })

    app.post('/prospects/:id/tasks', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            const values = taskValues(req.body)
            const error = taskValidation(values)
            if (error) return await render(req, res, { status: 400, taskError: error, taskValues: values })
            try {
                await Task.create({ ...ownerFilter(req), ...values })
            } catch {
                return await render(req, res, { status: 500, taskError: 'Unable to schedule this follow-up. Please try again.', taskValues: values })
            }
            return res.redirect(303, `/prospects/${req.params.id}?taskSaved=1#follow-ups-heading`)
        } catch { return res.status(500).send('Unable to schedule this follow-up. Please try again.') }
    })

    app.post('/prospects/:id/tasks/:taskId/edit', async (req, res) => {
        try {
            if (!await ownedProspect(req,res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const filter = { ...ownerFilter(req), _id:req.params.taskId }
            if (!await Task.exists(filter)) return res.status(404).send('Follow-up not found.')
            const values = taskValues(req.body)
            const page = String(requestedActivityPage(req.body?.activityPage))
            const retry = (status,message) => render(req,res,{status,activityPage:page,taskEditId:req.params.taskId,
                taskEditError:message,taskEditValues:values})
            const error = taskValidation(values)
            if (error) return await retry(400,error)
            try {
                const updated = await Task.findOneAndUpdate(filter,{$set:values},{returnDocument:'after',runValidators:true})
                if (!updated) return res.status(404).send('Follow-up not found.')
            } catch { return await retry(500,'Unable to update this follow-up. Please try again.') }
            return res.redirect(303,`/prospects/${req.params.id}?view=crm&activityPage=${page}&taskUpdated=1#follow-ups-heading`)
        } catch { return res.status(500).send('Unable to update this follow-up. Please try again.') }
    })

    app.post('/prospects/:id/tasks/:taskId/delete', async (req, res) => {
        try {
            if (!await ownedProspect(req,res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const page = String(requestedActivityPage(req.body?.activityPage))
            try {
                const removed = await Task.findOneAndDelete({ ...ownerFilter(req), _id:req.params.taskId })
                if (!removed) return res.status(404).send('Follow-up not found.')
            } catch {
                return await render(req,res,{status:500,activityPage:page,taskDeleteError:'Unable to delete this follow-up. Please try again.'})
            }
            return res.redirect(303,`/prospects/${req.params.id}?view=crm&activityPage=${page}&taskDeleted=1#follow-ups-heading`)
        } catch { return res.status(500).send('Unable to delete this follow-up. Please try again.') }
    })

    // Kept for existing links; the new editor handles both title and date.
    app.post('/prospects/:id/tasks/:taskId/reschedule', async (req, res) => {
        try {
            if (!await ownedProspect(req, res)) return
            if (!mongoose.isObjectIdOrHexString(req.params.taskId)) return res.status(404).send('Follow-up not found.')
            const filter = { ...ownerFilter(req), _id: req.params.taskId, completedAt: null }
            if (!await Task.exists(filter)) return res.status(404).send('Follow-up not found.')
            const dueOn = text(req.body?.dueOn)
            if (!dates.isCalendarDate(dueOn)) {
                return await render(req, res, { status: 400, taskError: 'Choose a valid date for the follow-up.', taskErrorId: req.params.taskId })
            }
            const task = await Task.findOneAndUpdate(filter, { $set: { dueOn } }, { returnDocument: 'after', runValidators: true })
            if (!task) return res.status(404).send('Follow-up not found.')
            return res.redirect(303, `/prospects/${req.params.id}?taskUpdated=1#follow-ups-heading`)
        } catch { return res.status(500).send('Unable to reschedule this follow-up. Please try again.') }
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
                    : `/prospects/${req.params.id}?view=crm&activityPage=${requestedActivityPage(req.body?.activityPage)}&taskUpdated=1#follow-ups-heading`
                return res.redirect(303, destination)
            } catch { return res.status(500).send('Unable to update this follow-up. Please try again.') }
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

module.exports = { registerRoutes, renderBusiness, dashboardData, deleteProspect }
