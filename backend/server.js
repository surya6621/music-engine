import { createServer } from "node:http";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const TRACKS_FILE = path.join(DATA_DIR, "tracks.json");
const PORT = Number(process.env.PORT || 4000);
const MAX_UPLOAD_BYTES = 80 * 1024 * 1024;
const audioExts = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus"]);
const sessions = new Map();

await ensureData();

// Main backend router: every frontend fetch request enters here first.
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "OPTIONS") return sendCors(res, 204);
    if (req.method === "POST" && url.pathname === "/api/signup") return signup(req, res);
    if (req.method === "POST" && url.pathname === "/api/login") return login(req, res);
    if (req.method === "GET" && url.pathname === "/api/me") return me(req, res);
    if (req.method === "GET" && url.pathname === "/api/tracks") return listTracks(res);
    if (req.method === "POST" && url.pathname === "/api/tracks") return uploadTrack(req, res);
    if (req.method === "POST" && url.pathname.startsWith("/api/tracks/") && url.pathname.endsWith("/comments")) {
      return addTrackComment(url.pathname.split("/")[3], req, res);
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/tracks/") && url.pathname.endsWith("/stream")) {
      return streamTrack(url.pathname.split("/")[3], req, res);
    }

    json(res, 404, { error: "Not found" });
  } catch (error) {
    console.error(error);
    json(res, 500, { error: "Server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Music backend listening on http://localhost:${PORT}`);
});

// Creates the backend data files the first time the app runs.
async function ensureData() {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await writeIfMissing(USERS_FILE, "[]");
  await writeIfMissing(TRACKS_FILE, "[]");
}

async function writeIfMissing(file, value) {
  try {
    await fs.access(file);
  } catch {
    await fs.writeFile(file, value);
  }
}

// Signup component API: first created account is admin, later accounts are listeners.
async function signup(req, res) {
  const body = await readJson(req);
  const username = clean(body.username);
  const password = String(body.password || "");
  if (username.length < 3 || password.length < 6) {
    return json(res, 400, { error: "Username needs 3 characters and password needs 6." });
  }

  const users = await readStore(USERS_FILE);
  if (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    return json(res, 409, { error: "Username already exists." });
  }

  const role = users.length === 0 ? "admin" : "listener";
  const user = { id: id(), username, role, passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
  users.push(user);
  await writeStore(USERS_FILE, users);
  const token = createSession(user);
  json(res, 201, publicAuth(user, token));
}

// Login component API: checks username/password and returns a temporary token.
async function login(req, res) {
  const body = await readJson(req);
  const username = clean(body.username);
  const password = String(body.password || "");
  const users = await readStore(USERS_FILE);
  const user = users.find((item) => item.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(password, user.passwordHash)) return json(res, 401, { error: "Invalid login." });
  const token = createSession(user);
  json(res, 200, publicAuth(user, token));
}

function me(req, res) {
  const user = getUser(req);
  json(res, 200, { user: user ? publicUser(user) : null });
}

// Library component API: sends all uploaded tracks and their comments to the frontend.
async function listTracks(res) {
  const tracks = await readStore(TRACKS_FILE);
  json(res, 200, { tracks: tracks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
}

// Admin upload component API: saves the audio file and its track metadata.
async function uploadTrack(req, res) {
  const user = getUser(req);
  if (!user) return json(res, 401, { error: "Please log in first." });
  if (user.role !== "admin") return json(res, 403, { error: "Only admin can upload music." });

  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > MAX_UPLOAD_BYTES) return json(res, 413, { error: "Upload is too large." });

  const parsed = await readMultipart(req);
  const file = parsed.files.file;
  if (!file) return json(res, 400, { error: "Choose an audio file." });

  const ext = path.extname(file.filename).toLowerCase();
  if (!audioExts.has(ext)) return json(res, 400, { error: "Unsupported audio file." });

  const trackId = id();
  const safeName = `${trackId}${ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, safeName), file.data);

  const cleanTitle = clean(parsed.fields.title) || path.basename(file.filename, ext);
  const cleanArtist = clean(parsed.fields.artist) || "Uploaded music";
  const tracks = await readStore(TRACKS_FILE);
  const track = {
    id: trackId,
    title: cleanTitle,
    artist: cleanArtist,
    filename: safeName,
    originalName: file.filename,
    size: file.data.length,
    mimeType: file.contentType || "audio/mpeg",
    uploadedBy: user.username,
    createdAt: new Date().toISOString(),
    comments: []
  };
  tracks.push(track);
  await writeStore(TRACKS_FILE, tracks);
  json(res, 201, { track });
}

// Comment component API: logged-in users can write comments on any uploaded track.
async function addTrackComment(trackId, req, res) {
  const user = getUser(req);
  if (!user) return json(res, 401, { error: "Please log in to comment." });

  const body = await readJson(req);
  const message = cleanComment(body.message);
  if (message.length < 1) return json(res, 400, { error: "Write a comment first." });

  const tracks = await readStore(TRACKS_FILE);
  const track = tracks.find((item) => item.id === trackId);
  if (!track) return json(res, 404, { error: "Track not found." });

  track.comments = track.comments || [];
  const comment = {
    id: id(),
    userId: user.id,
    username: user.username,
    message,
    createdAt: new Date().toISOString()
  };
  track.comments.push(comment);
  await writeStore(TRACKS_FILE, tracks);
  json(res, 201, { comment });
}

// Player component API: streams the selected audio file to the browser.
async function streamTrack(trackId, req, res) {
  const tracks = await readStore(TRACKS_FILE);
  const track = tracks.find((item) => item.id === trackId);
  if (!track) return json(res, 404, { error: "Track not found." });

  const filePath = path.join(UPLOAD_DIR, track.filename);
  const stat = await fs.stat(filePath);
  const range = req.headers.range;

  if (range) {
    const [startText, endText] = range.replace(/bytes=/, "").split("-");
    const start = Number(startText);
    const end = endText ? Number(endText) : stat.size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": track.mimeType,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes"
    });
    return createReadStream(filePath, { start, end }).pipe(res);
  }

  res.writeHead(200, {
    "Access-Control-Allow-Origin": "*",
    "Content-Type": track.mimeType,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes"
  });
  createReadStream(filePath).pipe(res);
}

// Reads normal JSON bodies from login, signup, and comment requests.
async function readJson(req) {
  const raw = await readBody(req, 1024 * 1024);
  return raw.length ? JSON.parse(raw.toString("utf8")) : {};
}

// Reads admin upload form data without needing an extra backend package.
async function readMultipart(req) {
  const contentType = req.headers["content-type"] || "";
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/)?.[1] || contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/)?.[2];
  if (!boundary) throw new Error("Missing multipart boundary");
  const body = await readBody(req, MAX_UPLOAD_BYTES);
  const parts = body.toString("binary").split(`--${boundary}`).slice(1, -1);
  const result = { fields: {}, files: {} };

  for (const part of parts) {
    const trimmed = part.replace(/^\r\n/, "");
    const splitIndex = trimmed.indexOf("\r\n\r\n");
    if (splitIndex === -1) continue;
    const header = trimmed.slice(0, splitIndex);
    const content = trimmed.slice(splitIndex + 4).replace(/\r\n$/, "");
    const name = header.match(/name="([^"]+)"/)?.[1];
    if (!name) continue;
    const filename = header.match(/filename="([^"]*)"/)?.[1];
    if (filename) {
      result.files[name] = {
        filename: path.basename(filename),
        contentType: header.match(/Content-Type:\s*([^\r\n]+)/i)?.[1],
        data: Buffer.from(content, "binary")
      };
    } else {
      result.fields[name] = Buffer.from(content, "binary").toString("utf8");
    }
  }
  return result;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readStore(file) {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

async function writeStore(file, value) {
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

function getUser(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  return sessions.get(token) || null;
}

function createSession(user) {
  const token = randomBytes(32).toString("hex");
  sessions.set(token, user);
  return token;
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, saved) {
  const [salt, hash] = saved.split(":");
  const check = scryptSync(password, salt, 64);
  return timingSafeEqual(Buffer.from(hash, "hex"), check);
}

function publicAuth(user, token) {
  return { token, user: publicUser(user) };
}

function publicUser(user) {
  return { id: user.id, username: user.username, role: user.role };
}

function clean(value) {
  return String(value || "").trim().slice(0, 120);
}

function cleanComment(value) {
  return String(value || "").trim().slice(0, 500);
}

function id() {
  return randomBytes(12).toString("hex");
}

function json(res, status, payload) {
  sendCors(res, status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function sendCors(res, status, headers = {}) {
  res.writeHead(status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    ...headers
  });
  if (status === 204) res.end();
}
