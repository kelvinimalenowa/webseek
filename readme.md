# 🔎 WebSeek

**Discover businesses. Find website opportunities. Connect with your next client.**

WebSeek is a full-stack prospecting application that helps freelance web developers discover businesses, review their websites, and organize potential clients in one place.

Built with Node.js, Express, MongoDB, and EJS, WebSeek integrates SerpApi for business discovery and Google's PageSpeed Insights API to analyze website performance, SEO, and accessibility on mobile and desktop.

## 🔗 Live Application

[Explore WebSeek](https://webseek.onrender.com/)

<!-- Add a Project Preview section here when a current screenshot is available. -->

## Features

- **User Authentication:** Sign up, log in, and access your own saved prospects with persistent sessions.
- **Business Discovery:** Search for businesses by location and industry using Google Maps results through SerpApi.
- **Saved Prospects:** Save businesses to your personal prospect list and open their individual business pages.
- **Website Analysis:** Analyze mobile and desktop performance, SEO, and accessibility with one request from the business page.
- **Specific Findings:** Review SEO and accessibility issues, with links explaining how to address them.
- **Visual Scores:** View animated score gauges with WebSeek's green, yellow, and red color bands.
- **Prospect Stages:** Track businesses as New, Contacted, Interested, Won, or Lost, and filter your saved list by status.
- **Client Notes:** Save research, observations, and proposal ideas for each business.
- **Dashboard Overview:** View prospect counts by stage and your most recently saved businesses.
- **Prospect Management:** Delete saved prospects, including their notes and analysis.
- **Responsive Design:** Custom cream, purple, and pale blue interface with shared navigation across the workspace.

## Tech Stack

### Frontend

- HTML5
- CSS3
- JavaScript
- EJS
- SVG score gauges and CSS animations

### Backend

- Node.js
- Express.js
- MongoDB
- Mongoose
- bcrypt
- express-session and connect-mongo
- markdown-it

### APIs & Deployment

- SerpApi — Google Maps business search
- Google PageSpeed Insights API — Lighthouse website analysis
- MongoDB Atlas
- Render

## Credits & Acknowledgments

- **[FreeFrontend](https://freefrontend.com/)** — The dashboard example shared during development inspired the sidebar and workspace layout, adapted to WebSeek's theme and functionality.
- **[SerpApi](https://serpapi.com/)** — Used to retrieve business listings, addresses, categories, and available website links.
- **[Google PageSpeed Insights](https://developers.google.com/speed/docs/insights/v5/get-started)** — Used to retrieve mobile and desktop Lighthouse scores and audit findings.
- WebSeek is my Demo Day project, built step by step with automated assistance for portions of the application logic, EJS templates, and CSS.

## How It Works

1. **Create an account** and log in to your workspace.
2. **Search Discover** by entering a location and an optional industry or business type.
3. **Review business results** and save potential clients to your prospects list.
4. **Open a saved business** to see its information and manage its stage.
5. **Analyze its website** to retrieve mobile and desktop scores, along with specific SEO and accessibility findings.
6. **Add client notes** to organize your research and prepare for outreach.
7. **Track your progress** through the dashboard and status filters.

Analysis results are saved with the prospect. Scores describe the tested page and device conditions; they are not search-engine rankings. WebSeek's display colors use green for 80–100, yellow for 60–79, and red below 60.

## Running Locally

Use Node.js 24 and your own MongoDB Atlas database and API credentials.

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
   ```

   Allow your development machine to connect to your Atlas database. Keep `.env` out of Git; API keys are loaded on the server.

3. Start the server:

   ```bash
   npm start
   ```

4. Visit `http://localhost:3001` and create an account.

Business search and website analysis require internet access and available API quota. Website analysis runs for both devices and may take up to 90 seconds.

## Future Improvements

- Add website screenshot previews to saved business pages.
- Move stage management into the business information section.
- Add follow-up tasks and reminders for outreach.
- Allow users to dismiss businesses that are not a good fit.
- Explore automatically analyzing websites when a prospect is saved.
- Continue refining the interface and business detail layout.
