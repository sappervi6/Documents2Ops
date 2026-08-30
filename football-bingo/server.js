const express = require('express');
const session = require('express-session');
const path = require('path');
const http = require('http');
const socketIo = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const Database = require('better-sqlite3');
const QRCode = require('qrcode');
const axios = require('axios');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Database setup
const db = new Database('football-bingo.db');

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    balance INTEGER DEFAULT 0,
    wins INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    room_code TEXT UNIQUE NOT NULL,
    room_name TEXT NOT NULL,
    nfl_game_id TEXT,
    entry_fee INTEGER DEFAULT 10,
    max_boards INTEGER DEFAULT 3,
    current_board INTEGER DEFAULT 1,
    status TEXT DEFAULT 'waiting',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    board_number INTEGER NOT NULL,
    squares TEXT NOT NULL,
    wins INTEGER DEFAULT 0,
    is_winner INTEGER DEFAULT 0,
    FOREIGN KEY (room_id) REFERENCES rooms(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT
  );

  CREATE TABLE IF NOT EXISTS nfl_games (
    id TEXT PRIMARY KEY,
    home_team TEXT NOT NULL,
    away_team TEXT NOT NULL,
    game_date TEXT NOT NULL,
    status TEXT DEFAULT 'scheduled'
  );

  CREATE TABLE IF NOT EXISTS room_participants (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    board_id TEXT,
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, user_id),
    FOREIGN KEY (room_id) REFERENCES rooms(id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (board_id) REFERENCES boards(id)
  );

  CREATE TABLE IF NOT EXISTS game_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL,
    event_name TEXT NOT NULL,
    category TEXT NOT NULL,
    occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (room_id) REFERENCES rooms(id)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    type TEXT NOT NULL,
    description TEXT,
    room_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (room_id) REFERENCES rooms(id)
  )
`);

// Insert football events if they don't exist
const footballEvents = {
  offense: [
    "20 yard run",
    "30 yard pass completion",
    "Touchdown pass",
    "Touchdown run",
    "First down conversion",
    "4th down conversion",
    "Play action pass",
    "Screen pass",
    "Draw play",
    "End around",
    "Flea flicker",
    "Hail Mary pass",
    "Quarterback sneak",
    "Jet sweep",
    "Play action touchdown"
  ],
  defense: [
    "QB Sack",
    "Interception",
    "Forced fumble",
    "Fumble recovery",
    "Tackle for loss",
    "Pass deflection",
    "QB hurry",
    "Safety",
    "Goal line stand",
    "3 and out",
    "Red zone stop",
    "4th down stop",
    "Strip sack",
    "Pick six",
    "QB containment"
  ],
  specialTeams: [
    "50+ yard field goal made",
    "Field goal blocked",
    "Punt return touchdown",
    "Kick return touchdown",
    "Onside kick recovery",
    "Fake punt",
    "Fake field goal",
    "Touchback",
    "Punt downed inside 5",
    "Kickoff out of bounds",
    "Extra point miss",
    "2 point conversion",
    "Squib kick",
    "Pooch punt",
    "Kick return to midfield"
  ],
  penalties: [
    "Offensive pass interference",
    "Defensive pass interference",
    "Holding",
    "False start",
    "Delay of game",
    "Unnecessary roughness",
    "Roughing the passer",
    "Intentional grounding",
    "Clipping",
    "Illegal formation",
    "Too many men on field",
    "Encroachment",
    "Neutral zone infraction",
    "Face mask",
    "Taunting"
  ],
  scoring: [
    "Touchdown",
    "Field goal",
    "Extra point",
    "2 point conversion",
    "Safety",
    "Defensive touchdown",
    "Special teams touchdown",
    "Pick six",
    "Fumble return touchdown",
    "Blocked punt touchdown",
    "Blocked field goal touchdown",
    "Kick return touchdown",
    "Punt return touchdown",
    "Walk off touchdown",
    "Game winning field goal"
  ]
};

// Insert events into database
Object.entries(footballEvents).forEach(([category, events]) => {
  events.forEach(event => {
    db.prepare(`
      INSERT OR IGNORE INTO events (category, name, description) VALUES (?, ?, ?)
    `).run(category, event, event);
  });
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use(session({
  secret: 'football-bingo-secret-key',
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));

// Helper functions
function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function generateBoard() {
  const categories = Object.keys(footballEvents);
  const board = [];
  
  // Get random events from each category
  categories.forEach(category => {
    const categoryEvents = footballEvents[category];
    const shuffled = [...categoryEvents].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, 10);
    board.push(...selected);
  });
  
  // Shuffle the entire board
  const shuffledBoard = [...board].sort(() => 0.5 - Math.random());
  return shuffledBoard.slice(0, 25); // 5x5 board
}

function checkWinner(boardSquares, occurredEvents) {
  const boardSet = new Set(boardSquares);
  const occurredSet = new Set(occurredEvents);
  
  // Check for bingo (5 in a row, column, or diagonal)
  const bingoPatterns = [
    // Rows
    [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24],
    // Columns
    [0, 5, 10, 15, 20], [1, 6, 11, 16, 21], [2, 7, 12, 17, 22], [3, 8, 13, 18, 23], [4, 9, 14, 19, 24],
    // Diagonals
    [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]
  ];
  
  for (const pattern of bingoPatterns) {
    const patternEvents = pattern.map(idx => boardSquares[idx]);
    const allOccurred = patternEvents.every(event => occurredSet.has(event));
    if (allOccurred) {
      return true;
    }
  }
  
  return false;
}

// Routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/register', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'register.html'));
});

app.get('/dashboard', (req, res) => {
  if (!req.session.userId) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/create-room', (req, res) => {
  if (!req.session.userId) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'create-room.html'));
});

app.get('/room/:roomCode', (req, res) => {
  if (!req.session.userId) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'room.html'));
});

app.get('/join/:roomCode', (req, res) => {
  if (!req.session.userId) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'join-room.html'));
});

// API Routes
app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  try {
    const stmt = db.prepare('INSERT INTO users (id, username, password, balance) VALUES (?, ?, ?, ?)');
    const result = stmt.run(uuidv4(), username, password, 100);
    res.json({ success: true, message: 'User registered successfully' });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Username already exists' });
  }
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND password = ?').get(username, password);
  if (user) {
    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ success: true, user: { id: user.id, username: user.username, balance: user.balance, wins: user.wins } });
  } else {
    res.status(401).json({ success: false, message: 'Invalid credentials' });
  }
});

app.get('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/user', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.userId);
  res.json({ success: true, user });
});

app.post('/api/create-room', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomName, nflGameId, entryFee, maxBoards } = req.body;
  const roomCode = generateRoomCode();
  const roomId = uuidv4();
  
  db.prepare(`
    INSERT INTO rooms (id, owner_id, room_code, room_name, nfl_game_id, entry_fee, max_boards) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(roomId, req.session.userId, roomCode, roomName, nflGameId, entryFee || 10, maxBoards || 3);
  
  // Create first board for the owner
  const boardId = uuidv4();
  const boardSquares = generateBoard();
  db.prepare(`
    INSERT INTO boards (id, room_id, user_id, board_number, squares) VALUES (?, ?, ?, ?, ?)
  `).run(boardId, roomId, req.session.userId, 1, JSON.stringify(boardSquares));
  
  db.prepare(`
    INSERT INTO room_participants (room_id, user_id, board_id) VALUES (?, ?, ?)
  `).run(roomId, req.session.userId, boardId);
  
  // Deduct entry fee
  db.prepare(`
    UPDATE users SET balance = balance - ? WHERE id = ?
  `).run(entryFee || 10, req.session.userId);
  
  db.prepare(`
    INSERT INTO transactions (id, user_id, amount, type, description, room_id) VALUES (?, ?, ?, ?, ?, ?)
  `).run(uuidv4(), req.session.userId, -(entryFee || 10), 'debit', 'Room entry fee', roomId);
  
  res.json({ success: true, room: { id: roomId, roomCode, roomName, entryFee: entryFee || 10, maxBoards: maxBoards || 3 } });
});

app.get('/api/room/:roomCode', (req, res) => {
  const room = db.prepare(`
    SELECT r.*, u.username as owner_username 
    FROM rooms r 
    JOIN users u ON r.owner_id = u.id 
    WHERE r.room_code = ?
  `).get(req.params.roomCode);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  
  const participants = db.prepare(`
    SELECT u.id, u.username, u.balance, u.wins, rp.board_id, b.board_number, b.squares, b.wins as board_wins
    FROM room_participants rp
    JOIN users u ON rp.user_id = u.id
    LEFT JOIN boards b ON rp.board_id = b.id
    WHERE rp.room_id = ?
  `).all(room.id);
  
  const boards = db.prepare(`
    SELECT * FROM boards WHERE room_id = ? ORDER BY board_number
  `).all(room.id);
  
  const nflGame = room.nfl_game_id ? db.prepare('SELECT * FROM nfl_games WHERE id = ?').get(room.nfl_game_id) : null;
  
  res.json({ 
    success: true, 
    room: {
      ...room,
      participants,
      boards,
      nflGame
    } 
  });
});

app.post('/api/join-room', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomCode } = req.body;
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ?').get(roomCode);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  
  // Check if user already joined
  const existing = db.prepare('SELECT * FROM room_participants WHERE room_id = ? AND user_id = ?').get(room.id, req.session.userId);
  if (existing) {
    return res.status(400).json({ success: false, message: 'Already joined this room' });
  }
  
  // Check if room is full (based on max_boards)
  const participantCount = db.prepare('SELECT COUNT(*) as count FROM room_participants WHERE room_id = ?').get(room.id);
  if (participantCount.count >= room.max_boards * 10) { // Assuming ~10 players per board
    return res.status(400).json({ success: false, message: 'Room is full' });
  }
  
  // Create a board for the user
  const boardId = uuidv4();
  const boardNumber = db.prepare('SELECT COUNT(*) as count FROM boards WHERE room_id = ? AND user_id = ?').get(room.id, req.session.userId).count + 1;
  const boardSquares = generateBoard();
  
  db.prepare(`
    INSERT INTO boards (id, room_id, user_id, board_number, squares) VALUES (?, ?, ?, ?, ?)
  `).run(boardId, room.id, req.session.userId, boardNumber, JSON.stringify(boardSquares));
  
  db.prepare(`
    INSERT INTO room_participants (room_id, user_id, board_id) VALUES (?, ?, ?)
  `).run(room.id, req.session.userId, boardId);
  
  // Deduct entry fee
  db.prepare(`
    UPDATE users SET balance = balance - ? WHERE id = ?
  `).run(room.entry_fee, req.session.userId);
  
  db.prepare(`
    INSERT INTO transactions (id, user_id, amount, type, description, room_id) VALUES (?, ?, ?, ?, ?, ?)
  `).run(uuidv4(), req.session.userId, -room.entry_fee, 'debit', 'Room entry fee', room.id);
  
  res.json({ success: true, message: 'Joined room successfully', boardId, boardNumber, squares: boardSquares });
});

app.get('/api/qrcode/:roomCode', async (req, res) => {
  try {
    const roomCode = req.params.roomCode;
    const url = `${req.protocol}://${req.get('host')}/join/${roomCode}`;
    const qrCode = await QRCode.toDataURL(url);
    res.json({ success: true, qrCode, url });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to generate QR code' });
  }
});

app.get('/api/nfl-games', (req, res) => {
  // For now, return some sample NFL games
  // In production, you'd fetch from an API
  const games = [
    { id: 'game1', home_team: 'Chiefs', away_team: 'Raiders', game_date: '2023-12-25', status: 'scheduled' },
    { id: 'game2', home_team: '49ers', away_team: 'Seahawks', game_date: '2023-12-24', status: 'scheduled' },
    { id: 'game3', home_team: 'Cowboys', away_team: 'Eagles', game_date: '2023-12-25', status: 'scheduled' },
    { id: 'game4', home_team: 'Bills', away_team: 'Dolphins', game_date: '2023-12-24', status: 'scheduled' },
    { id: 'game5', home_team: 'Packers', away_team: 'Lions', game_date: '2023-12-24', status: 'scheduled' }
  ];
  res.json({ success: true, games });
});

app.post('/api/record-event', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomCode, eventName, category } = req.body;
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ?').get(roomCode);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  
  // Check if room is active
  if (room.status !== 'active') {
    return res.status(400).json({ success: false, message: 'Game is not active' });
  }
  
  // Record the event
  db.prepare(`
    INSERT INTO game_events (room_id, event_name, category) VALUES (?, ?, ?)
  `).run(room.id, eventName, category);
  
  // Check all boards for the current board number for winners
  const currentBoardNumber = room.current_board;
  const boards = db.prepare('SELECT * FROM boards WHERE room_id = ? AND board_number = ?').all(room.id, currentBoardNumber);
  const allEvents = db.prepare('SELECT event_name FROM game_events WHERE room_id = ?').all(room.id);
  const occurredEvents = allEvents.map(e => e.event_name);
  
  let winnerFound = false;
  let winners = [];
  
  boards.forEach(board => {
    if (board.is_winner) return;
    
    const boardSquares = JSON.parse(board.squares);
    const isWinner = checkWinner(boardSquares, occurredEvents);
    
    if (isWinner) {
      db.prepare('UPDATE boards SET is_winner = 1, wins = wins + 1 WHERE id = ?').run(board.id);
      db.prepare('UPDATE users SET wins = wins + 1 WHERE id = ?').run(board.user_id);
      winners.push(board);
      winnerFound = true;
    }
  });
  
  // If we have winners, distribute the pot
  if (winnerFound) {
    const entryFee = room.entry_fee;
    const participantCount = db.prepare('SELECT COUNT(*) as count FROM room_participants WHERE room_id = ?').get(room.id).count;
    const totalPot = entryFee * participantCount;
    const winningsPerWinner = Math.floor(totalPot / winners.length);
    
    winners.forEach(winner => {
      db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(winningsPerWinner, winner.user_id);
      db.prepare(`
        INSERT INTO transactions (id, user_id, amount, type, description, room_id) VALUES (?, ?, ?, ?, ?, ?)
      `).run(uuidv4(), winner.user_id, winningsPerWinner, 'credit', `Bingo winnings - Board ${currentBoardNumber}`, room.id);
    });
    
    // Check if we need to move to next board or end game
    if (currentBoardNumber >= room.max_boards) {
      // This was the last board, game is over
      db.prepare('UPDATE rooms SET status = ? WHERE id = ?').run('completed', room.id);
    } else {
      // Move to next board
      db.prepare('UPDATE rooms SET current_board = current_board + 1 WHERE id = ?').run(room.id);
      
      // Create new boards for all participants
      const participants = db.prepare('SELECT * FROM room_participants WHERE room_id = ?').all(room.id);
      participants.forEach(p => {
        const boardId = uuidv4();
        const boardSquares = generateBoard();
        const boardNumber = currentBoardNumber + 1;
        db.prepare(`
          INSERT INTO boards (id, room_id, user_id, board_number, squares) VALUES (?, ?, ?, ?, ?)
        `).run(boardId, room.id, p.user_id, boardNumber, JSON.stringify(boardSquares));
        
        // Update participant's board reference
        db.prepare('UPDATE room_participants SET board_id = ? WHERE room_id = ? AND user_id = ?').run(boardId, room.id, p.user_id);
      });
    }
  }
  
  res.json({ success: true, winnerFound, winners: winners.length, nextBoard: winnerFound && currentBoardNumber < room.max_boards ? currentBoardNumber + 1 : null });
});

app.get('/api/board/:boardId', (req, res) => {
  const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(req.params.boardId);
  if (!board) {
    return res.status(404).json({ success: false, message: 'Board not found' });
  }
  res.json({ success: true, board });
});

app.get('/api/room-events/:roomCode', (req, res) => {
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ?').get(req.params.roomCode);
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  const events = db.prepare('SELECT * FROM game_events WHERE room_id = ? ORDER BY occurred_at DESC').all(room.id);
  res.json({ success: true, events });
});

// Additional API endpoints
app.get('/api/rooms', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const rooms = db.prepare(`
    SELECT r.*, u.username as owner_username 
    FROM rooms r 
    JOIN users u ON r.owner_id = u.id 
    WHERE r.owner_id = ? OR r.id IN (SELECT room_id FROM room_participants WHERE user_id = ?)
    ORDER BY r.created_at DESC
    LIMIT 10
  `).all(req.session.userId, req.session.userId);
  
  res.json({ success: true, rooms });
});

app.get('/api/transactions', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const transactions = db.prepare(`
    SELECT t.*, r.room_name, r.room_code
    FROM transactions t
    LEFT JOIN rooms r ON t.room_id = r.id
    WHERE t.user_id = ?
    ORDER BY t.created_at DESC
    LIMIT 20
  `).all(req.session.userId);
  
  res.json({ success: true, transactions });
});

app.post('/api/leave-room', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomCode } = req.body;
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ?').get(roomCode);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  
  // Remove participant
  const participant = db.prepare('SELECT * FROM room_participants WHERE room_id = ? AND user_id = ?').get(room.id, req.session.userId);
  
  if (participant) {
    db.prepare('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?').run(room.id, req.session.userId);
    
    // Remove user's boards
    const boards = db.prepare('SELECT * FROM boards WHERE room_id = ? AND user_id = ?').all(room.id, req.session.userId);
    boards.forEach(board => {
      db.prepare('DELETE FROM boards WHERE id = ?').run(board.id);
    });
    
    // Refund entry fee
    const entryFee = room.entry_fee;
    db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(entryFee, req.session.userId);
    db.prepare(`
      INSERT INTO transactions (id, user_id, amount, type, description, room_id) VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), req.session.userId, entryFee, 'credit', 'Room entry fee refund', room.id);
  }
  
  res.json({ success: true, message: 'Left room successfully' });
});

// Get all NFL games (sample data)
app.get('/api/nfl-games', (req, res) => {
  // Sample NFL games - in production, this would come from an API
  const games = [
    { id: 'game1', home_team: 'Chiefs', away_team: 'Raiders', game_date: new Date().toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game2', home_team: '49ers', away_team: 'Seahawks', game_date: new Date(Date.now() + 86400000).toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game3', home_team: 'Cowboys', away_team: 'Eagles', game_date: new Date(Date.now() + 172800000).toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game4', home_team: 'Bills', away_team: 'Dolphins', game_date: new Date(Date.now() + 259200000).toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game5', home_team: 'Packers', away_team: 'Lions', game_date: new Date(Date.now() + 345600000).toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game6', home_team: 'Patriots', away_team: 'Jets', game_date: new Date(Date.now() + 432000000).toISOString().split('T')[0], status: 'scheduled' },
    { id: 'game7', home_team: 'Steelers', away_team: 'Ravens', game_date: new Date(Date.now() + 518400000).toISOString().split('T')[0], status: 'scheduled' }
  ];
  res.json({ success: true, games });
});

// Start game (for room owner)
app.post('/api/start-game', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomCode } = req.body;
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ? AND owner_id = ?').get(roomCode, req.session.userId);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found or not owner' });
  }
  
  db.prepare('UPDATE rooms SET status = ? WHERE id = ?').run('active', room.id);
  
  res.json({ success: true, message: 'Game started' });
});

// End game (for room owner)
app.post('/api/end-game', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { roomCode } = req.body;
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ? AND owner_id = ?').get(roomCode, req.session.userId);
  
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found or not owner' });
  }
  
  db.prepare('UPDATE rooms SET status = ? WHERE id = ?').run('completed', room.id);
  
  // Check if last board had no winner - refund money
  const boards = db.prepare('SELECT * FROM boards WHERE room_id = ? AND board_number = ?').all(room.id, room.current_board);
  const winners = boards.filter(b => b.is_winner).length;
  
  if (winners === 0 && room.current_board === room.max_boards) {
    // Refund all participants
    const participants = db.prepare('SELECT * FROM room_participants WHERE room_id = ?').all(room.id);
    participants.forEach(p => {
      db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(room.entry_fee, p.user_id);
      db.prepare(`
        INSERT INTO transactions (id, user_id, amount, type, description, room_id) VALUES (?, ?, ?, ?, ?, ?)
      `).run(uuidv4(), p.user_id, room.entry_fee, 'credit', 'Game refund - no winner on final board', room.id);
    });
  }
  
  res.json({ success: true, message: 'Game ended', refunded: winners === 0 && room.current_board === room.max_boards });
});

// Get user's boards for a room
app.get('/api/my-boards/:roomCode', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const room = db.prepare('SELECT * FROM rooms WHERE room_code = ?').get(req.params.roomCode);
  if (!room) {
    return res.status(404).json({ success: false, message: 'Room not found' });
  }
  
  const boards = db.prepare(`
    SELECT * FROM boards 
    WHERE room_id = ? AND user_id = ? 
    ORDER BY board_number
  `).all(room.id, req.session.userId);
  
  res.json({ success: true, boards });
});

// Mark a square on user's board (for testing)
app.post('/api/mark-square', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  
  const { boardId, squareIndex } = req.body;
  const board = db.prepare('SELECT * FROM boards WHERE id = ? AND user_id = ?').get(boardId, req.session.userId);
  
  if (!board) {
    return res.status(404).json({ success: false, message: 'Board not found' });
  }
  
  // This is a simplified version - in a real app, you'd verify the event actually occurred
  // For now, we'll just mark it as completed
  const squares = JSON.parse(board.squares);
  // In a real implementation, you'd track marked squares separately
  
  res.json({ success: true, message: 'Square marked' });
});

// Socket.io for real-time updates
io.on('connection', (socket) => {
  socket.on('join-room', (roomCode) => {
    socket.join(roomCode);
    console.log(`User joined room: ${roomCode}`);
  });
  
  socket.on('record-event', (data) => {
    io.to(data.roomCode).emit('event-recorded', data);
  });
  
  socket.on('new-participant', (data) => {
    io.to(data.roomCode).emit('participant-joined', data);
  });
});

// Start server
const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
