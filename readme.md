# 🔎 WebSeek

**Discover businesses. Find website opportunities. Connect with your next client.**

WebSeek is a full-stack prospecting CRM for freelance web developers. It finds local businesses, audits their websites, and tracks each one from first contact to a won deal.

Built with Node.js, Express, MongoDB, and EJS. It uses SerpApi for business discovery, Google PageSpeed Insights for mobile and desktop scores, and OpenRouter to write an evidence-based website report.

## 🔗 Live Application

[Explore WebSeek](https://webseek.onrender.com/). Click **Try the demo** on the login page to get your own private copy of sample data. No account needed.

## Project Preview

![WebSeek Today dashboard with follow-ups, a pipeline bar, and prospects going quiet](assets/today-dashboard.jpg)

## Features

### Find and audit

- **Business Discovery:** Search for businesses by location and industry using Google Maps results through SerpApi, then save the good fits.
- **Website Audit:** One click inspects the business homepage, runs PageSpeed on mobile and desktop, and writes a report covering messaging, trust, conversion, SEO, performance, and accessibility.
- **Evidence-Based Reports:** Every finding cites the facts it came from. Reports list strengths and the top 3 priorities to fix, and are checked again before they're saved.
- **Visual Scores:** Animated score gauges for performance, SEO, and accessibility on both devices, with specific SEO and accessibility findings.

### Track the deal

- **Today Dashboard:** Follow-ups that are due or overdue, what's coming this week, prospects going quiet (no contact in 14 days), and a pipeline bar with open and won dollar totals.
- **Pipeline Table:** Every saved prospect with its stage, last contact, next follow-up, and estimated value. Filter by stage.
- **Prospect Stages:** Move businesses through New, Contacted, Interested, Won, and Lost.
- **Timeline:** Log emails, calls, meetings, and notes on each prospect. Stage changes are recorded automatically.
- **Follow-up Tasks:** Set due dates, then mark them done, edit them, or delete them.
- **Contact Details and Value:** Save a contact name, role, email, and phone, plus an estimated project value.
- **Draft Outreach:** Builds an email draft from the audit's top priorities. Open it in your email app or copy it, then log it on the timeline with a follow-up.

### Accounts and demo

- **User Authentication:** Sign up and log in with hashed passwords and sessions stored in MongoDB.
- **Try the Demo:** Each visitor gets a private copy of 15 sample businesses. It's deleted when they log out, or after 2 hours.

## Tech Stack

### Frontend

- HTML5, CSS3, and JavaScript
- EJS templates and partials
- SVG score gauges and CSS animations

### Backend

- Node.js and Express
- MongoDB and Mongoose
- bcrypt
- express-session and connect-mongo
- parse5 (reads homepage HTML for the audit)
- markdown-it

### APIs and Deployment

- SerpApi for Google Maps business search
- Google PageSpeed Insights API for Lighthouse scores
- OpenRouter for the written website report
- MongoDB Atlas
- Render

## Credits & Acknowledgments

- **[FreeFrontend](https://freefrontend.com/):** The dashboard example shared during development inspired the sidebar and workspace layout, adapted to WebSeek's theme and functionality.
- **[SerpApi](https://serpapi.com/):** Used to retrieve business listings, addresses, categories, and available website links.
- **[Google PageSpeed Insights](https://developers.google.com/speed/docs/insights/v5/get-started):** Used to retrieve mobile and desktop Lighthouse scores and audit findings.
- **[OpenRouter](https://openrouter.ai/):** Its API is used to draft the written website reports from the collected homepage and PageSpeed evidence.

## How It Works

1. **Create an account,** or click **Try the demo.**
2. **Search Discover** with a location and an optional industry, then save businesses to your prospects.
3. **Open a prospect** and run a website audit.
4. **Review the report** and use Draft outreach to start the conversation.
5. **Log each touchpoint** on the timeline and set a follow-up.
6. **Check Today** each morning to see who needs attention.

### How the audit works

1. WebSeek fetches the business homepage. It blocks private network addresses, follows at most 3 redirects, and stops at 2 MB or 20 seconds.
2. PageSpeed runs on mobile and desktop at the same time. If one fails, the report still uses the other.
3. The facts from both steps are numbered and sent to the AI model with a strict response format. Every claim in the report has to cite a fact number. If the model is unavailable, busy, or returns a bad report, WebSeek tries up to two other free models.
4. WebSeek checks the report again before saving it, so a bad response never replaces a good report.

Scores describe the tested page and device conditions. They are not search-engine rankings. Score colors are green for 80 to 100, yellow for 60 to 79, and red below 60.

## Running Locally

Use Node.js 24 and your own MongoDB Atlas database and API keys.

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/kelvinimalenowa/webseek.git
   cd webseek
   npm install
   ```

2. Create a `.env` file in the project root with your own values:

   ```dotenv
   MONGO_URI=your-mongodb-connection-string
   SESSION_SECRET=replace-with-a-long-random-secret
   SERPAPI_API_KEY=your-serpapi-key
   PAGESPEED_API_KEY=your-pagespeed-insights-key
   OPENROUTER_API_KEY=your-openrouter-key
   OPENROUTER_MODEL=an-openrouter-model-id-ending-in-:free
   # Optional backups, tried in order if the main model fails
   OPENROUTER_FALLBACK_MODELS=backup-model:free,another-model:free
   DEMO_PASSWORD=password-for-the-shared-demo-login
   ```

   Allow your machine to connect to your Atlas database. Keep `.env` out of Git. API keys are only used on the server.

3. Start the server:

   ```bash
   npm start
   ```

4. Visit `http://localhost:3001` and create an account, or click **Try the demo.**

Business search and audits need internet access and API quota. An audit usually takes 30 to 90 seconds.

### Scripts

- `npm test` runs the automated tests.
- `node scripts/reset-demo.js` creates or refills the shared demo login (`demo@example.com`, password from `DEMO_PASSWORD`) with fresh sample data dated around today.

## Future Improvements

- Run an independent website audit on any URL without saving the business as a prospect first.
- Send outreach emails from inside WebSeek and log them automatically.
- Write outreach drafts with AI based on the full audit, not just a template.
- Allow users to dismiss businesses that are not a good fit.
- Explore automatically auditing websites when a prospect is saved.
