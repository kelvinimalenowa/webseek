const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const generateAudit = require('../config/openrouter')

const facts = [{ id: 'F1', text: 'The homepage title is "Joe\'s Pizza".' }]
const CATEGORIES = ['messaging', 'trust', 'conversion', 'seo', 'performance', 'accessibility']
const report = {
    summary: 'A clear local pizza homepage.',
    limitations: [],
    sections: CATEGORIES.map(category => ({ category, status: 'not_assessed', observation: 'Not enough evidence.', assessment: 'Needs review.', evidenceIds: [] })),
    strengths: [],
    topPriorities: []
}
const reply = (body, status = 200) => ({ ok: status < 400, status, headers: new Map(), json: async () => body })
const good = model => reply({ model, choices: [{ message: { content: JSON.stringify(report) } }] })
const failure = status => reply({ error: { message: 'Model unavailable' } }, status)
const modelList = data => reply({ data })

// Answers by model ID; records every model requested.
function provider(t, answers, models = []) {
    const requested = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        if (url.endsWith('/models')) return modelList(models)
        const { model } = JSON.parse(options.body)
        requested.push(model)
        const answer = answers[model]
        return typeof answer === 'function' ? answer(model) : answer || failure(404)
    })
    return requested
}

beforeEach(() => {
    process.env.OPENROUTER_API_KEY = 'test-key'
    process.env.OPENROUTER_MODEL = 'primary/model:free'
    delete process.env.OPENROUTER_FALLBACK_MODELS
    generateAudit.clearModelList()
})
const quiet = () => {}

test('uses the configured model when it works', async t => {
    const requested = provider(t, { 'primary/model:free': good })
    const result = await generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet })
    assert.deepEqual(requested, ['primary/model:free'])
    assert.equal(result.model, 'primary/model:free')
})

test('falls back to OPENROUTER_FALLBACK_MODELS when the configured model is removed', async t => {
    process.env.OPENROUTER_FALLBACK_MODELS = 'backup/one:free, not-a-free-model, backup/two:free'
    const requested = provider(t, { 'primary/model:free': failure(404), 'backup/one:free': failure(429), 'backup/two:free': good })
    const result = await generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet })
    assert.deepEqual(requested, ['primary/model:free', 'backup/one:free', 'backup/two:free'])
    assert.equal(result.model, 'backup/two:free')
})

test('finds a current free model when every configured model fails', async t => {
    const requested = provider(t, { 'primary/model:free': failure(404), 'listed/good:free': good }, [
        { id: 'listed/paid', supported_parameters: ['structured_outputs'], context_length: 100000 },
        { id: 'listed/tiny-1.7b:free', supported_parameters: ['structured_outputs'], context_length: 100000 },
        { id: 'listed/no-schema:free', supported_parameters: ['response_format'], context_length: 100000 },
        { id: 'listed/short:free', supported_parameters: ['structured_outputs'], context_length: 8000 },
        { id: 'listed/good:free', supported_parameters: ['structured_outputs'], context_length: 128000, top_provider: { max_completion_tokens: null } }
    ])
    const result = await generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet })
    assert.deepEqual(requested, ['primary/model:free', 'listed/good:free'])
    assert.equal(result.model, 'listed/good:free')
})

test('moves on when a model returns an invalid report', async t => {
    process.env.OPENROUTER_FALLBACK_MODELS = 'backup/one:free'
    const broken = () => reply({ choices: [{ message: { content: '{"summary":"only this"}' } }] })
    const requested = provider(t, { 'primary/model:free': broken, 'backup/one:free': good })
    const result = await generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet })
    assert.deepEqual(requested, ['primary/model:free', 'backup/one:free'])
    assert.equal(result.model, 'backup/one:free')
})

test('a rejected API key stops right away instead of trying other models', async t => {
    process.env.OPENROUTER_FALLBACK_MODELS = 'backup/one:free'
    const requested = provider(t, { 'primary/model:free': failure(401), 'backup/one:free': good })
    await assert.rejects(generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet }), /\(401\)/)
    assert.deepEqual(requested, ['primary/model:free'])
})

test('stops after three models and reports the last error and every model tried', async t => {
    process.env.OPENROUTER_FALLBACK_MODELS = 'a/one:free,b/two:free,c/three:free'
    const requested = provider(t, { 'b/two:free': failure(429) })
    await assert.rejects(generateAudit({ businessName: "Joe's Pizza", facts, fallback: true, log: quiet }),
        error => /request failed \(429\)/.test(error.message) && /Models tried: primary\/model:free, a\/one:free, b\/two:free\./.test(error.message))
    assert.equal(requested.length, 3)
})

test('without fallback, exactly one request is made to the configured model', async t => {
    process.env.OPENROUTER_FALLBACK_MODELS = 'backup/one:free'
    const requested = provider(t, { 'primary/model:free': failure(404), 'backup/one:free': good })
    await assert.rejects(generateAudit({ businessName: "Joe's Pizza", facts }), /\(404\)/)
    assert.deepEqual(requested, ['primary/model:free'])
})
