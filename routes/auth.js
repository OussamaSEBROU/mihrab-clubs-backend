const router = require('express').Router();
const auth = require('../middleware/auth');
const ClubUser = require('../models/ClubUser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

router.post('/register', async (req, res) => {
  try {
    const { deviceId, nickname, avatarIndex = 0 } = req.body;

    if (!deviceId || typeof deviceId !== 'string' || deviceId.length < 5 || deviceId.length > 100) {
      return res.status(400).json({ error: 'Valid deviceId required (5-100 chars)' });
    }
    if (!nickname || typeof nickname !== 'string' || nickname.trim().length < 2 || nickname.trim().length > 30) {
      return res.status(400).json({ error: 'Valid nickname required (2-30 chars)' });
    }
    if (avatarIndex < 0 || avatarIndex > 11) {
      return res.status(400).json({ error: 'Valid avatarIndex required (0-11)' });
    }

    let user = await ClubUser.findOne({ deviceId });
    let plainTextCode = null;

    if (!user) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      plainTextCode = Array.from({length: 8}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      const hashedRecoveryCode = await bcrypt.hash(plainTextCode, 10);
      
      user = new ClubUser({
        deviceId,
        nickname: nickname.trim(),
        avatarIndex,
        recoveryCode: hashedRecoveryCode,
        isActive: true
      });
      await user.save();
    }

    const token = jwt.sign(
      { _id: user._id, deviceId: user.deviceId },
      process.env.JWT_SECRET || 'mihrab_clubs_secret_key_2024',
      { expiresIn: '365d' }
    );

    const response = {
      token,
      user: {
        _id: user._id,
        nickname: user.nickname,
        avatarIndex: user.avatarIndex,
        createdAt: user.createdAt
      }
    };

    if (plainTextCode) {
      response.recoveryCode = plainTextCode;
    }

    res.json(response);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/verify', auth, async (req, res) => {
  try {
    res.json({
      valid: true,
      user: {
        _id: req.user._id,
        nickname: req.user.nickname,
        avatarIndex: req.user.avatarIndex,
        deviceId: req.user.deviceId
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/recover', async (req, res) => {
  try {
    const { deviceId, recoveryCode } = req.body;
    const user = await ClubUser.findOne({ deviceId });
    
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Invalid device ID or code' });
    }

    const match = await bcrypt.compare(recoveryCode, user.recoveryCode);
    if (!match) {
      return res.status(401).json({ error: 'Invalid device ID or code' });
    }

    const token = jwt.sign(
      { _id: user._id, deviceId: user.deviceId },
      process.env.JWT_SECRET || 'mihrab_clubs_secret_key_2024',
      { expiresIn: '365d' }
    );

    res.json({
      token,
      user: {
        _id: user._id,
        nickname: user.nickname,
        avatarIndex: user.avatarIndex,
        createdAt: user.createdAt
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/profile', auth, async (req, res) => {
  try {
    const { nickname, avatarIndex } = req.body;
    
    if (nickname) {
       if (typeof nickname !== 'string' || nickname.trim().length < 2 || nickname.trim().length > 30) {
          return res.status(400).json({ error: 'Valid nickname required (2-30 chars)' });
       }
       req.user.nickname = nickname.trim();
    }
    
    if (avatarIndex !== undefined) {
      if (avatarIndex < 0 || avatarIndex > 11) {
        return res.status(400).json({ error: 'Valid avatarIndex required (0-11)' });
      }
      req.user.avatarIndex = avatarIndex;
    }
    
    await req.user.save();
    
    res.json(req.user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/me', auth, async (req, res) => {
  try {
    const Member = require('../models/Member');
    const groupCount = await Member.countDocuments({ userId: req.user._id, status: 'active' });
    
    res.json({
      ...req.user.toObject(),
      groupCount
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
