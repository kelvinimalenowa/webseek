async function searchBusinesses(location, industry) {
    const apiKey = process.env.SERPAPI_API_KEY

    if (!apiKey) {
        throw new Error('SerpApi key is missing.')
    }

    const url = new URL('https://serpapi.com/search.json')

    url.searchParams.set('engine', 'google_maps')
    url.searchParams.set('type', 'search')
    url.searchParams.set('q', `${industry || 'businesses'} in ${location}`)
    url.searchParams.set('hl', 'en')
    url.searchParams.set('api_key', apiKey)

    const response = await fetch(url, {
        signal: AbortSignal.timeout(30000)
    })

    if (!response.ok) {
        throw new Error(`SerpApi request failed: ${response.status}`)
    }

    //handling searches with no results
    const data = await response.json()

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('SerpApi returned an invalid response.')
    }

    const noResults =
        data.search_metadata?.status === 'Success' &&
        data.search_information?.local_results_state === 'Fully empty'

    if (noResults) {
        return []
    }
    //
    if (data.error) {
        throw new Error(
            'SerpApi could not complete the search. Check your key, quota, and query.'
        )
    }

    if (data.local_results == null) {
        return []
    }

    if (!Array.isArray(data.local_results)) {
        throw new Error('SerpApi returned invalid business results.')
    }

    // Keep malformed provider fields out of the view and saved session results.
    return data.local_results
        .filter(place => place && typeof place === 'object' && !Array.isArray(place))
        .map(place => ({
            place_id: typeof place.place_id === 'string' ? place.place_id : null,
            title: typeof place.title === 'string' ? place.title : '',
            type: typeof place.type === 'string' ? place.type : '',
            address: typeof place.address === 'string' ? place.address : '',
            website: typeof place.website === 'string' ? place.website : null
        }))
}

module.exports = searchBusinesses
