# SkillCraft PH frontend

This React/Vite workspace provides the student and instructor portals and communicates with the Express API using same-origin `/api` requests and an HttpOnly session cookie.

Run the full application from the project root using `npm.cmd run dev`. The Vite server proxies API requests to `http://127.0.0.1:4000`; start the backend and configure its SQLite database and administrator as described in the root [README](../README.md).

Standalone frontend commands from this directory:

```powershell
npm.cmd run dev
npm.cmd run lint
npm.cmd run build
```
