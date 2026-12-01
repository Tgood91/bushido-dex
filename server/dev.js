// Local API server for `npm run dev` (Vite proxies /api here). On Vercel, api/index.js serves the same app.
import app from './app.js';
const port = Number(process.env.API_PORT || 8787);
app.listen(port, () => console.log(`Bushido quote API on http://localhost:${port}`));
