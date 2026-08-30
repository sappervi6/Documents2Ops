# Football Bingo

A custom bingo game for NFL football where each square represents a possible event in a football game (QB Sack, Interception, 50+ yard field goal, etc.).

## Features

- **Custom Football Events**: Each bingo square contains football-specific events organized into categories:
  - **Offense**: 20 yard run, Touchdown pass, First down conversion, etc.
  - **Defense**: QB Sack, Interception, Forced fumble, etc.
  - **Special Teams**: 50+ yard field goal, Punt return touchdown, etc.
  - **Penalties**: Offensive pass interference, Holding, False start, etc.
  - **Scoring**: Touchdown, Field goal, Safety, etc.

- **Room Hosting**: Users can create game rooms and choose which NFL game to apply boards to
- **Invitation System**: Generate shareable links and QR codes for others to join
- **Money Management**: Each board costs $10 to play, with automatic payout to winners
- **Win Tracking**: Running total of wins by username
- **Multiple Boards**: Up to 3 boards per game, with automatic refund if the last board has no winner

## Installation

1. Clone the repository:
```bash
cd /workspace/github__sappervi6__Documents2Ops/football-bingo
```

2. Install dependencies:
```bash
npm install
```

3. Start the server:
```bash
node server.js
```

4. Open your browser to `http://localhost:4000`

## Usage

### For Players

1. **Register**: Create an account with a username and password
2. **Login**: Sign in to your account
3. **Join a Room**: 
   - Enter a room code provided by the host
   - Or scan the QR code
4. **Play**: 
   - Pay the $10 entry fee
   - Receive your bingo board with random football events
   - Wait for the host to record events as they happen in the game
   - Get BINGO to win the pot!

### For Hosts

1. **Create a Room**:
   - Set a room name
   - Choose an NFL game
   - Set entry fee (default $10)
   - Set maximum boards (default 3)
2. **Share Room**: 
   - Copy the room code
   - Generate and share QR code
   - Send the link to friends
3. **Start Game**: Begin recording events as they happen
4. **Record Events**: 
   - Select category (Offense, Defense, Special Teams, Penalties, Scoring)
   - Select specific event
   - The system automatically checks for winners
5. **Manage Game**: 
   - Move to next board when current board has a winner
   - Game ends after max boards or when last board has no winner (refund issued)

## API Endpoints

### Authentication
- `POST /api/register` - Register a new user
- `POST /api/login` - Login user
- `GET /api/logout` - Logout user
- `GET /api/user` - Get current user info

### Rooms
- `POST /api/create-room` - Create a new game room
- `GET /api/room/:roomCode` - Get room details
- `POST /api/join-room` - Join a room
- `GET /api/rooms` - Get user's recent rooms
- `POST /api/leave-room` - Leave a room
- `POST /api/start-game` - Start the game (owner only)
- `POST /api/end-game` - End the game (owner only)

### Boards
- `GET /api/board/:boardId` - Get board details
- `GET /api/my-boards/:roomCode` - Get user's boards for a room
- `POST /api/mark-square` - Mark a square on board

### Events
- `POST /api/record-event` - Record a game event
- `GET /api/room-events/:roomCode` - Get events for a room
- `GET /api/nfl-games` - Get available NFL games

### QR Code
- `GET /api/qrcode/:roomCode` - Generate QR code for room

### Transactions
- `GET /api/transactions` - Get user's transaction history

## Database Schema

The application uses SQLite with the following tables:

- **users**: User accounts with balance and win tracking
- **rooms**: Game rooms with settings and status
- **boards**: Bingo boards for each user in a room
- **events**: Football event categories and names
- **nfl_games**: Available NFL games
- **room_participants**: Users in each room
- **game_events**: Events recorded during gameplay
- **transactions**: Financial transactions (entry fees, winnings, refunds)

## Game Rules

1. Each board costs $10 to play
2. Maximum of 3 boards per game
3. Room owner chooses which NFL game to follow
4. Events are recorded by the host as they happen in the game
5. First player to get BINGO (5 in a row, column, or diagonal) wins
6. If multiple players get BINGO on the same event, the pot is split
7. If the last board (board #3) has no winner, all entry fees are refunded
8. Winnings are automatically credited to the winner's account

## Technology Stack

- **Backend**: Node.js, Express, SQLite (better-sqlite3)
- **Frontend**: HTML5, CSS3, Bootstrap 5, Font Awesome
- **Real-time**: Socket.io
- **QR Codes**: qrcode library
- **Session Management**: express-session

## Project Structure

```
football-bingo/
├── server.js          # Main server application
├── package.json       # Dependencies
├── README.md          # This file
└── public/            # Frontend files
    ├── index.html      # Home page
    ├── login.html      # Login page
    ├── register.html   # Registration page
    ├── dashboard.html  # User dashboard
    ├── create-room.html # Create room page
    ├── room.html       # Game room page
    └── join-room.html  # Join room page
```

## License

This project is proprietary software for Football Bingo game.

## Notes

- The application uses in-memory SQLite database by default
- For production, consider using a persistent database
- NFL game data is currently sample data - integrate with a real NFL API for live games
- The server runs on port 4000 by default (change with PORT environment variable)
