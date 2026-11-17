async function analyzeWebsite(websiteUrl, strategy = 'mobile') {
    const website = new URL(websiteUrl)

    if (website.protocol !== 'http:' && website.protocol !== 'https:') {
        throw new Error('A valid website URL is required.')
    }

    if (strategy !== 'mobile' && strategy !== 'desktop') {
        throw new Error('Analysis strategy must be mobile or desktop.')
    }

    const url = new URL(
        'https://www.googleapis.com/pagespeedonline/v5/runPagespeed'
    )

    url.searchParams.set('url', website.href)
    url.searchParams.set('strategy', strategy)
    url.searchParams.append('category', 'PERFORMANCE')
    url.searchParams.append('category', 'SEO')
    url.searchParams.append('category', 'ACCESSIBILITY')

    if (process.env.PAGESPEED_API_KEY) {
        url.searchParams.set('key', process.env.PAGESPEED_API_KEY)
    }

    const response = await fetch(url, {
        signal: AbortSignal.timeout(90000)
    })

    if (!response.ok) {
        throw new Error(`PageSpeed request failed: ${response.status}`)
    }

    const data = await response.json()
    const report = data?.lighthouseResult

    if (data?.error || !report || typeof report !== 'object' || Array.isArray(report) || report.runtimeError) {
        throw new Error('PageSpeed could not complete the analysis.')
    }

    function getScore(category) {
        const score = report.categories?.[category]?.score

        if (
            typeof score !== 'number' ||
            !Number.isFinite(score) ||
            score < 0 ||
            score > 1
        ) {
            throw new Error(`No valid ${category} score was returned.`)
        }

        return Math.round(score * 100)
    }

    function getFindings(category) {
        const references = report.categories?.[category]?.auditRefs

        if (!Array.isArray(references)) {
            return []
        }

        const auditIds = [...new Set(references
            .filter(reference => reference && typeof reference.id === 'string')
            .map(reference => reference.id))]

        return auditIds
            .map(id => report.audits?.[id])
            .filter(audit =>
                audit &&
                typeof audit.id === 'string' &&
                typeof audit.title === 'string' &&
                ['binary', 'numeric'].includes(audit.scoreDisplayMode) &&
                typeof audit.score === 'number' &&
                Number.isFinite(audit.score) &&
                audit.score >= 0 &&
                audit.score < 1
            )
            .map(audit => ({
                id: audit.id,
                category: category,
                title: audit.title,
                description: typeof audit.description === 'string' ? audit.description : ''
            }))
    }

    return {
        strategy: strategy,
        performance: getScore('performance'),
        seo: getScore('seo'),
        accessibility: getScore('accessibility'),
        findings: [
            ...getFindings('seo'),
            ...getFindings('accessibility')
        ],
        analyzedAt: report.fetchTime || new Date().toISOString()
    }
}

module.exports = analyzeWebsite
