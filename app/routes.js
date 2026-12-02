const bcrypt = require('bcrypt')
const User = require('./models/user')
const Prospect = require('./models/prospect')
const searchBusinesses = require('../config/places')
const mongoose = require('mongoose')
const audits = require('./audits')
const MarkdownIt = require('markdown-it')
const crm = require('./crm')

// converting improvement recommendations to markdown
const findingMarkdown = new MarkdownIt({
    html: false,
    linkify: false
}).disable('image')

function formatFindingText(value) {
    return findingMarkdown.renderInline(
        typeof value === 'string' ? value : ''
    )
}

// business directory website pull
function getWebsiteUrl(value) {
    try {
        const url = new URL(value)

        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return null
        }

        return url.href
    } catch {
        return null
    }
}

// Render both authentication options on the welcome page.
function renderWelcome(res, options = {}) {
    return res.status(options.status || 200).render('welcome', {
        activeAuth: options.activeAuth === 'signup' ? 'signup' : 'login',
        authError: options.error || '',
        accountCreated: options.accountCreated === true,
        formValues: {
            firstName: typeof options.values?.firstName === 'string' ? options.values.firstName.trim() : '',
            lastName: typeof options.values?.lastName === 'string' ? options.values.lastName.trim() : '',
            email: typeof options.values?.email === 'string' ? options.values.email.trim() : ''
        }
    })
}

module.exports = function (app) {
    crm.registerRoutes(app, formatFindingText)
    audits.registerRoutes(app)

    app.get('/', (req, res) => {
        return renderWelcome(res, {
            activeAuth: req.query.auth,
            accountCreated: req.query.created === '1'
        })
    })

    //logging in
    app.get('/login', (req, res) => {
        return res.redirect('/?auth=login#account')
    })

    //authenticating user login
    app.post('/login', async (req, res) => {
        const { email, password } = req.body || {}
        const fail = (status, error) => renderWelcome(res, {
            status: status, activeAuth: 'login', error: error, values: { email: email }
        })

        if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
            return fail(400, 'Please enter your email and password.')
        }

        try {
            const user = await User.findOne({
                email: email.trim().toLowerCase()
            })

            if (!user) {
                return fail(401, 'Incorrect email or password.')
            }

            const passwordMatches = await bcrypt.compare(password, user.password)

            if (!passwordMatches) {
                return fail(401, 'Incorrect email or password.')
            }

            req.session.regenerate(err => {
                if (err) {
                    return fail(500, 'Unable to log in. Please try again.')
                }

                req.session.userId = user._id.toString()

                req.session.save(err => {
                    if (err) {
                        return fail(500, 'Unable to log in. Please try again.')
                    }

                    return res.redirect('/dashboard')
                })
            })
        } catch (err) {
            return fail(500, 'Unable to log in. Please try again.')
        }
    })

    //logging out
    app.post('/logout', (req, res) => {
        req.session.destroy(err => {
            if (err) {
                return res.status(500).send('Unable to log out. Please try again.')
            }

            res.clearCookie('connect.sid', { path: '/' })
            return res.redirect('/login')
        })
    })

    app.get('/signup', (req, res) => {
        return res.redirect('/?auth=signup#account')
    })

    //displaying dashboard, loads users name and contact counts
    app.get('/dashboard', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        try {
            const user = await User.findById(req.session.userId)
                .select('firstName')

            if (!user) {
                return res.redirect('/login')
            }

            const prospects = await Prospect.find({
                user: req.session.userId
            })
                .select('name industry location website status createdAt')
                .sort({ createdAt: -1, _id: -1 })
                .lean()

            const statusCounts = {
                new: 0,
                contacted: 0,
                interested: 0,
                won: 0,
                lost: 0
            }

            const pipelineGroups = { new: [], contacted: [], interested: [], won: [], lost: [] }

            prospects.forEach(prospect => {
                const status = prospect.status || 'new'

                if (Object.hasOwn(statusCounts, status)) {
                    statusCounts[status] += 1
                    pipelineGroups[status].push(prospect)
                }
            })

            const dashboardView = ['pipeline', 'recent', 'closed'].includes(req.query.view)
                ? req.query.view
                : 'pipeline'

            const followups = await crm.dashboardData(req.session.userId)

            res.render('dashboard', {
                followups: followups,
                dashboardView: dashboardView,
                pipelineGroups: pipelineGroups,
                firstName: user.firstName,
                totalProspects: prospects.length,
                statusCounts: statusCounts,
                recentProspects: prospects.slice(0, 3)
            })

        } catch (err) {
            return res.status(500).send('Unable to load your dashboard.')
        }
    })

    // discover page
    app.get('/discover', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        try {
            const user = await User.findById(req.session.userId)
                .select('firstName')

            if (!user) {
                return res.redirect('/login')
            }

            const location = typeof req.query.location === 'string'
                ? req.query.location.trim()
                : ''

            const industry = typeof req.query.industry === 'string'
                ? req.query.industry.trim()
                : ''

            const hasSearched = location !== ''
            let businesses = []
            let error = ''

            if (hasSearched) {
                try {
                    const places = await searchBusinesses(location, industry)

                    businesses = places.map(place => ({
                        sourceId: typeof place.place_id === 'string' ? place.place_id : null,
                        name: place.title || 'Unnamed business',
                        industry: place.type || 'Category not listed',
                        location: place.address || 'Address not listed',
                        website: getWebsiteUrl(place.website)
                    }))

                    req.session.discoverResults = businesses
                } catch (err) {
                    error = 'Business search could not be completed. Please try again.'
                    res.status(502)
                }
            }

            return res.render('discover', {
                firstName: user.firstName,
                businesses: businesses,
                location: location,
                industry: industry,
                hasSearched: hasSearched,
                error: error
            })
        } catch (err) {
            return res.status(500).send('Unable to load Discover. Please try again.')
        }
    })


    // loading and filtering saved prospects
    app.get('/prospects', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        const selectedStatus = typeof req.query.status === 'string'
            ? req.query.status
            : ''

        const allowedStatuses = [
            'new', 'contacted', 'interested', 'won', 'lost'
        ]

        if (selectedStatus && !allowedStatuses.includes(selectedStatus)) {
            return res.status(400).send('Choose a valid prospect status.')
        }

        const filter = {
            user: req.session.userId
        }

        if (selectedStatus === 'new') {
            filter.$or = [
                { status: 'new' },
                { status: { $exists: false } }
            ]
        } else if (selectedStatus) {
            filter.status = selectedStatus
        }

        try {
            const user = await User.findById(req.session.userId)
                .select('firstName')

            if (!user) {
                return res.redirect('/login')
            }

            const prospects = await Prospect.find(filter)
                .sort({ createdAt: -1 })
                .lean()

            prospects.forEach(prospect => {
                prospect.website = getWebsiteUrl(prospect.website)
            })

            res.render('prospects', {
                firstName: user.firstName,
                prospects: prospects,
                selectedStatus: selectedStatus
            })
        } catch (err) {
            return res.status(500).send('Unable to load your prospects.')
        }
    })

    // Business information, analysis, activities, and follow-ups.
    app.get('/prospects/:id', async (req, res) => {
        try {
            return await crm.renderBusiness(req, res, { formatFindingText })
        } catch (err) {
            return res.status(500).send('Unable to load this prospect.')
        }
    })

    // Website report generation is registered in app/audits.js.

    // saving attached notes for businesses
    app.post('/prospects/:id/notes', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        if (!mongoose.isObjectIdOrHexString(req.params.id)) {
            return res.status(404).send('Prospect not found.')
        }

        const notes = req.body?.notes

        if (typeof notes !== 'string' || notes.length > 5000) {
            return res.status(400).send(
                'Notes must be text with no more than 5,000 characters.'
            )
        }

        try {
            const prospect = await Prospect.findOneAndUpdate(
                {
                    _id: req.params.id,
                    user: req.session.userId
                },
                {
                    $set: { notes: notes }
                },
                {
                    returnDocument: 'after',
                    runValidators: true
                }
            )

            if (!prospect) {
                return res.status(404).send('Prospect not found.')
            }

            return res.redirect(
                303,
                `/prospects/${prospect._id}?notesSaved=1#notes-heading`
            )
        } catch (err) {
            return res.status(500).send(
                'Unable to save your notes. Please try again.'
            )
        }
    })

    // updating a prospects status
    app.post('/prospects/:id/status', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        if (!mongoose.isObjectIdOrHexString(req.params.id)) {
            return res.status(404).send('Prospect not found.')
        }

        const status = req.body?.status
        const allowedStatuses = [
            'new', 'contacted', 'interested', 'won', 'lost'
        ]

        if (!allowedStatuses.includes(status)) {
            return res.status(400).send('Choose a valid prospect status.')
        }

        try {
            const prospect = await Prospect.findOneAndUpdate(
                {
                    _id: req.params.id,
                    user: req.session.userId
                },
                {
                    $set: { status: status }
                },
                {
                    returnDocument: 'after',
                    runValidators: true
                }
            )

            if (!prospect) {
                return res.status(404).send('Prospect not found.')
            }

            return res.redirect(
                303,
                `/prospects/${prospect._id}#status-heading`
            )
        } catch (err) {
            return res.status(500).send(
                'Unable to save the status. Please try again.'
            )
        }
    })

    // deleting a saved prospect
    app.post('/prospects/:id/delete', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        if (!mongoose.isObjectIdOrHexString(req.params.id)) {
            return res.status(404).send('Prospect not found.')
        }

        try {
            const deleted = await crm.deleteProspect(req.params.id, req.session.userId)

            if (!deleted) {
                return res.status(404).send('Prospect not found.')
            }

            return res.redirect(303, '/prospects')
        } catch (err) {
            return res.status(500).send(
                'Unable to delete this prospect. Please try again.'
            )
        }
    })

    //saving a prospect from discover page
    app.post('/prospects', async (req, res) => {
        if (!req.session.userId) {
            return res.redirect('/login')
        }

        const sourceId = req.body?.sourceId

        if (typeof sourceId !== 'string' || !sourceId.trim()) {
            return res.status(400).send('Choose a business to save.')
        }

        const results = Array.isArray(req.session.discoverResults)
            ? req.session.discoverResults
            : []

        const business = results.find(item => item.sourceId === sourceId)

        if (!business) {
            return res.status(400).send(
                'This result is no longer available. Run your search again.'
            )
        }

        try {
            await Prospect.init()

            await Prospect.create({
                user: req.session.userId,
                sourceId: business.sourceId,
                name: business.name,
                industry: business.industry,
                location: business.location,
                website: business.website
            })

            return res.redirect(303, '/prospects')
        } catch (err) {
            if (err.code === 11000) {
                return res.status(409).send('This business is already saved.')
            }

            return res.status(500).send(
                'Unable to save this prospect. Please try again.'
            )
        }
    })

    //sending signup data
    app.post('/signup', async (req, res) => {
        const { firstName, lastName, email, password, confirmPassword } = req.body || {}
        const fail = (status, error) => renderWelcome(res, {
            status: status, activeAuth: 'signup', error: error,
            values: { firstName: firstName, lastName: lastName, email: email }
        })
        const fields = [firstName, lastName, email, password, confirmPassword]
        if (fields.some(value => typeof value !== 'string' || !value.trim())) {
            return fail(400, 'Please fill out all fields.')
        }

        if (password !== confirmPassword) {
            return fail(400, 'Passwords do not match.')
        }

        if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
            return fail(400, 'Use at least 8 characters and no more than 72 bytes for your password.')
        }

        const normalizedEmail = email.trim().toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return fail(400, 'Please enter a valid email address.')
        }

        try {
            const existingUser = await User.findOne({
                email: normalizedEmail
            })

            if (existingUser) {
                return fail(409, 'An account with this email already exists.')
            }

            const hashedPassword = await bcrypt.hash(password, 12)
            await User.create({
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                email: normalizedEmail,
                password: hashedPassword
            })

            return res.redirect(303, '/?auth=login&created=1#account')
        } catch (err) {
            if (err.code === 11000) {
                return fail(409, 'An account with these details already exists.')
            }

            return fail(500, 'Unable to create your account. Please try again.')
        }
    })
}
