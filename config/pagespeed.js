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

    if (!data || data.error || !report || typeof report !== 'object' || Array.isArray(report) || report.runtimeError) {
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
        const supplied = report.categories?.[category]?.auditRefs
        const references = Array.isArray(supplied) ? supplied : []
        const seen = new Set()

        return references
            .filter(reference => reference && typeof reference.id === 'string')
            .map(reference => ({ reference, audit: report.audits?.[reference.id] }))
            .filter(({ audit }) =>
                audit && typeof audit === 'object' && typeof audit.title === 'string' && audit.title.trim() &&
                ['binary', 'numeric'].includes(audit.scoreDisplayMode) &&
                typeof audit.score === 'number' &&
                Number.isFinite(audit.score) &&
                audit.score >= 0 &&
                audit.score < 1
            )
            .filter(({ reference, audit }) => {
                const id = typeof audit.id === 'string' && audit.id ? audit.id : reference.id
                if (seen.has(id)) return false
                seen.add(id)
                return true
            })
            .map(({ reference, audit }) => ({
                id: typeof audit.id === 'string' && audit.id ? audit.id : reference.id,
                category: category,
                title: audit.title,
                description: typeof audit.description === 'string' ? audit.description : ''
            }))
    }

    // Final screenshots are optional. Keep only bounded raster image data.
    const screenshotData = report.audits?.['final-screenshot']?.details?.data
    const screenshot = strategy === 'desktop' &&
        typeof screenshotData === 'string' &&
        screenshotData.length <= 750000 &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(screenshotData)
        ? screenshotData
        : null

    return {
        strategy: strategy,
        screenshot: screenshot,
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
