// Load secret variables (like DATABASE_URL) from the .env file

require('dotenv').config();

// Import required libraries (like #include in C++)
const express = require('express');          // Handles website URLs (routes)
const http = require('http');                // Creates the basic HTTP web server
const { Server } = require('socket.io');     // Enables live two-way WebSocket communication
const { Pool } = require('pg');              // Connects Node.js to PostgreSQL database
const path = require('path');                // Helps find file paths cleanly across Windows/Mac

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// 
// 1. POSTGRESQL DATABASE SETUP
// 
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Use SSL encryption when deployed to cloud (Render/Neon), skip SSL on localhost
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false }
    : false
});

// Create our single 'pads' table automatically if it doesn't exist yet
pool.query(`
  CREATE TABLE IF NOT EXISTS pads (
    id TEXT PRIMARY KEY,
    content TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`).catch((err) => console.error('DB Init Error:', err));


// 
// 2. IN-MEMORY DATA STRUCTURES (Exact same idea as C++ STL!)
// 
const padCache = new Map();     // C++ equivalent: unordered_map<string, string> (padId -> latest text)
const saveTimers = new Map();   // C++ equivalent: unordered_map<string, Timer>  (padId -> 3s countdown)
const activeUsers = new Map();  // C++ equivalent: unordered_map<string, unordered_set<string>> (padId -> user IDs)


// Helper Function: Saves or updates the note inside PostgreSQL
async function saveToDatabase(padId, content) {
  try {
    // UPSERT query: Insert new row if padId is new, otherwise update existing text
    await pool.query(
      `INSERT INTO pads (id, content, updated_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = CURRENT_TIMESTAMP`,
      [padId, content]
    );
    // Tell everyone in this pad room that saving succeeded
    io.to(padId).emit('save-status', 'Saved');
  } catch (err) {
    console.error('Save Error:', err);
    io.to(padId).emit('save-status', 'Save Failed');
  }
}


// 
// 3. WEBSITE URL ROUTES
// 
// When someone visits homepage '/', generate a random 5-char pad ID and redirect
app.get('/', (req, res) => {
  const randomId = Math.random().toString(36).substring(2, 7);
  res.redirect(`/pad/${randomId}`);
});

// When someone opens '/pad/abc12', send them our single HTML page
app.get('/pad/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});


// 
// 4. REAL-TIME WEBSOCKET EVENTS (Live Syncing)
// 
io.on('connection', (socket) => {
  let currentPadId = null; // Stores which pad room this specific user joined

  // EVENT A: User opens a pad link and joins that room
  socket.on('join-pad', async (padId) => {
    currentPadId = padId;
    socket.join(padId); // Put this user into an isolated Socket.io room

    // Add this user's unique socket.id to the activeUsers Set for this pad
    if (!activeUsers.has(padId)) activeUsers.set(padId, new Set());
    activeUsers.get(padId).add(socket.id);

    // Broadcast updated online user count to everyone in this pad
    io.to(padId).emit('user-count', activeUsers.get(padId).size);

    // FAST PATH (Cache Hit): If text is already in RAM, send it in 1ms!
    if (padCache.has(padId)) {
      socket.emit('load-text', padCache.get(padId));
    } else {
      // SLOW PATH (Cache Miss): Fetch from PostgreSQL, store in RAM, then send
      try {
        const res = await pool.query('SELECT content FROM pads WHERE id = $1', [padId]);
        const text = res.rows.length > 0 ? res.rows[0].content : '';
        padCache.set(padId, text);
        socket.emit('load-text', text);
      } catch (err) {
        console.error('Load Error:', err);
        socket.emit('load-text', '');
      }
    }
  });

  // EVENT B: User types or deletes text in the editor
  socket.on('text-change', ({ padId, content }) => {
    padCache.set(padId, content);                     // 1. Update RAM cache immediately
    socket.to(padId).emit('receive-text', content);   // 2. Send new text to everyone ELSE in this room
    io.to(padId).emit('save-status', 'Saving...');    // 3. Show 'Saving...' status on screen

    // 4. DEBOUNCING: Cancel any previous 3-second timer and start a fresh one
    if (saveTimers.has(padId)) clearTimeout(saveTimers.get(padId));

    const timer = setTimeout(() => {
      saveToDatabase(padId, content); // Runs only after 3 seconds of no typing
      saveTimers.delete(padId);
    }, 3000);

    saveTimers.set(padId, timer);
  });

  // EVENT C: User closes their browser tab or loses internet
  socket.on('disconnect', async () => {
    if (!currentPadId || !activeUsers.has(currentPadId)) return;

    // Remove this user from the room's active Set
    const users = activeUsers.get(currentPadId);
    users.delete(socket.id);
    io.to(currentPadId).emit('user-count', users.size);

    // MEMORY CLEANUP: If the LAST user left (0 users online in this room):
    if (users.size === 0) {
      // Cancel pending timer and save to PostgreSQL immediately so nothing is lost
      if (saveTimers.has(currentPadId)) {
        clearTimeout(saveTimers.get(currentPadId));
        saveTimers.delete(currentPadId);
      }
      if (padCache.has(currentPadId)) {
        await saveToDatabase(currentPadId, padCache.get(currentPadId));
        padCache.delete(currentPadId); // Free RAM so server never runs out of memory
      }
      activeUsers.delete(currentPadId);
    }
  });
});

// Start listening for visitors on port 3000
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`SyncPad running at http://localhost:${PORT}`);
});
