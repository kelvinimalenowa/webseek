const CATEGORIES = ['performance', 'accessibility', 'seo']
const clean = (value, limit) => typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : ''

function usableAnalysis(result) {
    return result && ['performance', 'seo', 'accessibility'].every(key =>
        typeof result[key] === 'number' && Number.isFinite(result[key]) && result[key] >= 0 && result[key] <= 100)
}

function analysisDate(value) {
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
    return new Date(value).toISOString()
}

function unavailableMessage(device, error) {
    // Do not forward raw provider errors or request URLs, which can contain keys.
    const status = error?.message?.match(/^PageSpeed request failed: (\d{3})$/)?.[1]
    return `${device} PageSpeed results are unavailable${status ? ` (HTTP ${status})` : ''}. This is a measurement failure, not a score or proof of a website defect.`
}

function scoresFor(analysis) {
    return analysis ? {
        performance: analysis.performance,
        seo: analysis.seo,
        accessibility: analysis.accessibility,
        analyzedAt: analysisDate(analysis.analyzedAt)
    } : null
}

function technicalDetails(analysis, device) {
    if (!analysis) return null
    const findings = (Array.isArray(analysis.findings) ? analysis.findings : [])
        .filter(item => ['seo', 'accessibility'].includes(item?.category) && typeof item.title === 'string' && item.title.trim())
        .slice(0, 100).map(item => ({ id: clean(item.id, 100), category: item.category,
            title: clean(item.title, 1200), description: clean(item.description, 3000) }))
    const result = { ...scoresFor(analysis), findings }
    if (device === 'desktop') {
        const image = analysis.screenshot
        result.screenshot = typeof image === 'string' && image.length <= 750000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) ? image : null
    }
    return result
}

// Build a small, traceable evidence set. Screenshots and CRM notes are never included.
function buildAuditFacts(homepage, analyses, { pageSpeedRequested = true } = {}) {
    if (!homepage || !Array.isArray(homepage.facts) || !homepage.facts.length || homepage.facts.length > 20 ||
        homepage.facts.some(fact => typeof fact?.text !== 'string' || !fact.text.trim() || fact.text.length > 1500)) {
        throw new Error('The homepage collector did not return a usable set of facts.')
    }
    const facts = homepage.facts.map(fact => ({ text: fact.text }))
    facts.push({ text: 'Technical evidence, when supplied, comes from separate PageSpeed/Lighthouse laboratory runs, not visitor analytics. These scores do not establish search rankings, full accessibility compliance, or business outcomes. Findings below are a limited sample of failed automated checks; omitted findings are not proof that an issue is absent. Use specific audit evidence for specific fixes; do not infer causes such as large images or blocking JavaScript from a low performance score alone.' })

    const findings = new Map()
    for (const device of ['mobile', 'desktop']) {
        const analysis = analyses[device]
        if (!analysis) {
            facts.push({ text: `${device} PageSpeed ${pageSpeedRequested ? 'measurement is unavailable' : 'was not requested for this content-only report'}. No ${device} scores or findings were supplied; do not invent them or describe this as a website defect.` })
            continue
        }
        if (!usableAnalysis(analysis)) throw new Error('PageSpeed returned invalid technical scores.')
        const deviceFindings = [
            ...(Array.isArray(analysis.findings) ? analysis.findings : []),
            ...(Array.isArray(analysis.performanceFindings) ? analysis.performanceFindings : [])
        ]
        let hasPerformanceDiagnostics = false
        for (const item of deviceFindings) {
            if (!CATEGORIES.includes(item?.category) || !clean(item.title, 240)) continue
            const title = clean(item.title, 240)
            const id = clean(item.id, 100)
            const key = JSON.stringify([item.category, id, title])
            if (item.category === 'performance') hasPerformanceDiagnostics = true
            if (findings.has(key)) findings.get(key).devices.push(device)
            else findings.set(key, {
                category: item.category, auditId: id, title,
                description: clean(item.description, 600), devices: [device]
            })
        }
        const date = analysisDate(analysis.analyzedAt)
        facts.push({ text: `${device} Lighthouse scores: performance ${analysis.performance}/100, SEO ${analysis.seo}/100, accessibility ${analysis.accessibility}/100. Analysis time: ${date || 'not supplied'}. ${hasPerformanceDiagnostics ? 'Individual performance findings may be included in the limited sample below.' : 'No individual performance diagnostics were supplied; the cause of the performance score is unknown.'}` })
    }

    // Alternate categories so a long SEO list cannot crowd out accessibility.
    const groups = CATEGORIES.map(category => [...findings.values()].filter(item => item.category === category))
    const selected = []
    while (selected.length < 6 && groups.some(group => group.length)) {
        for (const group of groups) {
            if (group.length && selected.length < 6) selected.push(group.shift())
        }
    }
    for (const finding of selected) {
        const deviceNames = [...new Set(finding.devices)].join(' and ')
        facts.push({ text: `Failed Lighthouse ${finding.category} check on ${deviceNames}: ${JSON.stringify(finding.title)}. Audit ID: ${finding.auditId || 'not supplied'}. Provider explanation: ${JSON.stringify(finding.description)}. This automated finding applies to the inspected page/run and requires contextual review.`.slice(0, 1500) })
    }
    return facts.map((fact, index) => ({ id: `F${index + 1}`, text: fact.text }))
}

// Dependencies can be replaced in offline tests; the running app uses its existing helpers.
function createWebsiteAuditor(dependencies = {}) {
    return async function runWebsiteAudit({ websiteUrl, businessName, includePageSpeed = true, includeTechnicalDetails = false, onProgress = () => {} }) {
        if (typeof businessName !== 'string' || !businessName.trim() || businessName.trim().length > 200) {
            throw new Error('Provide a business name of 1–200 characters.')
        }
        if (typeof includePageSpeed !== 'boolean') throw new Error('includePageSpeed must be true or false.')
        if (typeof includeTechnicalDetails !== 'boolean') throw new Error('includeTechnicalDetails must be true or false.')
        let website
        try { website = new URL(websiteUrl) } catch { throw new Error('Provide a complete public website URL.') }
        if (typeof websiteUrl !== 'string' || websiteUrl.length > 2048 || !['http:', 'https:'].includes(website.protocol) || website.username || website.password || website.port) {
            throw new Error('Use a public HTTP(S) website on its standard port without embedded credentials.')
        }
        if (!process.env.OPENROUTER_API_KEY?.trim()) throw new Error('OPENROUTER_API_KEY is missing from .env.')
        if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+:free$/.test(process.env.OPENROUTER_MODEL?.trim() || '')) {
            throw new Error('Set OPENROUTER_MODEL to your selected model ID ending in :free before running the audit.')
        }
        const collect = dependencies.collectWebsiteEvidence || require('./website-evidence')
        const analyze = includePageSpeed ? dependencies.analyzeWebsite || require('./pagespeed') : null
        const generate = dependencies.generateAudit || require('./openrouter')
        const started = performance.now()
        onProgress('1/3 Collecting homepage evidence…')
        // Collection validates public DNS and every redirect before any PageSpeed calls.
        // If it fails, stop instead of generating a report from invented substitutes.
        const homepage = await collect(website.href)
        buildAuditFacts(homepage, { mobile: null, desktop: null })
        const homepageFinished = performance.now()
        onProgress(includePageSpeed ? '2/3 Running mobile and desktop PageSpeed analysis…' : '2/3 Skipping PageSpeed for this content-only report.')
        const settled = includePageSpeed ? await Promise.allSettled([
            analyze(website.href, 'mobile'),
            analyze(website.href, 'desktop')
        ]) : []
        const analyses = { mobile: null, desktop: null }
        const warnings = []
        for (const [index, device] of ['mobile', 'desktop'].entries()) {
            if (!includePageSpeed) continue
            const result = settled[index]
            if (result.status === 'fulfilled' && usableAnalysis(result.value)) analyses[device] = result.value
            else warnings.push(unavailableMessage(device, result.status === 'rejected' ? result.reason : null))
        }
        if (!includePageSpeed) warnings.push('PageSpeed was intentionally skipped. Technical scores are not available for this content-only report.')
        // Content assessment remains useful when technical measurements fail.
        // Missing device scores are explicit limitations, never fabricated zeros.
        const facts = buildAuditFacts(homepage, analyses, { pageSpeedRequested: includePageSpeed })
        const pagespeedFinished = performance.now()
        for (const warning of warnings) onProgress(`Warning: ${warning}`)
        onProgress('3/3 Generating one report from the combined evidence…')
        const result = await generate({ businessName: businessName.trim(), facts, fallback: true })
        const finished = performance.now()
        const seconds = duration => Number((duration / 1000).toFixed(1))
        const audit = {
            website: homepage.url,
            collectedAt: homepage.collectedAt,
            pageSpeedRequested: includePageSpeed,
            model: result.model,
            reportedCost: typeof result.usage?.cost === 'number' ? result.usage.cost : null,
            timings: {
                homepageSeconds: seconds(homepageFinished - started),
                pagespeedSeconds: seconds(pagespeedFinished - homepageFinished),
                aiSeconds: seconds(finished - pagespeedFinished),
                totalSeconds: seconds(finished - started)
            },
            warnings,
            scores: { mobile: scoresFor(analyses.mobile), desktop: scoresFor(analyses.desktop) },
            report: result.report,
            facts
        }
        // Available to the web route for saving gauges, findings, and preview.
        // Screenshots stay out of AI facts and the default terminal output.
        if (includeTechnicalDetails) audit.technical = {
            mobile: technicalDetails(analyses.mobile, 'mobile'),
            desktop: technicalDetails(analyses.desktop, 'desktop')
        }
        return audit
    }
}

module.exports = createWebsiteAuditor()
module.exports.buildAuditFacts = buildAuditFacts
module.exports.createWebsiteAuditor = createWebsiteAuditor
