const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const MODELS = [
    { label: 'ERNIE', id: 'baidu/ernie-5.5-flash-preview:free' },
    { label: 'Nemotron', id: 'nvidia/nemotron-3.5-super-vl:free' }
]
const PARTICLE = { label: 'Particle', id: 'particle-ai/particle-1:free' }
const PROJECT_ROOT = path.join(__dirname, '..')
const hash = value => createHash('sha256').update(value).digest('hex')
const inputHash = input => hash(JSON.stringify({ businessName: input.businessName, facts: input.facts }))

function caseFolder(projectRoot, label) {
    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(label || '')) throw new Error('Use a case label of up to 50 lowercase letters, numbers, and hyphens.')
    return path.join(projectRoot, 'audit-comparisons', label)
}

function validateInput(input) {
    if (typeof input?.businessName !== 'string' || !input.businessName.trim() || input.businessName.length > 200 ||
        !Array.isArray(input.facts) || !input.facts.length || input.facts.length > 32 ||
        input.facts.some(fact => typeof fact?.id !== 'string' || !/^F\d+$/.test(fact.id) ||
            typeof fact.text !== 'string' || !fact.text.trim() || fact.text.length > 1500) ||
        new Set(input.facts.map(fact => fact.id)).size !== input.facts.length ||
        input.facts.reduce((total, fact) => total + fact.text.length, 0) > 32000) {
        throw new Error('The snapshot must contain a business name and bounded, uniquely identified facts.')
    }
}

function redact(value) {
    const key = process.env.OPENROUTER_API_KEY?.trim()
    return String(value).replaceAll(key || '\u0000', '[redacted]')
        .replace(/\bsk-[A-Za-z0-9_-]+\b/g, '[redacted]')
        .replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [redacted]')
}

function safeData(value) {
    return JSON.parse(JSON.stringify(value, (name, item) => typeof item === 'string' ? redact(item) : item))
}

async function prepareFolder(projectRoot, label) {
    const folder = caseFolder(projectRoot, label)
    await fs.mkdir(folder, { recursive: true, mode: 0o700 })
    // Keep local snapshots/reports out of Git without editing the app's .gitignore.
    try { await fs.writeFile(path.join(projectRoot, 'audit-comparisons', '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 }) }
    catch (error) { if (error.code !== 'EEXIST') throw error }
    return folder
}

async function saveSnapshot({ label, businessName, facts, source, projectRoot = PROJECT_ROOT }) {
    const input = safeData({ businessName: businessName.trim(), facts: facts.map(({ id, text }) => ({ id, text })) })
    validateInput(input)
    const folder = await prepareFolder(projectRoot, label)
    const client = await fs.readFile(path.join(projectRoot, 'config', 'openrouter.js'))
    const snapshot = {
        formatVersion: 1, source, capturedAt: new Date().toISOString(),
        ...input, inputHash: inputHash(input), clientHash: hash(client)
    }
    const filename = path.join(folder, 'evidence.json')
    try { await fs.writeFile(filename, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx', mode: 0o600 }) }
    catch (error) {
        if (error.code === 'EEXIST') throw new Error('That snapshot already exists. Compare it as-is or capture under a new case label.')
        throw error
    }
    return { filename, snapshot }
}

async function capture({ websiteUrl, businessName, label, projectRoot = PROJECT_ROOT }, dependencies = {}) {
    caseFolder(projectRoot, label)
    if (typeof businessName !== 'string' || !businessName.trim() || businessName.trim().length > 200) throw new Error('Provide a business name of 1–200 characters.')
    // Stop before fetching when a frozen case already exists.
    try { await fs.access(path.join(caseFolder(projectRoot, label), 'evidence.json')); throw new Error('That snapshot already exists. Compare it as-is or use a new label.') }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    const collect = dependencies.collect || require('../config/website-evidence')
    const buildFacts = dependencies.buildFacts || require('../config/website-audit').buildAuditFacts
    const homepage = await collect(websiteUrl)
    const facts = buildFacts(homepage, { mobile: null, desktop: null }, { pageSpeedRequested: false })
    return saveSnapshot({ label, businessName, facts, projectRoot,
        source: { kind: 'real-homepage-content-only', url: homepage.url, collectedAt: homepage.collectedAt } })
}

async function sampleIncomplete({ projectRoot = PROJECT_ROOT, label = 'incomplete' } = {}) {
    return saveSnapshot({ projectRoot, label, businessName: 'Invented Elm Plumbing',
        source: { kind: 'invented-incomplete-inspection', note: 'No real website was fetched.' },
        facts: [
            { id: 'F1', text: 'Invented business listing: Elm Plumbing is a plumbing business in Boston. The owner has not confirmed the website goal.' },
            { id: 'F2', text: 'In this invented inspection, the collection tool timed out. The cause is unknown. This does not establish that the website is offline, slow, or broken for visitors.' },
            { id: 'F3', text: 'No homepage HTML, headings, metadata, links, reviews, screenshots, or PageSpeed measurements are available. The presence or absence of website elements has not been established. No website strengths or defects can be confirmed from this evidence.' }
        ] })
}

const md = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_{}\[\]()!|#]/g, '\\$&').replace(/[\r\n]+/g, ' ')
function evidenceMarkdown(snapshot) {
    const lines = ['## Original evidence', '', `Source: ${md(snapshot.source.kind)}${snapshot.source.url ? ` — ${md(snapshot.source.url)}` : ''}`, '']
    for (const fact of snapshot.facts) lines.push(`**${md(fact.id)}**`, '', md(fact.text), '')
    return lines.join('\n') + '\n'
}

async function loadBaseline(folder, snapshot, validateReport) {
    const runs = (await fs.readdir(folder, { withFileTypes: true }))
        .filter(entry => entry.isDirectory() && entry.name.startsWith('run-')).map(entry => entry.name).sort().reverse()
    for (const run of runs) {
        const filename = path.join(folder, run, 'ernie.json')
        try {
            if ((await fs.stat(filename)).size > 150000) continue
            const saved = JSON.parse(await fs.readFile(filename, 'utf8'))
            if (saved.status !== 'ok' || saved.requestedModel !== MODELS[0].id || !Number.isFinite(saved.seconds)) continue
            let verification = 'result_hashes'
            if (saved.inputHash !== undefined || saved.clientHash !== undefined) {
                if (saved.inputHash !== snapshot.inputHash || saved.clientHash !== snapshot.clientHash) continue
            } else {
                // Original runner versions did not stamp hashes into ernie.json.
                // Match the recorded hashes, or the exact saved evidence block
                // when the Markdown's two hash header lines were removed.
                const markdownFile = path.join(folder, run, 'comparison.md')
                if ((await fs.stat(markdownFile)).size > 250000) continue
                const markdown = (await fs.readFile(markdownFile, 'utf8')).replace(/\r\n/g, '\n')
                const evidenceHash = markdown.match(/^Evidence hash: `([a-f0-9]{64})`$/m)?.[1]
                const clientHash = markdown.match(/^Client hash: `([a-f0-9]{64})`$/m)?.[1]
                if (evidenceHash || clientHash) {
                    if (evidenceHash !== snapshot.inputHash || clientHash !== snapshot.clientHash) continue
                    verification = 'legacy_markdown_hashes'
                } else {
                    const marker = '## Original evidence\n'
                    const start = markdown.lastIndexOf(marker)
                    if (start < 0 || markdown.slice(start).trimEnd() !== evidenceMarkdown(snapshot).trimEnd()) continue
                    // Same-case legacy output: evidence is checked directly;
                    // the client version comes from the frozen snapshot whose
                    // guard the original runner enforced before its requests.
                    verification = 'legacy_evidence_and_snapshot_client'
                }
            }
            const report = validateReport(saved.report, snapshot.facts)
            const originalWarnings = Array.isArray(saved.report.reviewWarnings)
                ? saved.report.reviewWarnings.filter(item => typeof item === 'string' && item.length <= 1000).slice(0, 10) : []
            report.reviewWarnings = [...new Set([...originalWarnings, ...(report.reviewWarnings || [])])]
            return safeData({
                label: 'ERNIE', requestedModel: MODELS[0].id, reportedModel: saved.reportedModel || 'not recorded',
                status: 'ok', seconds: saved.seconds, reportedCost: typeof saved.reportedCost === 'number' ? saved.reportedCost : null,
                report, cached: true, sourceRun: run, baselineVerification: verification,
                inputHash: snapshot.inputHash, clientHash: snapshot.clientHash
            })
        } catch { /* Skip incomplete, failed, or incompatible saved runs. */ }
    }
    throw new Error('No matching successful ERNIE report was found for this snapshot. No model request was made. Keep the original run files with their evidence; do not recapture or regenerate automatically.')
}

function comparisonMarkdown(snapshot, results) {
    const lines = [
        `# Audit comparison: ${md(snapshot.businessName)}`, '',
        `Evidence hash: \`${snapshot.inputHash}\``, `Client hash: \`${snapshot.clientHash}\``, '',
        'Both models received the same saved facts, prompt, schema, and generation settings. Only the requested model changed. Timing includes request and local validation. A single pair of runs does not establish a reliable speed ranking.', '',
        '## Review', '',
        'For each report, record: unsupported factual claims; citations that do not support the full statement; usefulness and specificity of proposed work; and whether uncertainty is handled honestly. Fewer priorities are appropriate when evidence is weak. Check the original evidence below.', ''
    ]
    for (const result of results) {
        lines.push(`## ${result.label}`, '', `Requested model: ${md(result.requestedModel)}`, '', `Status: ${result.status}; elapsed: ${result.seconds}s; reported cost: ${result.reportedCost === null ? 'not supplied' : `$${result.reportedCost}`}`, '')
        if (result.cached) lines.push(`Reused saved result from ${md(result.sourceRun)}. No new ERNIE request was made; its time and reported cost belong to that earlier run.`, '', `Baseline verification: ${md(result.baselineVerification)}.`, '')
        if (result.status === 'error') { lines.push(`Error: ${md(result.error)}`, ''); continue }
        const report = result.report
        lines.push(`Serving model: ${md(result.reportedModel)}`, '', '### Summary', '', md(report.summary), '', '### Top priorities', '')
        if (!report.topPriorities.length) lines.push('No supported priorities returned.', '')
        for (const item of report.topPriorities) lines.push(
            `**${md(item.title)}** — ${md(item.category)}`, '',
            `Observation: ${md(item.finding)}`, '', `Business relevance: ${md(item.whyItMatters)}`, '',
            `Suggested work: ${md(item.recommendation)}`, '', `Evidence: ${md(item.evidenceIds.join(', '))}`, '')
        lines.push('### Category assessments', '')
        for (const section of report.sections) lines.push(`**${md(section.category)} — ${md(section.status)}**`, '',
            `Observation: ${md(section.observation)}`, '', `Assessment: ${md(section.assessment)}`, '', `Evidence: ${md(section.evidenceIds.join(', ') || 'none')}`, '')
        lines.push('### Strengths', '')
        for (const item of report.strengths) lines.push(`- ${md(item.finding)} — ${md(item.evidenceIds.join(', '))}`)
        lines.push('', '### Limitations and review warnings', '')
        for (const item of [...report.limitations, ...(report.reviewWarnings || [])]) lines.push(`- ${md(item)}`)
        lines.push('')
    }
    return lines.join('\n') + '\n' + evidenceMarkdown(snapshot)
}

async function compare({ label, challenger = null, projectRoot = PROJECT_ROOT, onProgress = () => {} }, dependencies = {}) {
    if (challenger !== null && challenger !== 'particle') throw new Error('The only additional challenger is particle. No model request was made.')
    const folder = caseFolder(projectRoot, label)
    const filename = path.join(folder, 'evidence.json')
    if ((await fs.stat(filename)).size > 150000) throw new Error('The snapshot exceeds the size limit.')
    const snapshot = JSON.parse(await fs.readFile(filename, 'utf8'))
    validateInput(snapshot)
    if (!snapshot.source || typeof snapshot.source.kind !== 'string') throw new Error('The snapshot source metadata is missing or invalid.')
    if (snapshot.formatVersion !== 1 || snapshot.inputHash !== inputHash(snapshot)) throw new Error('The snapshot was changed or is invalid. Capture a new case before comparing.')
    if (snapshot.clientHash !== hash(await fs.readFile(path.join(projectRoot, 'config', 'openrouter.js')))) {
        throw new Error('config/openrouter.js changed after capture. Capture under a new label so both comparisons use a clearly versioned prompt.')
    }
    if (!process.env.OPENROUTER_API_KEY?.trim()) throw new Error('OPENROUTER_API_KEY is missing from .env.')
    const generate = dependencies.generate || require('../config/openrouter')
    const baseline = challenger ? await loadBaseline(folder, snapshot,
        dependencies.validateReport || require(path.join(projectRoot, 'config', 'openrouter.js')).validateReport) : null
    const requestedModels = challenger ? [PARTICLE] : MODELS
    const runFolder = path.join(folder, `run-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`)
    await fs.mkdir(runFolder, { mode: 0o700 })
    const previousModel = process.env.OPENROUTER_MODEL
    const results = baseline ? [baseline] : []
    if (baseline) {
        await fs.writeFile(path.join(runFolder, 'ernie.json'), JSON.stringify(baseline, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
        onProgress(`Reusing ERNIE from ${baseline.sourceRun}; no new ERNIE request.`)
    }
    try {
        // Sequential and deliberate: exactly one attempt per model, no retry.
        // This process-only override never edits .env or the running Express app.
        for (const model of requestedModels) {
            process.env.OPENROUTER_MODEL = model.id
            onProgress(`Requesting ${model.label}: ${model.id}`)
            const started = performance.now()
            let result
            try {
                const response = await generate({ businessName: snapshot.businessName, facts: structuredClone(snapshot.facts) })
                result = { label: model.label, requestedModel: model.id, reportedModel: response.model, status: 'ok',
                    reportedCost: typeof response.usage?.cost === 'number' ? response.usage.cost : null, report: response.report }
            } catch (error) {
                result = { label: model.label, requestedModel: model.id, status: 'error', reportedCost: null,
                    error: redact(error.message).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ').slice(0, 4000) }
            }
            result.seconds = Number(((performance.now() - started) / 1000).toFixed(1))
            result.inputHash = snapshot.inputHash
            result.clientHash = snapshot.clientHash
            result.cached = false
            result = safeData(result)
            results.push(result)
            await fs.writeFile(path.join(runFolder, `${model.label.toLowerCase()}.json`), JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
            onProgress(`${model.label}: ${result.status}, ${result.seconds}s`)
        }
    } finally {
        if (previousModel === undefined) delete process.env.OPENROUTER_MODEL
        else process.env.OPENROUTER_MODEL = previousModel
    }
    await fs.writeFile(path.join(runFolder, 'comparison.md'), comparisonMarkdown(snapshot, results), { flag: 'wx', mode: 0o600 })
    return { runFolder, results }
}

async function main() {
    require('dotenv').config({ path: process.env.WEBSEEK_ENV_FILE || path.join(PROJECT_ROOT, '.env'), quiet: true })
    const [command, ...args] = process.argv.slice(2)
    if (command === 'capture' && args.length === 3) {
        const result = await capture({ websiteUrl: args[0], businessName: args[1], label: args[2] })
        console.log(`Saved evidence: ${result.filename}\nNo AI or PageSpeed requests were made.`)
    } else if (command === 'sample' && [1, 2].includes(args.length) && args[0] === 'incomplete') {
        const result = await sampleIncomplete({ label: args[1] || 'incomplete' })
        console.log(`Saved invented example: ${result.filename}\nNo website, AI, or PageSpeed requests were made.`)
    } else if (command === 'compare' && (args.length === 1 || (args.length === 3 && args[1] === '--model' && args[2] === 'particle'))) {
        const result = await compare({ label: args[0], challenger: args.length === 3 ? 'particle' : null, onProgress: message => console.log(message) })
        console.log(`Comparison saved: ${path.join(result.runFolder, 'comparison.md')}`)
        if (result.results.some(item => item.status === 'error')) process.exitCode = 1
    } else {
        throw new Error('Usage:\n  node scripts/compare-audit-models.js capture "https://website.com/" "Business name" case-label\n  node scripts/compare-audit-models.js sample incomplete [case-label]\n  node scripts/compare-audit-models.js compare case-label [--model particle]')
    }
}

module.exports = { capture, sampleIncomplete, compare, loadBaseline }
if (require.main === module) main().catch(error => {
    console.error(redact(error.message))
    console.error('No automatic retry or paid-model fallback was made.')
    process.exitCode = 1
})
