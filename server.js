/*
 * ══════════════════════════════════════════════════════════════════
 * MIHRAB SANCTUARY — READING CLUBS REAL-TIME BACKEND v1.0
 * ══════════════════════════════════════════════════════════════════
 * Architecture: Express + Mongoose + Socket.IO
 * Purpose: Real multi-user reading groups (like Telegram groups)
 * Separate from the main admin panel — independent deployment
 * ══════════════════════════════════════════════════════════════════
 */

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const http = require('http');
const { Server: SocketIO } = require('socket.io');
const jwt = require('jsonwebtoken');
require('dotenv').config();

// ══════════════════════════════════════════════════════════════
// EXPRESS + SOCKET.IO SETUP
// ══════════════════════════════════════════════════════════════
const app = express();
const server = http.createServer(app);
const io = new SocketIO(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE'] },
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 1e6, // 1MB max message size
});

// Make io accessible in routes via req.app.get('io')
app.set('io', io);

// ══════════════════════════════════════════════════════════════
// SECURITY MIDDLEWARE
// ══════════════════════════════════════════════════════════════
app.use(helmet({
  contentSecurityPolicy: false, // API server, not serving HTML
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

// تشخيص مؤقت: يطبع كل طلب (حتى preflight) على مسار الملفات + قيمة CORS_ORIGINS
console.log('[cors] CORS_ORIGINS =', process.env.CORS_ORIGINS || '(غير مضبوط)');
app.use((req, _res, next) => {
  if (/\/files(\/|$)/.test(req.path)) console.log('[files-req]', req.method, 'origin=' + (req.headers.origin || '-'), req.originalUrl);
  next();
});

app.use(cors({
  origin: process.env.CORS_ORIGINS === '*' ? '*' : (process.env.CORS_ORIGINS || '').split(','),
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '2mb' }));

// Global rate limiter: 100 requests per minute per IP
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' }
});
app.use('/api/', globalLimiter);

// Strict rate limiter for auth endpoints: 10 per minute
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too many auth attempts, please wait' }
});

// ══════════════════════════════════════════════════════════════
// MONGODB CONNECTION — WITH AUTO-RETRY
// ══════════════════════════════════════════════════════════════
const JWT_SECRET = process.env.JWT_SECRET || 'mihrab_clubs_default_secret_change_me';

const connectMongo = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      // Mongoose 8 defaults are good
    });
    console.log('✅ Connected to MongoDB Atlas (Clubs Database)');
  } catch (err) {
    console.error('❌ MongoDB Connection Error:', err.message);
    console.log('🔄 Retrying MongoDB connection in 10 seconds...');
    setTimeout(connectMongo, 10000);
  }
};
connectMongo();

// ══════════════════════════════════════════════════════════════
// IMPORT ROUTES
// ══════════════════════════════════════════════════════════════
const authRoutes = require('./routes/auth');
const groupRoutes = require('./routes/groups');
const memberRoutes = require('./routes/members');
const inviteRoutes = require('./routes/invites');
const messageRoutes = require('./routes/messages');
const bookRoutes = require('./routes/book');
const stageRoutes = require('./routes/stages');
const quoteRoutes = require('./routes/quotes');
const auditRoutes = require('./routes/audit');
const fileRoutes = require('./routes/files');
const aiRoutes = require('./routes/ai');
app.use('/api/ai', aiRoutes);

// ══════════════════════════════════════════════════════════════
// MOUNT ROUTES
// ══════════════════════════════════════════════════════════════

// Health check (no auth)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'online',
    service: 'mihrab-clubs',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    dbConnected: mongoose.connection.readyState === 1
  });
});

// Auth routes (rate limited)
app.use('/api/auth', authLimiter, authRoutes);

// Group routes
app.use('/api/groups', groupRoutes);

// Member routes (nested under groups)
app.use('/api/groups/:groupId/members', memberRoutes);

// Invite routes
app.use('/api/invites', inviteRoutes);

// Message routes (nested under groups)
app.use('/api/groups/:groupId/messages', messageRoutes);

// Book routes (nested under groups)
app.use('/api/groups/:groupId/book', bookRoutes);

// Stage routes (nested under groups)
app.use('/api/groups/:groupId/stages', stageRoutes);

// Quote routes (nested under groups)
app.use('/api/groups/:groupId/quotes', quoteRoutes);

// Audit routes (nested under groups)
app.use('/api/groups/:groupId/audit', auditRoutes);

// Club book files (nested under groups) — GridFS
app.use('/api/groups/:groupId/files', fileRoutes);

// ══════════════════════════════════════════════════════════════
// SOCKET.IO — Real-time connection for reading clubs
// ══════════════════════════════════════════════════════════════
const Member = require('./models/Member');
const ClubUser = require('./models/ClubUser');

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token || socket.handshake.query.token;
    if (!token) return next(new Error('Authentication required'));

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await ClubUser.findById(decoded._id).select('_id nickname avatarIndex deviceId');
    if (!user) return next(new Error('User not found'));

    socket.userId = user._id.toString();
    socket.user = user;
    next();
  } catch (err) {
    next(new Error('Invalid token'));
  }
});

io.on('connection', async (socket) => {
  console.log(`🔌 Club user connected: ${socket.user?.nickname || 'unknown'} (${socket.userId})`);

  // Auto-join rooms for all active groups
  try {
    const memberships = await Member.find({
      userId: socket.userId,
      status: { $in: ['active', 'muted'] }
    }).select('groupId');

    for (const m of memberships) {
      socket.join(`group:${m.groupId}`);
    }
    console.log(`   → Joined ${memberships.length} group room(s)`);
  } catch (err) {
    console.error('Socket room join error:', err.message);
  }

  // Manual room join (when user opens a specific group)
  socket.on('club:join_room', (groupId) => {
    socket.join(`group:${groupId}`);
  });

  // Manual room leave
  socket.on('club:leave_room', (groupId) => {
    socket.leave(`group:${groupId}`);
  });

  // Typing indicator
  socket.on('club:typing', (groupId) => {
    socket.to(`group:${groupId}`).emit('club:user_typing', {
      userId: socket.userId,
      nickname: socket.user?.nickname || 'Unknown',
      groupId
    });
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log(`🔌 Club user disconnected: ${socket.user?.nickname || 'unknown'}`);
  });
});

// ══════════════════════════════════════════════════════════════
// ERROR HANDLING
// ══════════════════════════════════════════════════════════════
app.use((err, _req, res, _next) => {
  console.error('❌ Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// ══════════════════════════════════════════════════════════════
// START SERVER
// ══════════════════════════════════════════════════════════════
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`\n══════════════════════════════════════════════════`);
  console.log(`  📚 Mihrab Clubs Backend v1.0`);
  console.log(`  🌐 http://localhost:${PORT}`);
  console.log(`  📡 Socket.IO Real-Time: Active`);
  console.log(`  🔒 Security: Helmet + Rate Limiting + JWT`);
  console.log(`══════════════════════════════════════════════════\n`);
});
