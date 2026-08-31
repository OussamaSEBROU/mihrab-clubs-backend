// Permission checking middleware factory
// Usage: router.put('/endpoint', auth, requirePermission('manage_group_info'), handler)
// 
// Checks:
// 1. User is a member of the group (groupId from req.params.groupId)
// 2. Member status is 'active'
// 3. Member has the required permission OR is owner (owner has all permissions)
//
// Also provides: requireRole(roles[]) and requireGroupMember()

const Member = require('../models/Member');

// Get member and attach to req
const loadMember = async (req, res, next) => {
  try {
    const groupId = req.params.groupId;
    if (!groupId) return res.status(400).json({ error: 'Group ID required' });
    
    const member = await Member.findOne({
      groupId,
      userId: req.userId,
      status: { $in: ['active', 'muted'] }
    });
    
    if (!member) return res.status(403).json({ error: 'Not a member of this group' });
    
    req.member = member;
    req.isOwner = member.role === 'owner';
    req.isAdmin = ['owner', 'full_admin', 'content_admin', 'member_admin', 'discussion_mod'].includes(member.role);
    next();
  } catch (err) {
    res.status(500).json({ error: 'Permission check failed' });
  }
};

// Check specific permission
const requirePermission = (...permissions) => {
  return async (req, res, next) => {
    // Owner always has all permissions
    if (req.isOwner) return next();
    
    // Check if member has ALL required permissions
    const hasAll = permissions.every(p => req.member.permissions && req.member.permissions[p] === true);
    if (!hasAll) {
      return res.status(403).json({ error: 'Insufficient permissions', required: permissions });
    }
    
    // If muted, only allow read operations
    if (req.member.status === 'muted') {
      const writePerms = ['post_messages', 'delete_messages', 'edit_others_messages', 'pin_messages'];
      const isWriteOp = permissions.some(p => writePerms.includes(p));
      if (isWriteOp) {
        const now = new Date();
        if (!req.member.mutedUntil || req.member.mutedUntil > now) {
          return res.status(403).json({ error: 'You are muted', mutedUntil: req.member.mutedUntil });
        }
        // Mute expired, reactivate
        req.member.status = 'active';
        req.member.mutedUntil = null;
        await req.member.save();
      }
    }
    
    next();
  };
};

// Check role
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.member.role)) {
      return res.status(403).json({ error: 'Insufficient role', required: roles });
    }
    next();
  };
};

module.exports = { loadMember, requirePermission, requireRole };
