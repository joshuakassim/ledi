# Ledi

A calm, private cycle-syncing & handwritten note-sharing PWA with strict role-based privacy (phase & mood tags only for partner) and live homescreen widget endpoints for iOS (Scriptable) and Android (KWGT).

## Deploy
- **Backend (Render):** Root Directory `server`, Build `npm install`, Start `node server.js`. Set `JWT_SECRET` and `CLIENT_ORIGIN` (your Vercel URL).
- **Frontend (Vercel):** Root Directory `client`, Environment Variable `VITE_API_URL=https://<your-render-service>.onrender.com`.
