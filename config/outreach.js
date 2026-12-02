// Builds a first-draft outreach email from a prospect and its saved audit.
// A plain template fill: no AI call, so it's instant and predictable.

const MAX_REASON = 180

// First sentence of a longer explanation, trimmed at a word boundary.
function firstSentence(text, max = MAX_REASON) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim()
    if (!clean) return ''
    const sentence = clean.match(/^.*?[.!?](?=\s|$)/)?.[0] || clean
    if (sentence.length <= max) return sentence
    return sentence.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

function withPeriod(text) {
    const clean = String(text || '').trim()
    return /[.!?]$/.test(clean) ? clean : `${clean}.`
}

function siteLabel(website) {
    try {
        const url = new URL(website)
        return url.hostname.replace(/^www\./, '')
    } catch { return '' }
}

function buildOutreachDraft({ prospect, sender = {} }) {
    const name = prospect.name || 'your business'
    const contactFirst = String(prospect.contact?.name || '').trim().split(/\s+/)[0]
    const greeting = contactFirst ? `Hi ${contactFirst},` : 'Hi there,'
    const senderFirst = String(sender.firstName || '').trim()
    const signature = [sender.firstName, sender.lastName].map(part => String(part || '').trim()).filter(Boolean).join(' ')
    const intro = senderFirst ? `I'm ${senderFirst}, a local web developer.` : `I'm a local web developer.`
    const site = siteLabel(prospect.website)
    const report = prospect.websiteAudit?.report?.version === 2 ? prospect.websiteAudit.report : null
    const priorities = (report?.topPriorities || []).slice(0, 2)
    const ask = 'Would you be open to a quick 15 minute call this week?'
    const closing = ['Thanks,', signature || senderFirst].filter(Boolean).join('\n')

    let subject, middle
    if (!site) {
        subject = `A website for ${name}`
        middle = `I noticed ${name} doesn't have a website listed. A simple, fast site helps new customers find you and see your hours, services and contact details. I'd be happy to show you what that could look like.`
    } else if (priorities.length) {
        subject = priorities.length === 2 ? `Two quick wins for ${name}'s website` : `A quick win for ${name}'s website`
        const lines = priorities.map((priority, index) => {
            const reason = firstSentence(priority.whyItMatters)
            const number = priorities.length > 1 ? `${index + 1}. ` : ''
            return `${number}${withPeriod(priority.title)}${reason ? ` ${reason}` : ''}`
        })
        middle = [
            `I took a look at ${site} and found ${priorities.length === 2 ? 'a couple of things' : 'one thing'} that may be costing you customers:`,
            lines.join('\n'),
            `${priorities.length === 2 ? 'Both are' : "It's"} fixable, and I'd be happy to walk you through what I found.`
        ].join('\n\n')
    } else {
        subject = `Ideas for ${name}'s website`
        middle = `I took a look at ${site} and have a few ideas for helping it bring in more customers, especially on phones. I'd be happy to walk you through them.`
    }

    return {
        to: prospect.contact?.email || '',
        subject,
        body: [greeting, `${intro} ${middle}`, ask, closing].join('\n\n'),
        hasAudit: Boolean(report), hasWebsite: Boolean(site), priorityCount: priorities.length
    }
}

function mailtoHref({ to = '', subject = '', body = '' }) {
    const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?${query}`
}

module.exports = { buildOutreachDraft, mailtoHref, firstSentence }
