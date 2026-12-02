// Sample data for the demo account. Every business, person and website here
// is made up. Dates are relative to the day it's seeded, so the Today page
// always has something due, coming up and going quiet.
const fs = require('fs')
const crypto = require('crypto')
const bcrypt = require('bcrypt')
const path = require('path')
const mongoose = require('mongoose')
const User = require('./models/user')
const Prospect = require('./models/prospect')
const Activity = require('./models/activity')
const Task = require('./models/task')
const dates = require('../config/crm-dates')

const DEMO_EMAIL = 'demo@example.com'
const DEMO_NAME = { firstName: 'Jordan', lastName: 'Lee' }
// Visitor copies from the "Try the demo" button. Sessions last an hour, so
// two hours covers anyone still clicking around. The cap keeps a flood of
// clicks from filling the database: the oldest copies make room.
const VISITOR_HOURS = 2
const MAX_VISITORS = 40

// [category]: what the audit says when that area is working, and the
// priority it suggests when it isn't.
const AUDIT_TEXT = {
    messaging: {
        working: ['The headline and first paragraph name the service and the neighborhood.', 'A first-time visitor can tell what the business does within a few seconds.'],
        opportunity: ['The first screen leads with a slogan; the actual services appear further down the page.', 'Visitors who skim may leave before learning what is offered.'],
        priority: {
            title: 'Say what you do in the first line',
            finding: 'The homepage opens with a slogan, and the list of services sits below the first screen on a phone.',
            whyItMatters: 'Most visitors decide in a few seconds whether a site has what they need. A clear first line keeps them from going back to search results.',
            recommendation: 'Lead with one plain sentence naming the main service and the area served, then a single call to action.'
        }
    },
    trust: {
        working: ['Reviews, years in business and a street address appear on the homepage.', 'These are the signals a new customer looks for before calling.'],
        opportunity: ['No reviews, photos of the team or years in business were found on the homepage.', 'New customers have little to go on when comparing this business with nearby options.'],
        priority: {
            title: 'Show reviews near the top',
            finding: 'The business has strong reviews on its listing, but none appear on the website.',
            whyItMatters: 'People trust other customers more than a business describing itself. Two or three short reviews near the top can be the reason someone calls.',
            recommendation: 'Add three recent reviews with first names under the main headline, and link to the full listing.'
        }
    },
    conversion: {
        working: ['A booking or contact button appears on the first screen and in the header.', 'Visitors ready to act do not have to search for the next step.'],
        opportunity: ['The only way to get in touch is a contact page linked in the footer.', 'Visitors on phones may not scroll far enough to find it.'],
        priority: {
            title: 'Put booking on the first screen',
            finding: 'The phone number and booking link are only in the footer, below several screens of content on mobile.',
            whyItMatters: 'Customers on phones decide fast and rarely scroll to the bottom. If the next step is not visible right away, many will call a competitor instead.',
            recommendation: 'Add a tap-to-call button and a booking link to the header and the first screen.'
        }
    },
    seo: {
        working: ['The page title and main heading name the service and town.', 'This matches what local customers type into search.'],
        opportunity: ['The page title is just the business name and there is no main heading.', 'Search engines have little to connect the page to local searches.'],
        priority: {
            title: 'Name the service and town in the page title',
            finding: 'The page title is only the business name, and the homepage has no main heading.',
            whyItMatters: 'Search engines use the title and main heading to decide which searches a page should show up for. Without the service and town, the site is easy to miss in local results.',
            recommendation: 'Change the title to the service and neighborhood, for example "Bakery in Dorchester", and add one main heading that says the same.'
        }
    },
    performance: {
        working: ['The homepage loads quickly in the mobile lab test.', 'Visitors on slower connections see content without a long wait.'],
        opportunity: ['The mobile lab test scored low on performance, mostly from large images.', 'Slow pages lose visitors before they see anything.'],
        priority: {
            title: 'Speed up the mobile homepage',
            finding: 'The homepage scored low on mobile performance, and the largest images are several megabytes each.',
            whyItMatters: 'Over half of visitors leave a page that takes more than three seconds to load on a phone. Every one of them is a customer who never sees the menu or the phone number.',
            recommendation: 'Resize and compress the homepage images and load the ones below the first screen later.'
        }
    },
    accessibility: {
        working: ['Images have descriptions and text contrast passed the automated checks.', 'The page works for visitors using screen readers.'],
        opportunity: ['Several images have no description and some text failed the contrast check.', 'Some visitors, including older customers, will struggle to read the page.'],
        priority: {
            title: 'Make text easier to read',
            finding: 'Light gray text on a white background failed the contrast check, and most photos have no description.',
            whyItMatters: 'Low-contrast text is hard to read for older customers and anyone outside on a phone. It also limits who can use the site at all.',
            recommendation: 'Darken body text, add short descriptions to photos and check the result with a free contrast tool.'
        }
    }
}
const CATEGORIES = ['messaging', 'trust', 'conversion', 'seo', 'performance', 'accessibility']
const FINDINGS = {
    'image-alt': ['accessibility', 'Image elements do not have `[alt]` attributes', 'Informative elements should aim for short, descriptive alternate text.'],
    'color-contrast': ['accessibility', 'Background and foreground colors do not have a sufficient contrast ratio.', 'Low-contrast text is difficult or impossible for many users to read.'],
    'meta-description': ['seo', 'Document does not have a meta description', 'Meta descriptions may be included in search results to concisely summarize page content.'],
    'link-name': ['accessibility', 'Links do not have a discernible name', 'Link text that is discernible, unique, and focusable improves the navigation experience for screen reader users.']
}

// stage history: ['stage', daysAgo, from, to]. Entries: [method, daysAgo, summary].
// Follow-ups: [title, dueOffset, completedDaysAgo?]. Negative offsets are overdue.
const BUSINESSES = [
    {
        key: 'harborline', name: 'Harborline Bakery', industry: 'Bakery', location: '412 Adams St, Dorchester, MA 02122',
        stage: 'interested', value: 3200, savedDaysAgo: 24,
        contact: { name: 'Maria Santos', role: 'Owner', email: 'maria@harborline.example', phone: '(617) 555-0142' },
        audit: { mobile: [38, 82, 71], desktop: [79, 83, 74], priorities: ['performance', 'conversion', 'trust'], working: ['messaging'] },
        history: [
            ['stage', 22, 'new', 'contacted'],
            ['email', 22, 'Sent the audit with the two quick wins: mobile speed and booking on the first screen.'],
            ['email', 18, 'Maria replied. Custom cake orders mostly come in by phone and she misses calls during the morning rush.'],
            ['stage', 18, 'contacted', 'interested'],
            ['meeting', 9, 'Met at the shop. Wants online cake orders and a faster homepage. Quoted $3,200 for a rebuild with an order form.'],
            ['note', 9, 'Busy season starts in March. Pitch launching before then.']
        ],
        tasks: [['Call Maria about the cake order form', 0], ['Send proposal', -9, 7]]
    },
    {
        key: 'copper-kettle', name: 'Copper Kettle Cafe', industry: 'Cafe', location: '681 Centre St, Jamaica Plain, MA 02130',
        stage: 'contacted', value: 1800, savedDaysAgo: 12,
        contact: { name: 'Dev Patel', role: 'Manager', email: 'dev@copperkettle.example', phone: '(617) 555-0178' },
        audit: { mobile: [52, 75, 88], desktop: [86, 77, 90], priorities: ['seo', 'conversion', 'performance'], working: ['trust', 'accessibility'] },
        history: [
            ['stage', 10, 'new', 'contacted'],
            ['email', 10, 'Sent intro email pointing out the page title and the missing order link.'],
            ['phone', 5, 'Spoke with Dev. Owner is interested but traveling. Asked me to follow up.']
        ],
        tasks: [['Follow up with Dev after owner is back', 0]]
    },
    {
        key: 'northgate', name: 'Northgate Auto Repair', industry: 'Auto repair', location: '1290 Hyde Park Ave, Hyde Park, MA 02136',
        stage: 'contacted', value: 2600, savedDaysAgo: 15,
        contact: { name: 'Tony Russo', role: 'Owner', email: 'tony@northgate.example', phone: '(617) 555-0119' },
        audit: { mobile: [31, 69, 64], desktop: [71, 70, 68], priorities: ['conversion', 'performance', 'seo'], working: ['trust'] },
        history: [
            ['stage', 13, 'new', 'contacted'],
            ['phone', 13, 'Called the shop. Tony said to email him the audit.'],
            ['email', 13, 'Emailed the audit. Led with the phone number being hidden on mobile.']
        ],
        tasks: [['Check if Tony read the audit', -2]]
    },
    {
        key: 'brightside', name: 'Brightside Dental', industry: 'Dentist', location: '22 Belgrade Ave, Roslindale, MA 02131',
        stage: 'won', value: 4800, savedDaysAgo: 46,
        contact: { name: 'Dr. Aisha Grant', role: 'Practice owner', email: 'office@brightside.example', phone: '(617) 555-0130' },
        audit: { mobile: [44, 78, 62], desktop: [81, 80, 66], priorities: ['accessibility', 'conversion', 'performance'], working: ['trust', 'messaging'] },
        history: [
            ['stage', 44, 'new', 'contacted'],
            ['email', 44, 'Sent the audit. Led with contrast issues and online booking.'],
            ['stage', 38, 'contacted', 'interested'],
            ['meeting', 38, 'Met Dr. Grant. Patients keep asking for online booking.'],
            ['email', 33, 'Sent proposal for $4,800: new site with booking and an insurance page.'],
            ['stage', 27, 'interested', 'won'],
            ['note', 27, 'Signed. Deposit paid. Launch planned in six weeks.']
        ],
        tasks: [['Send proposal', -33, 33], ['Collect deposit', -27, 27], ['Share first homepage draft', 3]]
    },
    {
        key: 'fern-fig', name: 'Fern & Fig', industry: 'Florist', location: '318 Highland Ave, Somerville, MA 02144',
        stage: 'interested', value: 1800, savedDaysAgo: 20,
        contact: { name: 'Lena Brooks', role: 'Co-owner', email: 'lena@fernandfig.example', phone: '(617) 555-0167' },
        audit: { mobile: [47, 88, 81], desktop: [84, 89, 83], priorities: ['performance', 'trust', 'conversion'], working: ['messaging', 'seo'] },
        history: [
            ['stage', 18, 'new', 'contacted'],
            ['email', 18, 'Sent the audit. Large photos make the shop page slow on phones.'],
            ['stage', 12, 'contacted', 'interested'],
            ['phone', 12, 'Lena wants a faster shop and a page for wedding inquiries.']
        ],
        tasks: [['Meet Lena at the shop', 2]]
    },
    {
        key: 'iron-ridge', name: 'Iron Ridge Fitness', industry: 'Gym', location: '1500 Hancock St, Quincy, MA 02169',
        stage: 'new', value: null, savedDaysAgo: 17,
        audit: { mobile: [29, 72, 70], desktop: [63, 74, 72], priorities: ['performance', 'conversion', 'messaging'], working: ['trust'] },
        history: [['note', 17, 'Class schedule is a PDF. Good angle for a pitch.']],
        tasks: []
    },
    {
        key: 'bluewater', name: 'Bluewater Plumbing', industry: 'Plumber', location: '75 Adams St, Milton, MA 02186',
        stage: 'contacted', value: 2200, savedDaysAgo: 30,
        contact: { name: 'Greg Walsh', role: 'Owner', email: 'greg@bluewater.example', phone: '(617) 555-0151' },
        audit: { mobile: [41, 61, 77], desktop: [76, 63, 79], priorities: ['seo', 'trust', 'conversion'], working: ['messaging'] },
        history: [
            ['stage', 19, 'new', 'contacted'],
            ['email', 19, 'Sent the audit. Focused on showing up for "emergency plumber Milton".']
        ],
        tasks: []
    },
    {
        key: 'maple-street', name: 'Maple Street Barbers', industry: 'Barber shop', location: '9 Corinth St, Roslindale, MA 02131',
        stage: 'new', value: 900, savedDaysAgo: 2, website: null,
        history: [['note', 2, 'No website. Bookings only by phone and Instagram.']],
        tasks: [['Stop by the shop', 1]]
    },
    {
        key: 'little-sprouts', name: 'Little Sprouts', industry: 'Child care', location: '1820 Centre St, West Roxbury, MA 02132',
        stage: 'interested', value: 4500, savedDaysAgo: 27,
        contact: { name: 'Renee Okafor', role: 'Director', email: 'renee@littlesprouts.example', phone: '(617) 555-0185' },
        audit: { mobile: [35, 80, 59], desktop: [74, 81, 63], priorities: ['conversion', 'accessibility', 'trust'], working: ['messaging', 'seo'] },
        history: [
            ['stage', 25, 'new', 'contacted'],
            ['email', 25, 'Sent the audit. Tour requests go through a long PDF form.'],
            ['stage', 16, 'contacted', 'interested'],
            ['meeting', 16, 'Renee wants an online tour request and a parent portal page.'],
            ['note', 6, 'Board meets next week to approve the budget.']
        ],
        tasks: [['Send revised quote', 3]]
    },
    {
        key: 'corner-slice', name: 'Corner Slice Pizza', industry: 'Pizza restaurant', location: '1580 Blue Hill Ave, Mattapan, MA 02126',
        stage: 'lost', value: 1500, savedDaysAgo: 40,
        contact: { name: 'Marco Bell', role: 'Owner', email: 'marco@cornerslice.example', phone: '(617) 555-0103' },
        audit: { mobile: [33, 70, 74], desktop: [69, 72, 75], priorities: ['performance', 'conversion', 'seo'], working: ['messaging'] },
        history: [
            ['stage', 38, 'new', 'contacted'],
            ['email', 38, 'Sent the audit. Menu is a slow image on phones.'],
            ['stage', 31, 'contacted', 'interested'],
            ['phone', 31, 'Marco liked the idea of online ordering.'],
            ['stage', 21, 'interested', 'lost'],
            ['note', 21, 'Went with a delivery app instead. Check back in the spring.']
        ],
        tasks: []
    },
    {
        key: 'summit-tax', name: 'Summit Tax & Accounting', industry: 'Accountant', location: '600 High St, Dedham, MA 02026',
        stage: 'won', value: 2400, savedDaysAgo: 60,
        contact: { name: 'Paul Nguyen', role: 'Partner', email: 'paul@summittax.example', phone: '(781) 555-0124' },
        audit: { mobile: [58, 66, 85], desktop: [88, 68, 86], priorities: ['seo', 'messaging', 'trust'], working: ['conversion', 'accessibility'] },
        history: [
            ['stage', 58, 'new', 'contacted'],
            ['email', 58, 'Sent the audit before tax season.'],
            ['stage', 50, 'contacted', 'interested'],
            ['meeting', 50, 'Paul wants a page for small business clients.'],
            ['stage', 41, 'interested', 'won'],
            ['note', 41, 'Signed for $2,400. Site launched last week.']
        ],
        tasks: [['Ask Paul for a review', 6]]
    },
    {
        key: 'petal-paws', name: 'Petal Paws Grooming', industry: 'Pet groomer', location: '1340 Beacon St, Brookline, MA 02446',
        stage: 'new', value: null, savedDaysAgo: 5,
        audit: { mobile: [49, 84, 79], desktop: [82, 85, 80], priorities: ['conversion', 'performance', 'trust'], working: ['messaging', 'seo'] },
        history: [],
        tasks: [['Find the owner\'s name', 5]]
    },
    {
        key: 'riverbend', name: 'Riverbend Yoga', industry: 'Yoga studio', location: '45 River St, Cambridge, MA 02139',
        stage: 'contacted', value: 1600, savedDaysAgo: 9,
        contact: { name: 'Sophie Klein', role: 'Studio owner', email: 'sophie@riverbend.example', phone: '' },
        audit: { mobile: [62, 90, 92], desktop: [91, 92, 94], priorities: ['conversion', 'trust', 'seo'], working: ['performance', 'accessibility', 'messaging'] },
        history: [
            ['stage', 7, 'new', 'contacted'],
            ['email', 7, 'Sent a short note. Schedule lives on a separate booking site.'],
            ['email', 3, 'Sophie asked for examples of past work.']
        ],
        tasks: [['Send Sophie two examples', 2]]
    },
    {
        key: 'oak-thread', name: 'Oak & Thread Tailoring', industry: 'Tailor', location: '402 Washington St, Brighton, MA 02135',
        stage: 'new', value: null, savedDaysAgo: 0,
        audit: { mobile: [55, 64, 68], desktop: [85, 66, 71], priorities: ['seo', 'accessibility', 'conversion'], working: ['trust'] },
        history: [],
        tasks: []
    },
    {
        key: 'greenleaf', name: 'Greenleaf Landscaping', industry: 'Landscaper', location: '980 Great Plain Ave, Needham, MA 02492',
        stage: 'contacted', value: 3000, savedDaysAgo: 14,
        contact: { name: 'Chris Moreno', role: 'Owner', email: 'chris@greenleaf.example', phone: '(781) 555-0196' },
        audit: { mobile: [39, 73, 76], desktop: [72, 75, 78], priorities: ['performance', 'trust', 'conversion'], working: ['messaging'] },
        history: [
            ['stage', 12, 'new', 'contacted'],
            ['phone', 12, 'Left a voicemail.'],
            ['email', 8, 'Emailed the audit. Project photos are slowing the site down.']
        ],
        tasks: [['Call Chris again', -1]]
    }
]

const SITE = business => business.website === null ? null : `https://www.${business.key.replace(/-/g, '')}.example/`
const at = (day, hour = 15) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00.000Z`)

function screenshot(key) {
    const file = path.join(__dirname, 'demo-screenshots', `${key}.jpg`)
    return fs.existsSync(file) ? `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}` : null
}

function lighthouse(scores, analyzedAt, withShot, key) {
    const [performance, seo, accessibility] = scores
    const ids = Object.keys(FINDINGS).filter((id, index) => (seo < 80 && FINDINGS[id][0] === 'seo') || (accessibility < 90 && index !== 2))
    const result = {
        performance, seo, accessibility, analyzedAt,
        findings: ids.map(id => ({ id, category: FINDINGS[id][0], title: FINDINGS[id][1], description: FINDINGS[id][2] }))
    }
    if (withShot) result.screenshot = screenshot(key)
    return result
}

function buildAudit(business, website, generatedAt) {
    const { mobile, desktop, priorities, working } = business.audit
    const facts = [
        `Inspection scope: one retrieved HTML document at ${website}. Sample data for the WebSeek demo account.`,
        `HTML title: "${business.name}". Meta description: "${business.industry} in ${business.location.split(',')[1].trim()}."`,
        `Content H1 count: ${priorities.includes('seo') ? 0 : 1}.`,
        `Labeled link/button controls: 18. Contact link in ${priorities.includes('conversion') ? 'footer only' : 'header and first screen'}.`,
        `Mobile Lighthouse: performance ${mobile[0]}, SEO ${mobile[1]}, accessibility ${mobile[2]}.`,
        `Desktop Lighthouse: performance ${desktop[0]}, SEO ${desktop[1]}, accessibility ${desktop[2]}.`,
        `Trust signals found on homepage: ${priorities.includes('trust') ? 'none' : 'reviews, address, years in business'}.`
    ].map((text, index) => ({ id: `F${index + 1}`, text }))
    const evidence = { messaging: ['F2', 'F3'], trust: ['F7'], conversion: ['F4'], seo: ['F2', 'F3'], performance: ['F5', 'F6'], accessibility: ['F5'] }
    const status = category => priorities.includes(category) ? 'opportunity' : working.includes(category) ? 'working' : 'mixed'
    const sections = CATEGORIES.map(category => {
        const [observation, assessment] = AUDIT_TEXT[category][status(category) === 'working' ? 'working' : 'opportunity']
        return { category, status: status(category), observation, assessment, evidenceIds: evidence[category] }
    })
    const fixes = priorities.map(category => AUDIT_TEXT[category].priority.title.toLowerCase())
    return {
        generatedAt, collectedAt: generatedAt, requestedWebsite: website, website, model: 'demo-sample',
        pageSpeedRequested: true, technicalAvailable: { mobile: true, desktop: true }, warnings: [], facts,
        report: {
            version: 2,
            summary: `${business.name}'s site explains what it offers, but a few fixes could bring in more customers: ${fixes[0]}, ${fixes[1]}, and ${fixes[2]}.`,
            limitations: ['Sample audit for the demo account. No live website was checked.'],
            reviewWarnings: [],
            sections,
            strengths: working.slice(0, 3).map(category => ({ category, finding: AUDIT_TEXT[category].working[0], evidenceIds: evidence[category] })),
            topPriorities: priorities.map(category => ({ category, ...AUDIT_TEXT[category].priority, evidenceIds: evidence[category] }))
        }
    }
}

// Replaces everything the given user has with the sample data.
async function seedDemoAccount(userId, { today = dates.today() } = {}) {
    const session = await mongoose.startSession()
    try {
        await session.withTransaction(async () => {
            const owner = { user: userId }
            // One at a time: a transaction can't run operations in parallel.
            for (const Model of [Prospect, Activity, Task]) await Model.deleteMany(owner, { session })
            for (const business of BUSINESSES) {
                const day = n => dates.addDays(today, -n)
                const savedOn = day(business.savedDaysAgo)
                const website = SITE(business)
                const auditedAt = at(savedOn, 16)
                const contactDays = business.history.filter(([method]) => !['note', 'stage'].includes(method)).map(([, n]) => day(n)).sort()
                const prospect = {
                    ...owner, sourceId: `demo-${business.key}`, name: business.name, industry: business.industry,
                    location: business.location, website, status: business.stage, estimatedValue: business.value,
                    lastContactOn: contactDays.at(-1) || null, createdAt: at(savedOn, 15)
                }
                if (business.contact) prospect.contact = business.contact
                if (website && business.audit) {
                    prospect.mobileAnalysis = lighthouse(business.audit.mobile, auditedAt, false)
                    prospect.desktopAnalysis = lighthouse(business.audit.desktop, auditedAt, true, business.key)
                    prospect.websiteAudit = buildAudit(business, website, auditedAt)
                }
                const [saved] = await Prospect.create([prospect], { session })
                // Entries on the same day keep their listed order.
                const activities = business.history.map(([method, n, ...rest], index) => {
                    const createdAt = new Date(at(day(n), 17).getTime() + index * 60000)
                    const entry = { ...owner, prospect: saved._id, method, occurredOn: day(n), createdAt, updatedAt: createdAt }
                    if (method === 'stage') return { ...entry, fromStage: rest[0], toStage: rest[1] }
                    return { ...entry, summary: rest[0] }
                })
                const tasks = business.tasks.map(([title, due, doneDaysAgo]) => ({
                    ...owner, prospect: saved._id, title, dueOn: dates.addDays(today, due),
                    completedAt: doneDaysAgo === undefined ? null : at(day(doneDaysAgo), 18)
                }))
                if (activities.length) await Activity.insertMany(activities, { session, timestamps: false })
                if (tasks.length) await Task.insertMany(tasks, { session })
            }
        })
    } finally { await session.endSession() }
    return BUSINESSES.length
}

// Removes visitor accounts and everything they own. Ids that aren't visitor
// accounts are ignored, so a real account can never be deleted here.
async function deleteVisitors(userIds) {
    const visitors = await User.find({ _id: { $in: userIds }, demoExpiresAt: { $exists: true } }).select('_id').lean()
    const ids = visitors.map(visitor => visitor._id)
    if (!ids.length) return
    const owner = { user: { $in: ids } }
    await Promise.all([Prospect.deleteMany(owner), Activity.deleteMany(owner), Task.deleteMany(owner)])
    await User.deleteMany({ _id: { $in: ids } })
}

async function cleanUpVisitors(now = new Date()) {
    const visitors = await User.find({ demoExpiresAt: { $exists: true } }).sort({ demoExpiresAt: -1 }).select('_id demoExpiresAt').lean()
    const keep = visitors.filter(visitor => visitor.demoExpiresAt > now).slice(0, MAX_VISITORS - 1)
    const keepIds = new Set(keep.map(visitor => String(visitor._id)))
    await deleteVisitors(visitors.filter(visitor => !keepIds.has(String(visitor._id))).map(visitor => visitor._id))
}

// A private, throwaway copy of the demo data for one visitor.
async function createVisitorDemo(now = new Date()) {
    await cleanUpVisitors(now)
    const user = await User.create({
        ...DEMO_NAME,
        email: `visitor-${crypto.randomBytes(8).toString('hex')}@demo.invalid`,
        // Nobody knows this password: the account is only reachable through its session.
        password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
        demoExpiresAt: new Date(now.getTime() + VISITOR_HOURS * 3600000)
    })
    try {
        await seedDemoAccount(user._id)
    } catch (err) {
        await deleteVisitors([user._id])
        throw err
    }
    return user
}

module.exports = { seedDemoAccount, createVisitorDemo, deleteVisitors, DEMO_EMAIL, DEMO_NAME, BUSINESSES }
