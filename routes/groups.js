const router = require('express').Router();
const auth = require('../middleware/auth');
const { loadMember, requirePermission, requireRole } = require('../middleware/permissions');
const Group = require('../models/Group');
const Member = require('../models/Member');
const AuditLog = require('../models/AuditLog');

router.post('/', auth, async (req, res) => {
  try {
    const { name, description, privacy, maxMembers, joinApprovalRequired, welcomeMessage, currentBookId, currentBookTitle, currentBookAuthor, bookVisibleToMembers, bookReadableByMembers } = req.body;

    if (!name || typeof name !== 'string' || name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: 'Valid name required (2-100 chars)' });
    }
    
    const group = new Group({
      name,
      description,
      privacy: privacy || 'private',
      maxMembers: Math.min(maxMembers || 70, 70),
      joinApprovalRequired: joinApprovalRequired || false,
      welcomeMessage,
      ownerId: req.userId,
      memberCount: 1,
      currentBookId,
      currentBookTitle,
      currentBookAuthor,
      bookVisibleToMembers,
      bookReadableByMembers
    });

    await group.save();

    const member = new Member({
      groupId: group._id,
      userId: req.userId,
      role: 'owner',
      status: 'active',
      permissions: {
        manage_group_info: true, manage_admins: true, manage_members: true, delete_group: true, manage_invite_links: true,
        post_messages: true, delete_messages: true, edit_others_messages: true, pin_messages: true, view_member_list: true
      }
    });

    await member.save();

    await AuditLog.create({
      groupId: group._id,
      actorId: req.userId,
      action: 'group_created'
    });

    res.json({ group, member });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/mine', auth, async (req, res) => {
  try {
    const members = await Member.find({ userId: req.userId, status: 'active' }).populate('groupId');
    const groups = members.map(m => {
       if(!m.groupId) return null;
       const g = m.groupId.toObject();
       g.myRole = m.role;
       return g;
    }).filter(g => g !== null);
    
    res.json(groups);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:groupId', auth, loadMember, async (req, res) => {
  try {
    const group = await Group.findById(req.params.groupId);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    
    res.json({ group, memberCount: group.memberCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:groupId', auth, loadMember, requirePermission('manage_group_info'), async (req, res) => {
  try {
    const { name, description, privacy, maxMembers, joinApprovalRequired, welcomeMessage } = req.body;
    const group = await Group.findById(req.params.groupId);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    
    const oldValues = {
       name: group.name, description: group.description, privacy: group.privacy, maxMembers: group.maxMembers, joinApprovalRequired: group.joinApprovalRequired, welcomeMessage: group.welcomeMessage
    };
    
    if (name) group.name = name;
    if (description !== undefined) group.description = description;
    if (privacy) group.privacy = privacy;
    if (maxMembers) group.maxMembers = Math.min(maxMembers, 70);
    if (joinApprovalRequired !== undefined) group.joinApprovalRequired = joinApprovalRequired;
    if (welcomeMessage !== undefined) group.welcomeMessage = welcomeMessage;
    
    await group.save();
    
    await AuditLog.create({
      groupId: group._id,
      actorId: req.userId,
      action: 'group_updated',
      details: { oldValues, newValues: { name: group.name, description: group.description, privacy: group.privacy, maxMembers: group.maxMembers, joinApprovalRequired: group.joinApprovalRequired, welcomeMessage: group.welcomeMessage } }
    });
    
    req.app.get('io').to(`group:${group._id}`).emit('club:group_updated', group);
    
    res.json(group);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:groupId', auth, loadMember, async (req, res, next) => {
  if (req.isOwner || (req.member.permissions && req.member.permissions['delete_group'])) {
    return next();
  }
  return res.status(403).json({ error: 'Insufficient permissions' });
}, async (req, res) => {
  try {
    const group = await Group.findById(req.params.groupId);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    
    group.status = 'deleted';
    await group.save();
    
    await AuditLog.create({
      groupId: group._id,
      actorId: req.userId,
      action: 'group_deleted'
    });
    
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:groupId/updates', auth, loadMember, async (req, res) => {
  try {
    const { since } = req.query;
    if (!since) return res.status(400).json({ error: 'Missing since parameter' });
    const timestamp = new Date(parseInt(since));
    
    const group = await Group.findOne({ _id: req.params.groupId, updatedAt: { $gte: timestamp } });
    const members = await Member.find({ groupId: req.params.groupId, updatedAt: { $gte: timestamp } });
    
    res.json({
      group: group || null,
      members,
      messages: [],
      quotes: [],
      stages: []
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
