# ⚡ SyncPad — Real-Time Collaborative Text Editor

A low-latency collaborative editor which is SyncPad - mini-version of Google Docs where multiple users can join unique URL sessions (`/pad/:id`) and edit notes simultaneously with automatic PostgreSQL persistence and see each other's words appear instantly without refreshing the page.


## Key Engineering Features : 
- **Real-Time WebSocket Syncing:** Uses Socket.io room-based broadcasting (`socket.join(padId)`) for instant multi-user editing with isolated sessions.
- **In-Memory Caching:** Caches active document states in a `Map` for ~1ms reads on user join, falling back to PostgreSQL on cache misses.
- **Debounced Database Persistence:** Uses a 3-second debounce timer (`setTimeout`) with PostgreSQL `UPSERT` (`ON CONFLICT DO UPDATE`) to reduce database write load by ~90%.
- **Memory Cleanup & Flush-on-Disconnect:** Immediately flushes pending edits to PostgreSQL and clears RAM when the last user disconnects.
- **Client-Side Resilience:** Preserves cursor/selection ranges across remote updates, includes a custom 50-step `Ctrl+Z` undo stack, and supports one-click `.txt` downloads.

## Tech Stack
- **Backend:** Node.js, Express
- **Real-time Communication :** Socket.io, Websockets
- **Database:** PostgreSQL (`pg`) - for saving documents
- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **System Design Basics :** Rooms, Concurrent Users, Caching, Debounced Database writes, Low latency.
- **APIs :** Two APIs Used - Normal Web Routes (HTTP API) & Live Websocket Events (Socket.io API).
