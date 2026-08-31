const router = require('express').Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission, requireRole } = require('../middleware/permissions');
const Invite = require('../models/Invite');
const Group = require('../models/Group');
const Member = require('../models/Member');
const JoinRequest = require('../models/JoinRequest');
const AuditLog = require('../models/AuditLog');
const crypto = require('crypto');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const generateToken = () => crypto.randomBytes(16).toString('hex');

router.post('/:groupId/create', auth, loadMember, requirePermission('manage_invite_links'), async (req, res) => {
  try {
    const { expiresIn = 0, maxUses = 0 } = req.body;
    const plainToken = generateToken();
    const tokenHash = hashToken(plainToken);
    
    let expiresAt = null;
    if (expiresIn > 0) {
      expiresAt = new Date(Date.now() + expiresIn * 3600000);
    }
    
    const invite = new Invite({
      groupId: req.params.groupId,
      tokenHash,
      createdBy: req.userId,
      expiresAt,
      maxUses,
      status: 'active'
    });
    
    await invite.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'invite_created', details: { inviteId: invite._id }
    });
    
    res.json({
      token: plainToken,
      inviteUrl: `mihrab://club/invite/${plainToken}`,
      expiresAt,
      maxUses
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/preview/:token', async (req, res) => {
  try {
    const tokenHash = hashToken(req.params.token);
    const invite = await Invite.findOne({ tokenHash });
    
    if (!invite || invite.status !== 'active') return res.json({ valid: false, reason: 'not_found_or_revoked' });
    if (invite.expiresAt && invite.expiresAt < new Date()) return res.json({ valid: false, reason: 'expired' });
    if (invite.maxUses > 0 && invite.usesCount >= invite.maxUses) return res.json({ valid: false, reason: 'max_uses' });
    
    const group = await Group.findById(invite.groupId).select('name description privacy memberCount currentBookTitle avatarUrl');
    
    res.json({ valid: true, group, inviteId: invite._id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/join/:token', auth, async (req, res) => {
  try {
    const tokenHash = hashToken(req.params.token);
    const invite = await Invite.findOne({ tokenHash });
    
    if (!invite || invite.status !== 'active') return res.status(400).json({ error: 'Invalid invite' });
    if (invite.expiresAt && invite.expiresAt < new Date()) return res.status(400).json({ error: 'Invite expired' });
    if (invite.maxUses > 0 && invite.usesCount >= invite.maxUses) return res.status(400).json({ error: 'Invite uses exceeded' });
    
    const group = await Group.findById(invite.groupId);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    
    let member = await Member.findOne({ groupId: group._id, userId: req.userId });
    if (member && member.status === 'active') return res.json({ status: 'joined', member, group });
    if (member && member.status === 'banned') return res.status(403).json({ error: 'You are banned from this group' });
    
    if (group.memberCount >= group.maxMembers) return res.status(400).json({ error: 'Group is full' });
    
    if (group.joinApprovalRequired) {
      const existingReq = await JoinRequest.findOne({ groupId: group._id, userId: req.userId, status: 'pending' });
      if (existingReq) return res.json({ status: 'pending', message: 'Join request already sent' });
      
      await JoinRequest.create({ groupId: group._id, userId: req.userId, status: 'pending' });
      return res.json({ status: 'pending', message: 'Join request sent' });
    }
    
    if (member) {
      member.status = 'active';
      member.role = 'member';
      await member.save();
    } else {
      member = await Member.create({ groupId: group._id, userId: req.userId, role: 'member', status: 'active' });
    }
    
    group.memberCount += 1;
    await group.save();
    
    invite.usesCount += 1;
    await invite.save();
    
    await AuditLog.create({
      groupId: group._id, actorId: req.userId, action: 'member_joined_via_invite', details: { inviteId: invite._id }
    });
    
    res.json({ status: 'joined', member, group });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:groupId/revoke/:inviteId', auth, loadMember, requirePermission('manage_invite_links'), async (req, res) => {
  try {
    const invite = await Invite.findOne({ _id: req.params.inviteId, groupId: req.params.groupId });
    if (!invite) return res.status(404).json({ error: 'Invite not found' });
    
    invite.status = 'revoked';
    await invite.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'invite_revoked', details: { inviteId: invite._id }
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:groupId/list', auth, loadMember, requirePermission('manage_invite_links'), async (req, res) => {
  try {
    const invites = await Invite.find({ groupId: req.params.groupId });
    res.json(invites);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:groupId/join-requests', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const requests = await JoinRequest.find({ groupId: req.params.groupId, status: 'pending' }).populate('userId', 'nickname avatarIndex');
    res.json(requests);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:groupId/join-requests/:requestId', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const { action } = req.body;
    const joinReq = await JoinRequest.findOne({ _id: req.params.requestId, groupId: req.params.groupId });
    
    if (!joinReq || joinReq.status !== 'pending') return res.status(400).json({ error: 'Invalid or already processed request' });
    
    if (action === 'approve') {
      const group = await Group.findById(req.params.groupId);
      if (group.memberCount >= group.maxMembers) return res.status(400).json({ error: 'Group is full' });
      
      await Member.findOneAndUpdate(
        { groupId: req.params.groupId, userId: joinReq.userId },
        { status: 'active', role: 'member' },
        { upsert: true }
      );
      
      await Group.findByIdAndUpdate(req.params.groupId, { $inc: { memberCount: 1 } });
      joinReq.status = 'approved';
    } else if (action === 'reject') {
      joinReq.status = 'rejected';
    }
    
    await joinReq.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: `join_request_${action}`, details: { targetUserId: joinReq.userId }
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
