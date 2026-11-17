const { test } = require('node:test')
const assert = require('node:assert/strict')
const analyzeWebsite = require('../config/pagespeed')

function report() {
    return {
        fetchTime: '2026-11-19T12:00:00Z',
        categories: {
            performance: { score: 0.9 },
            seo: { score: 0.7, auditRefs: [{ id: 'title' }] },
            accessibility: { score: 0.6, auditRefs: [] }
        },
        audits: { title: { id: 'title', title: 'Add a title', description: 'Explain the page', scoreDisplayMode: 'binary', score: 0 } }
    }
}

function provider(t, body) {
    return t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => body }))
}

test('analysis retains device, scores, findings, and analysis time', async t => {
    provider(t, { lighthouseResult: report() })
    const result = await analyzeWebsite('https://example.com', 'desktop')
    assert.equal(result.strategy, 'desktop')
    assert.equal(result.performance, 90)
    assert.equal(result.seo, 70)
    assert.equal(result.accessibility, 60)
    assert.equal(result.findings.length, 1)
    assert.equal(result.findings[0].description, 'Explain the page')
    assert.equal(result.analyzedAt, '2026-11-19T12:00:00Z')
})

test('duplicate and malformed audit references do not repeat findings or fail analysis', async t => {
    const data = report()
    data.categories.seo.auditRefs = [null, {}, { id: 'missing' }, { id: 'title' }, { id: 'title' }]
    data.categories.accessibility.auditRefs = { unexpected: true }
    provider(t, { lighthouseResult: data })
    const result = await analyzeWebsite('https://example.com')
    assert.equal(result.findings.length, 1)
    assert.equal(result.findings[0].id, 'title')
})

test('invalid audit text is excluded or normalized before saving', async t => {
    const data = report()
    data.categories.seo.auditRefs.push({ id: 'invalid' })
    data.audits.invalid = { id: 'invalid', title: {}, scoreDisplayMode: 'binary', score: 0 }
    data.audits.title.description = { unexpected: true }
    provider(t, { lighthouseResult: data })
    const result = await analyzeWebsite('https://example.com')
    assert.equal(result.findings.length, 1)
    assert.equal(result.findings[0].description, '')
})

test('invalid scores cannot be mistaken for a successful analysis', async t => {
    for (const score of [null, -0.1, 1.1, '0.9']) {
        await t.test(String(score), async t => {
            const data = report()
            data.categories.performance.score = score
            provider(t, { lighthouseResult: data })
            await assert.rejects(analyzeWebsite('https://example.com'), /No valid performance score/)
        })
    }
})

test('missing or malformed reports produce a controlled analysis error', async t => {
    for (const body of [null, {}, { lighthouseResult: [] }, { lighthouseResult: 'bad' }, { lighthouseResult: { runtimeError: {} } }]) {
        await t.test(JSON.stringify(body), async t => {
            provider(t, body)
            await assert.rejects(analyzeWebsite('https://example.com'), /PageSpeed could not complete the analysis/)
        })
    }
})

test('invalid URLs and strategies do not call the provider', async t => {
    const fetch = provider(t, {})
    await assert.rejects(analyzeWebsite('file:///tmp/example'), /valid website URL/)
    await assert.rejects(analyzeWebsite('https://example.com', 'tablet'), /strategy must be/)
    assert.equal(fetch.mock.callCount(), 0)
})
