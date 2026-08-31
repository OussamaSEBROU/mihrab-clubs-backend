// JWT authentication middleware
// Extracts token from Authorization: Bearer {token}
// Verifies with JWT_SECRET
// Attaches req.user = { _id, deviceId } from token payload
// Returns 401 if missing or invalid

const jwt = require('jsonwebtoken');
const ClubUser = require('../models/ClubUser');

const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'mihrab_clubs_secret_key_2024');
    const user = await ClubUser.findById(decoded._id).select('-recoveryCode');
    if (!user || !user.isActive) return res.status(401).json({ error: 'User not found or deactivated' });
    
    // Update last seen
    user.lastSeenAt = new Date();
    user.save().catch(() => {}); // fire and forget
    
    req.user = user;
    req.userId = user._id;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
};

module.exports = auth;
