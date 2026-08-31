const express = require('express');
const router = express.Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission } = require('../middleware/permissions');
const Group = require('../models/Group');
const AuditLog = require('../models/AuditLog');

// GET / (get current book)
router.get('/', auth, loadMember, async (req, res) => {
    try {
        const group = await Group.findById(req.params.groupId);
        if (!group) return res.status(404).json({ error: 'Group not found' });

        const bookInfo = {
            currentBookId: group.currentBookId,
            currentBookTitle: group.currentBookTitle,
            currentBookAuthor: group.currentBookAuthor,
            bookVisibleToMembers: group.bookVisibleToMembers,
            bookReadableByMembers: group.bookReadableByMembers,
            sharedQuotesEnabled: group.sharedQuotesEnabled,
            stagesEnabled: group.stagesEnabled
        };
        res.json(bookInfo);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// PUT / (set/update book)
router.put('/', auth, loadMember, requirePermission('manage_shared_book'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const group = await Group.findById(groupId);
        if (!group) return res.status(404).json({ error: 'Group not found' });

        const { currentBookId, currentBookTitle, currentBookAuthor, bookVisibleToMembers, bookReadableByMembers, sharedQuotesEnabled, stagesEnabled } = req.body;
        
        if (!currentBookTitle) {
            return res.status(400).json({ error: 'currentBookTitle is required' });
        }

        const oldInfo = {
            currentBookId: group.currentBookId,
            currentBookTitle: group.currentBookTitle
        };

        if (currentBookId !== undefined) group.currentBookId = currentBookId;
        group.currentBookTitle = currentBookTitle;
        if (currentBookAuthor !== undefined) group.currentBookAuthor = currentBookAuthor;
        if (bookVisibleToMembers !== undefined) group.bookVisibleToMembers = bookVisibleToMembers;
        if (bookReadableByMembers !== undefined) group.bookReadableByMembers = bookReadableByMembers;
        if (sharedQuotesEnabled !== undefined) group.sharedQuotesEnabled = sharedQuotesEnabled;
        if (stagesEnabled !== undefined) group.stagesEnabled = stagesEnabled;

        await group.save();

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'book_updated',
            details: { oldInfo, newInfo: { currentBookId, currentBookTitle } }
        });

        const updatedInfo = {
            currentBookId: group.currentBookId,
            currentBookTitle: group.currentBookTitle,
            currentBookAuthor: group.currentBookAuthor,
            bookVisibleToMembers: group.bookVisibleToMembers,
            bookReadableByMembers: group.bookReadableByMembers,
            sharedQuotesEnabled: group.sharedQuotesEnabled,
            stagesEnabled: group.stagesEnabled
        };

        req.app.get('io').to(`group:${groupId}`).emit('club:book_changed', updatedInfo);
        res.json(updatedInfo);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE / (remove book)
router.delete('/', auth, loadMember, requirePermission('manage_shared_book'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const group = await Group.findById(groupId);
        if (!group) return res.status(404).json({ error: 'Group not found' });

        group.currentBookId = null;
        group.currentBookTitle = null;
        group.currentBookAuthor = null;
        group.bookVisibleToMembers = false;
        group.bookReadableByMembers = false;
        group.sharedQuotesEnabled = false;
        group.stagesEnabled = false;

        await group.save();

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'book_removed'
        });

        req.app.get('io').to(`group:${groupId}`).emit('club:book_changed', null);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /access (check book access for current user)
router.get('/access', auth, loadMember, async (req, res) => {
    try {
        const group = await Group.findById(req.params.groupId);
        if (!group) return res.status(404).json({ error: 'Group not found' });

        const isAdmin = req.member.permissions?.includes('manage_book_access');
        const isActive = req.member.status === 'active';

        const canView = isAdmin || (group.bookVisibleToMembers && isActive);
        const canRead = isAdmin || (group.bookReadableByMembers && isActive);
        const canShareQuotes = group.sharedQuotesEnabled && isActive;

        res.json({ canView, canRead, canShareQuotes });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
