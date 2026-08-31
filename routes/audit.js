const express = require('express');
const router = express.Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requireRole } = require('../middleware/permissions');
const AuditLog = require('../models/AuditLog');

// GET / (list audit entries)
router.get('/', auth, loadMember, requireRole('owner', 'full_admin'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const { cursor, action } = req.query;
        const limit = parseInt(req.query.limit) || 30;

        const query = { groupId };
        if (action) query.action = action;
        if (cursor) query._id = { $lt: cursor };

        const entries = await AuditLog.find(query)
            .sort({ createdAt: -1 })
            .limit(limit + 1)
            .populate('actorId', 'nickname');

        const hasMore = entries.length > limit;
        if (hasMore) entries.pop();

        const nextCursor = entries.length > 0 ? entries[entries.length - 1]._id : null;
        res.json({ entries, hasMore, nextCursor });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
