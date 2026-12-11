# UniLink 2.0 — Architecture & Deployment Guide

## 1. Architecture Overview
UniLink 2.0 is built as a modular monolith in TypeScript:
- **Frontend (`src/`)**: React 19 + Tailwind CSS v4 mobile-first SPA with a centralized API client (`src/services/api.ts`) holding tokens strictly in memory and a WebSocket realtime client (`src/services/ws.ts`).
- **Backend (`server.ts` & `server/modules/`)**: Express REST API + `ws` WebSocket server on port `3000` organized into isolated domain routers:
  - `auth`: Scrypt password hashing, HMAC-SHA256 access tokens, rotating refresh tokens with reuse detection, email verification, password reset, device session management, and one-time Super Admin bootstrap.
  - `social`: Multi-university directory (Universities -> Faculties -> Departments -> Programmes -> Courses), ranked feed, media posts, reactions, nested comments, reposts, bookmarks, follow/connection workflows, and content reporting.
  - `messaging`: Participant-authorized 1-to-1 & group messaging, WebSocket push, typing indicators, read receipts, online presence, and notification preferences.
  - `ecosystem`: Campus Marketplace (listings, expiration, saved items), Academic Library (course-tagged notes, past questions, downloadable packs, ratings, optional Gemini Study Assistant at `/api/ai/study`), Career Opportunities, and Campus News & Events.
  - `engagement`: Interactive branching StoryMode, low-bandwidth Podcasts with playable audio & progress persistence, and Campus Challenges with anti-duplicate submissions/votes.
  - `admin`: Role-based access control (`student`, `moderator`, `university_admin`, `super_admin`) with university-scoped data isolation, verification approvals, report moderation, user suspension, and audit logs.

## 2. Database & Migrations (`server/db/`)
Normalized relational schema (`server/db/schema.ts`) persisted atomically to `.data/unilink-store.json` via serialized temp-file + rename commits (`server/db/store.ts`) with migration tracking (`migrationsApplied`).

## 3. Environment & Running
1. Install dependencies: `npm install`
2. Development server (API + WebSocket + Vite): `npm run dev`
3. Run automated integration tests: `npm test`
4. Type-check & build production bundle: `npm run lint && npm run build`
5. Start production server: `NODE_ENV=production npm start`
