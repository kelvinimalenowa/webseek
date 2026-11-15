const { test } = require('node:test')
const assert = require('node:assert/strict')
const searchBusinesses = require('../config/places')

function provider(t, body, status = 200) {
    const previous = process.env.SERPAPI_API_KEY
    process.env.SERPAPI_API_KEY = 'test-only-placeholder'
    t.after(() => {
        if (previous === undefined) delete process.env.SERPAPI_API_KEY
        else process.env.SERPAPI_API_KEY = previous
    })
    return t.mock.method(globalThis, 'fetch', async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body
    }))
}

test('discovery sends the search query and preserves usable listing fields', async t => {
    const listing = { place_id: 'cafe-1', title: 'Example Cafe', type: 'Cafe', address: 'Boston', website: 'https://example.com' }
    const fetch = provider(t, { local_results: [listing] })
    assert.deepEqual(await searchBusinesses('Boston', 'coffee'), [listing])
    const url = fetch.mock.calls[0].arguments[0]
    assert.equal(url.searchParams.get('q'), 'coffee in Boston')
    assert.equal(url.searchParams.get('engine'), 'google_maps')
})

test('malformed listings cannot break the discovery view or enter session results', async t => {
    provider(t, { local_results: [null, [], false, 'bad', {
        place_id: 42, title: { unexpected: true }, type: [], address: false, website: {}
    }] })
    assert.deepEqual(await searchBusinesses('Boston'), [{
        place_id: null, title: '', type: '', address: '', website: null
    }])
})

test('a successful empty search returns an empty list', async t => {
    provider(t, {
        search_metadata: { status: 'Success' },
        search_information: { local_results_state: 'Fully empty' }
    })
    assert.deepEqual(await searchBusinesses('Boston'), [])
})

test('a response with no result list stays empty', async t => {
    provider(t, {})
    assert.deepEqual(await searchBusinesses('Boston'), [])
})

test('malformed provider responses fail with a useful error', async t => {
    for (const body of [null, [], 'bad', { local_results: {} }]) {
        await t.test(JSON.stringify(body), async t => {
            provider(t, body)
            await assert.rejects(searchBusinesses('Boston'), /SerpApi returned (an invalid response|invalid business results)/)
        })
    }
})

test('provider errors and HTTP failures are not presented as empty searches', async t => {
    await t.test('provider error', async t => {
        provider(t, { error: 'test failure' })
        await assert.rejects(searchBusinesses('Boston'), /could not complete the search/)
    })
    await t.test('HTTP error', async t => {
        provider(t, {}, 429)
        await assert.rejects(searchBusinesses('Boston'), /request failed: 429/)
    })
})
