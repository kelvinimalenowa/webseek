const { randomUUID } = require('node:crypto')
const mongoose = require('mongoose')
const ProspectModel = require('./models/prospect')
const runWebsiteAudit = require('../config/website-audit')
const { validateReport } = require('../config/openrouter')

function failureReason(error) {
    if (error.code?.startsWith('EVIDENCE_')) return 'website'
    if (/request failed \(429\)/.test(error.message || '')) return 'busy'
    if (/OPENROUTER_(API_KEY|MODEL)/.test(error.message || '')) return 'unavailable'
    if (error.code === 'AUDIT_REPORT_INVALID' || /valid JSON|cut off/.test(error.message || '')) return 'report'
    return 'failed'
}

function registerRoutes(app, dependencies = {}) {
    const Prospect = dependencies.Prospect || ProspectModel
    const generate = dependencies.runWebsiteAudit || runWebsiteAudit
    const validate = dependencies.validateReport || validateReport
    const now = dependencies.now || (() => new Date())
    const log = dependencies.log || ((label, data) => console.error(label, data))

    app.post('/prospects/:id/analyze', async (req, res) => {
        if (!req.session?.userId) return res.redirect('/login')
        if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(404).send('Prospect not found.')
        const owner = { _id: req.params.id, user: req.session.userId }
        const destination = `/prospects/${req.params.id}`
        const errorRedirect = code => res.redirect(303, `${destination}?auditError=${code}#analysis-heading`)
        const notice = code => res.redirect(303, `${destination}?auditNotice=${code}#analysis-heading`)
        const mode = req.body?.auditMode === undefined ? 'combined' : req.body.auditMode
        if (!['combined', 'content'].includes(mode)) return errorRedirect('scope')
        const token = randomUUID()
        let hasLease = false
        try {
            const prospect = await Prospect.findOne(owner).lean()
            if (!prospect) return res.status(404).send('Prospect not found.')
            let website
            try {
                website = new URL(prospect.website)
                if (!['http:', 'https:'].includes(website.protocol) || website.username || website.password || website.port || website.href.length > 2048) throw Error()
            } catch { return errorRedirect('website') }
            // Demo sample businesses use made-up .example addresses: nothing to fetch.
            if (website.hostname.endsWith('.example')) return errorRedirect('sample')

            const startedAt = now()
            // Atomic lease prevents duplicate API calls across tabs/instances.
            // An expired lease can be replaced after a crashed request.
            const claimed = await Prospect.findOneAndUpdate({ ...owner, website: prospect.website,
                $or: [{ 'auditRun.expiresAt': { $exists: false } }, { 'auditRun.expiresAt': { $lte: startedAt } }]
            }, { $set: { auditRun: { token, expiresAt: new Date(startedAt.getTime() + 5 * 60 * 1000) } } },
            { returnDocument: 'after', runValidators: true }).lean()
            if (!claimed) return notice('running')
            hasLease = true

            const result = await generate({ websiteUrl: website.href, businessName: prospect.name,
                includePageSpeed: mode === 'combined', includeTechnicalDetails: true })
            if (!result.technical || !Object.hasOwn(result.technical, 'mobile') || !Object.hasOwn(result.technical, 'desktop')) {
                throw new Error('The audit coordinator must return technical details for the web route.')
            }
            const report = validate(result.report, result.facts)
            // Revalidation must not erase normalization warnings from generation.
            report.reviewWarnings = [...new Set([...(result.report.reviewWarnings || []), ...report.reviewWarnings])].slice(0, 12)
            const fields = {
                websiteAudit: {
                    generatedAt: now(), collectedAt: new Date(result.collectedAt),
                    requestedWebsite: website.href, website: result.website, model: result.model,
                    pageSpeedRequested: mode === 'combined',
                    technicalAvailable: { mobile: Boolean(result.technical?.mobile), desktop: Boolean(result.technical?.desktop) },
                    warnings: result.warnings, facts: result.facts.map(({ id, text }) => ({ id, text })), report
                }
            }
            for (const device of ['mobile', 'desktop']) {
                const measured = result.technical?.[device]
                if (!measured) continue // Preserve older results, never replace with zero.
                for (const key of ['performance', 'seo', 'accessibility', 'analyzedAt', 'findings']) fields[`${device}Analysis.${key}`] = measured[key]
                if (device === 'desktop') fields['desktopAnalysis.screenshot'] = measured.screenshot
            }
            // Save the report and its evidence together. A stale response cannot
            // overwrite a newer run or a prospect whose website has changed.
            const updated = await Prospect.findOneAndUpdate({ ...owner, website: prospect.website, 'auditRun.token': token },
                { $set: fields, $unset: { auditRun: 1 } }, { returnDocument: 'after', runValidators: true }).lean()
            if (!updated) return notice('stale')
            hasLease = false
            return notice('saved')
        } catch (error) {
            const reason = failureReason(error)
            // Product UI receives a known code, never raw provider errors/keys.
            log('Website report failed', { reason, type: error.name })
            return errorRedirect(reason)
        } finally {
            if (hasLease) {
                try { await Prospect.updateOne({ ...owner, 'auditRun.token': token }, { $unset: { auditRun: 1 } }) }
                catch { log('Website report lease could not be released', { prospectId: req.params.id }) }
            }
        }
    })
}

module.exports = { registerRoutes }
