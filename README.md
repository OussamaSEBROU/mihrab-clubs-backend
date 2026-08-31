# Mihrab Clubs Backend

Real-time reading groups backend for the Mihrab Sanctuary app.

## Stack
- **Express.js** — HTTP server
- **Mongoose** — MongoDB ODM
- **Socket.IO** — Real-time messaging
- **JWT** — Authentication
- **Helmet** — Security headers
- **Rate Limiting** — DDoS protection

## Setup

### 1. MongoDB Atlas (Free Tier)
1. Go to [mongodb.com/atlas](https://www.mongodb.com/atlas)
2. Create a free cluster (M0 Sandbox)
3. Create a database user
4. Whitelist `0.0.0.0/0` for Render access
5. Get the connection string

### 2. Environment Variables
Copy `.env.example` to `.env` and fill in:
```
MONGO_URI=mongodb+srv://user:pass@cluster.mongodb.net/mihrab_clubs
JWT_SECRET=your_strong_random_secret_min_32_chars
PORT=5000
```

### 3. Deploy to Render
1. Push this folder to a GitHub repo
2. Create a new **Web Service** on Render
3. Connect the GitHub repo
4. Set environment variables in Render dashboard
5. Build command: `npm install`
6. Start command: `npm start`
7. Copy the Render URL (e.g., `https://mihrab-clubs.onrender.com`)

### 4. Test
```bash
curl https://YOUR-RENDER-URL.onrender.com/api/health
```

## API Endpoints

### Auth
- `POST /api/auth/register` — Register with deviceId + nickname
- `POST /api/auth/verify` — Verify token
- `POST /api/auth/recover` — Recover account with recovery code
- `PUT /api/auth/profile` — Update profile
- `GET /api/auth/me` — Get current user

### Groups
- `POST /api/groups` — Create group
- `GET /api/groups/mine` — My groups
- `GET /api/groups/:id` — Group details
- `PUT /api/groups/:id` — Update group
- `DELETE /api/groups/:id` — Delete group

### Members
- `GET /api/groups/:id/members` — List members
- `PUT /api/groups/:id/members/:userId/role` — Change role
- `DELETE /api/groups/:id/members/:userId` — Remove member
- `PUT /api/groups/:id/members/:userId/mute` — Mute
- `PUT /api/groups/:id/members/:userId/ban` — Ban
- `POST /api/groups/:id/members/leave` — Leave group

### Invites
- `POST /api/invites/:groupId/create` — Create invite
- `GET /api/invites/preview/:token` — Preview (no auth)
- `POST /api/invites/join/:token` — Join via invite
- `DELETE /api/invites/:groupId/revoke/:inviteId` — Revoke

### Messages
- `GET /api/groups/:id/messages` — List (paginated)
- `POST /api/groups/:id/messages` — Send
- `PUT /api/groups/:id/messages/:msgId` — Edit
- `DELETE /api/groups/:id/messages/:msgId` — Delete
- `POST /api/groups/:id/messages/:msgId/pin` — Pin/unpin
- `POST /api/groups/:id/messages/:msgId/react` — React

### Book
- `GET /api/groups/:id/book` — Get book info
- `PUT /api/groups/:id/book` — Set book
- `DELETE /api/groups/:id/book` — Remove book

### Stages & Quotes & Audit
- CRUD for stages, quotes, and audit log under `/api/groups/:id/`
