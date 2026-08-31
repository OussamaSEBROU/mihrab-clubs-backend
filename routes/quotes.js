const express = require('express');
const router = express.Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission } = require('../middleware/permissions');
const Quote = require('../models/Quote');
const Group = require('../models/Group');

// GET / (list quotes)
router.get('/', auth, loadMember, async (req, res) => {
    try {
        const { groupId } = req.params;
        const { cursor, stageId } = req.query;
        const limit = parseInt(req.query.limit) || 20;

        const query = { groupId, visibility: { $ne: 'hidden' } };
        if (stageId) query.stageId = stageId;
        if (cursor) query._id = { $lt: cursor };

        const quotes = await Quote.find(query)
            .sort({ createdAt: -1 })
            .limit(limit + 1)
            .populate('authorId', 'nickname avatarIndex');

        const hasMore = quotes.length > limit;
        if (hasMore) quotes.pop();

        const nextCursor = quotes.length > 0 ? quotes[quotes.length - 1]._id : null;
        res.json({ quotes, hasMore, nextCursor });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST / (add quote)
router.post('/', auth, loadMember, requirePermission('post_messages'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const group = await Group.findById(groupId);
        if (!group || !group.sharedQuotesEnabled) {
            return res.status(403).json({ error: 'Shared quotes disabled for this group' });
        }

        const { quoteText, pageReference, reflection, stageId } = req.body;
        if (!quoteText || quoteText.length < 1 || quoteText.length > 2000) {
            return res.status(400).json({ error: 'Quote text must be 1-2000 chars' });
        }

        const quote = new Quote({
            groupId,
            authorId: req.userId,
            quoteText,
            pageReference,
            reflection,
            stageId
        });

        await quote.save();
        res.status(201).json(quote);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /:quoteId (delete quote)
router.delete('/:quoteId', auth, loadMember, async (req, res) => {
    try {
        const { groupId, quoteId } = req.params;
        const quote = await Quote.findOne({ _id: quoteId, groupId });
        
        if (!quote) return res.status(404).json({ error: 'Quote not found' });

        const isAuthor = quote.authorId.toString() === req.userId.toString();
        const isAdmin = req.member.permissions?.includes('manage_quotes');

        if (!isAuthor && !isAdmin) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        quote.visibility = 'hidden';
        await quote.save();

        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
