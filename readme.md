# WebSeek — Demo Day draft

A small prospecting workspace for freelance web developers. No framework, build step, authentication, database, or outreach automation.

## Run

Use Node.js 22.9+ (Node 24 recommended).

```sh
cd api
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000. The Express server serves `web/` and the API on the same origin. For a mock-only preview, open `web/index.html` directly; live features require the server.

## What works

- Dashboard: counts derived from saved prospects and open tasks.
- Discover: mock category filter or live Google Places search (or optional OpenStreetMap) by coordinates, category and 100–5,000 meter radius. Boston coordinates are prefilled; there is no city geocoder yet.
- Business Details: website link, explicit mock scores, save to pipeline, optional live mobile PageSpeed analysis for live listings.
- Pipeline: stage selectors and browser-local persistence, except Google Places content, which stays in session memory. Clear browser site storage to reset sample data.
- Tasks: add and complete tasks for the current session.

Fictional initial businesses and invented scores are labeled. A missing website tag means only that the data source has no listed website. No automated prospect ranking is claimed. No real outreach is sent. External fonts are optional; system fonts provide a fallback.

## API proof of concept

Separate Node/Express code lives in `api/`; the frontend has no dependencies.

- `GET /api/health`
- `GET /api/discover?lat=42.3601&lon=-71.0589&radius=1500&industry=cafe`
- `POST /api/analyze` with JSON `{"url":"https://example.com"}`

`BUSINESS_PROVIDER=google` is the default; set `GOOGLE_PLACES_API_KEY` in `api/.env`. Enable Places API (New) and billing in your Google Cloud project. Restrict the server key to Places API (New), add suitable server restrictions, and set quota alerts. Never paste keys into chat or frontend files. Restart after editing `.env`.

The integration uses Nearby Search (New), a 20-result limit and an explicit field mask for IDs, names, addresses, websites, map links and attribution. Requesting website fields affects the billed SKU; check current Google pricing before live use. No live Google requests were made without your key.

Set `BUSINESS_PROVIDER=overpass` for the optional keyless provider; `OVERPASS_URL` configures its endpoint. Categories map to OSM restaurant/cafe amenities and hairdresser shops. OSM results are capped at 30 and require a name. Google Places maps salons to `hair_salon`. Live results show OpenStreetMap attribution; preserve it and review ODbL obligations when expanding storage or publishing.

PageSpeed uses Google's fixed HTTPS endpoint with mobile performance, accessibility and SEO categories. It returns Lighthouse lab scores, not a guarantee of user experience or commercial need. Empty category scores stay null. Requests time out; failures are shown without replacing them with mock results.

Set `PAGESPEED_API_KEY` in `api/.env` for your own enabled Google project and quota. It may work without a key for initial trials, subject to Google limits. The key is attached only by the server and never returned to the browser. `.env` files and dependencies are ignored by Git; `.env.example` contains no secrets. Do not log upstream request URLs containing keys. Restrict the key to PageSpeed Insights and suitable server restrictions; monitor quotas in Google Cloud. Rotate any accidentally exposed key.

This server binds to loopback only. It has input validation, a shared 10-request/minute budget, one analysis at a time, request size limits and upstream timeouts. It never fetches submitted websites directly: it passes validated HTTPS URLs to PageSpeed. Hostname validation is a basic guard, not DNS or redirect validation. Before public deployment add authentication, per-user rate limits, caching, stronger abuse controls, deployment secrets and provider usage-policy review. Do not expose this development server publicly.

## Verify

```sh
cd api
npm test
```

Tests use stubbed upstream responses: validation, normalization, missing scores and provider errors. Live calls need internet access and available provider quota. Provider docs:
- https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL
- https://developers.google.com/speed/docs/insights/v5/get-started

## Suggested next steps

1. Walk mentors through Discover → Business Details → Save → Pipeline → Tasks using the mock data.
2. Configure your Google key, try a small live search, then analyze one real website with a configured PageSpeed key.
3. Validate Google coverage, request costs and usefulness with mentors.
4. Add city search, durable prospect/task storage and notes after validating the core workflow.

## Files

`web/index.html`, `web/style.css`, `web/app.js`: responsive vanilla frontend.
`api/server.js`: local server and API routes.
`api/providers.js`: discovery and analysis integration boundary.
`api/.env.example`: server configuration template.

## Google data before launch

Google listing content is held only in session memory and excluded from browser-local persistence. Production CRM storage should retain place IDs and your own notes/stages, then retrieve permitted content as needed. The draft shows compact Google Maps text attribution and any returned third-party attribution; install the official logo asset for a full production layout. Before public release, provide your app’s public Terms and Privacy pages and review Google's policies for your account/region and intended prospecting use. No photos or reviews are requested.

- Nearby Search: https://developers.google.com/maps/documentation/places/web-service/nearby-search
- Attribution and storage policies: https://developers.google.com/maps/documentation/places/web-service/policies
