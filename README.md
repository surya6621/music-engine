# Music App

A Vite frontend plus a Node backend for a shared music library.

## What works now

- Login and signup.
- The first account created becomes `admin`; later accounts are `listener`.
- Admin users can upload audio files to the backend.
- Everyone can fetch and stream the shared music list.
- Logged-in users can write comments on each uploaded music file.
- The frontend refreshes the backend library every 45 seconds.
- Search, play, pause, previous, next, seek, and play all.

## Where to learn the code

- `frontend/src/main.js`: page HTML, login/signup, upload, fetch, player, and comments logic.
- `frontend/src/styles.css`: styles for each visible component.
- `backend/server.js`: backend APIs for auth, uploads, music fetch, streaming, and comments.
- `backend/data/`: generated users, uploaded songs, and comments when the backend runs.

## Run it

Install dependencies once:

```bash
npm install
```

Start the backend in one terminal:

```bash
npm run backend
```

Start the Vite frontend in another terminal:

```bash
npm run dev
```

Open the Vite URL, usually `http://localhost:5173`.

## Backend data

The backend stores users, track metadata, and uploaded audio in `backend/data/`. That folder is created automatically and ignored by git.

## Notes

- Passwords are hashed with Node crypto before being saved.
- The simple in-memory session tokens reset when the backend restarts, so log in again after a restart.
- Uploads are limited to 80 MB per file in `backend/server.js`.
