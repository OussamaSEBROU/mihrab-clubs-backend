const router = require('express').Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission, requireRole } = require('../middleware/permissions');
const Member = require('../models/Member');
const Group = require('../models/Group');
const AuditLog = require('../models/AuditLog');

router.get('/', auth, loadMember, requirePermission('view_member_list'), async (req, res) => {
  try {
    const members = await Member.find({ groupId: req.params.groupId, status: { $in: ['active', 'muted'] } }).populate('userId', 'nickname avatarIndex');
    res.json(members);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:targetUserId/role', auth, loadMember, requirePermission('manage_admins'), async (req, res) => {
  try {
    const { role, permissions } = req.body;
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    if (targetMember.role === 'owner') return res.status(403).json({ error: 'Cannot change owner role' });
    if (role === 'owner') return res.status(403).json({ error: 'Cannot set role to owner' });
    
    // Add logic to check rank hierarchy if necessary (e.g., cannot promote to full_admin if you are content_admin)
    
    targetMember.role = role;
    if (permissions) targetMember.permissions = permissions;
    await targetMember.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'member_role_updated', details: { targetUserId: targetMember.userId, role }
    });
    
    res.json(targetMember);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:targetUserId/permissions', auth, loadMember, requirePermission('manage_admins'), async (req, res) => {
  try {
    const { permissions } = req.body;
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    
    targetMember.permissions = permissions;
    await targetMember.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'member_permissions_updated', details: { targetUserId: targetMember.userId }
    });
    
    res.json(targetMember);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:targetUserId', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    if (targetMember.role === 'owner') return res.status(403).json({ error: 'Cannot remove owner' });
    
    targetMember.status = 'removed';
    await targetMember.save();
    
    await Group.findByIdAndUpdate(req.params.groupId, { $inc: { memberCount: -1 } });
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'member_removed', details: { targetUserId: targetMember.userId }
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:targetUserId/mute', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const { duration, reason } = req.body;
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    
    targetMember.status = 'muted';
    targetMember.mutedUntil = new Date(Date.now() + duration * 60000);
    await targetMember.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'member_muted', details: { targetUserId: targetMember.userId, duration, reason }
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:targetUserId/unmute', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    
    targetMember.status = 'active';
    targetMember.mutedUntil = null;
    await targetMember.save();
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:targetUserId/ban', auth, loadMember, requirePermission('manage_members'), async (req, res) => {
  try {
    const { reason } = req.body;
    const targetMember = await Member.findOne({ groupId: req.params.groupId, userId: req.params.targetUserId });
    
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    
    targetMember.status = 'banned';
    await targetMember.save();
    
    await AuditLog.create({
      groupId: req.params.groupId, actorId: req.userId, action: 'member_banned', details: { targetUserId: targetMember.userId, reason }
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/leave', auth, loadMember, async (req, res) => {
  try {
    if (req.isOwner) {
       return res.status(400).json({ error: 'Owner must transfer ownership or delete group before leaving' });
    }
    
    req.member.status = 'left';
    await req.member.save();
    
    await Group.findByIdAndUpdate(req.params.groupId, { $inc: { memberCount: -1 } });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
