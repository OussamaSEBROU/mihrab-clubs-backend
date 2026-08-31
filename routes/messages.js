const express = require('express');
const router = express.Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission, requireRole } = require('../middleware/permissions');
const Message = require('../models/Message');
const Group = require('../models/Group');
const AuditLog = require('../models/AuditLog');

// GET / (list messages — paginated)
router.get('/', auth, loadMember, async (req, res) => {
    try {
        const { groupId } = req.params;
        const { cursor, stageId } = req.query;
        let limit = parseInt(req.query.limit) || 30;
        if (limit > 50) limit = 50;

        const query = { groupId };
        if (req.member.role !== 'owner' && req.member.role !== 'full_admin') {
            query.visibility = { $ne: 'deleted' };
        }
        if (stageId) query.stageId = stageId;
        if (cursor) query._id = { $lt: cursor };

        const messages = await Message.find(query)
            .sort({ createdAt: -1 })
            .limit(limit + 1)
            .populate('authorId', 'nickname avatarIndex')
            .populate({
                path: 'replyToMessageId',
                select: 'body authorId',
                populate: { path: 'authorId', select: 'nickname' }
            });

        const hasMore = messages.length > limit;
        if (hasMore) messages.pop();
        
        messages.forEach(msg => {
            if (msg.replyToMessageId && msg.replyToMessageId.body) {
                msg.replyToMessageId.body = msg.replyToMessageId.body.substring(0, 100);
            }
        });

        const nextCursor = messages.length > 0 ? messages[messages.length - 1]._id : null;
        res.json({ messages, hasMore, nextCursor });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST / (send message)
router.post('/', auth, loadMember, requirePermission('post_messages'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const { body, type, pageReference, chapterReference, spoilerLevel, replyToMessageId, stageId, clientOperationId } = req.body;
        
        if (req.member.status === 'muted') {
            if (!req.member.mutedUntil || new Date(req.member.mutedUntil) > new Date()) {
                return res.status(403).json({ error: 'You are muted' });
            }
        }
        if (req.member.role === 'readonly') {
            return res.status(403).json({ error: 'Read-only members cannot post' });
        }

        if (!body || body.length < 1 || body.length > 5000) {
            return res.status(400).json({ error: 'Body must be 1-5000 characters' });
        }

        if (clientOperationId) {
            const existing = await Message.findOne({ clientOperationId, authorId: req.userId });
            if (existing) return res.json(existing);
        }

        if (replyToMessageId) {
            const replyMsg = await Message.findById(replyToMessageId);
            if (!replyMsg || replyMsg.groupId.toString() !== groupId) {
                return res.status(400).json({ error: 'Invalid reply target' });
            }
        }

        const message = new Message({
            groupId,
            authorId: req.userId,
            body,
            type: type || 'text',
            pageReference,
            chapterReference,
            spoilerLevel: spoilerLevel || 0,
            replyToMessageId,
            stageId,
            clientOperationId
        });

        await message.save();
        const populatedMessage = await message.populate('authorId', 'nickname avatarIndex');
        
        req.app.get('io').to(`group:${groupId}`).emit('club:new_message', populatedMessage);
        res.status(201).json(populatedMessage);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// PUT /:messageId (edit message)
router.put('/:messageId', auth, loadMember, async (req, res) => {
    try {
        const { messageId, groupId } = req.params;
        const { body, spoilerLevel } = req.body;

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ error: 'Message not found' });

        const isAdmin = req.isOwner || (req.member.permissions && req.member.permissions.edit_others_messages === true);
        const isAuthor = message.authorId.toString() === req.userId.toString();

        if (!isAuthor && !isAdmin) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        if (isAuthor && !isAdmin) {
            const hoursSince = (Date.now() - message.createdAt.getTime()) / (1000 * 60 * 60);
            if (hoursSince > 48) {
                return res.status(403).json({ error: 'Can only edit within 48 hours' });
            }
        }

        if (body) message.body = body;
        if (spoilerLevel !== undefined) message.spoilerLevel = spoilerLevel;
        message.isEdited = true;
        message.editedAt = new Date();
        message.__v = (message.__v || 0) + 1;

        await message.save();
        req.app.get('io').to(`group:${groupId}`).emit('club:message_updated', message);
        res.json(message);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /:messageId (delete message)
router.delete('/:messageId', auth, loadMember, async (req, res) => {
    try {
        const { messageId, groupId } = req.params;
        const { reason } = req.body;

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ error: 'Message not found' });

        const isAuthor = message.authorId.toString() === req.userId.toString();
        const canDeleteAny = req.isOwner || (req.member.permissions && req.member.permissions.delete_messages === true);

        if (!isAuthor && !canDeleteAny) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        message.visibility = 'deleted';
        message.deletedAt = new Date();
        message.deletedBy = req.userId;
        await message.save();

        if (!isAuthor) {
            if (!reason) return res.status(400).json({ error: 'Reason required for deleting others messages' });
            await AuditLog.create({
                groupId,
                actorId: req.userId,
                action: 'message_deleted',
                details: { messageId, reason }
            });
        }

        req.app.get('io').to(`group:${groupId}`).emit('club:message_deleted', { messageId });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /:messageId/pin (pin/unpin message)
router.post('/:messageId/pin', auth, loadMember, requirePermission('pin_messages'), async (req, res) => {
    try {
        const { messageId, groupId } = req.params;
        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ error: 'Message not found' });

        const group = await Group.findById(groupId);
        
        message.isPinned = !message.isPinned;
        await message.save();

        if (message.isPinned) {
            group.pinnedMessageId = message._id;
            await AuditLog.create({
                groupId,
                actorId: req.userId,
                action: 'message_pinned',
                details: { messageId }
            });
        } else if (group.pinnedMessageId?.toString() === messageId) {
            group.pinnedMessageId = null;
        }
        await group.save();

        req.app.get('io').to(`group:${groupId}`).emit('club:message_pinned', message);
        res.json(message);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /:messageId/react (add/remove reaction)
router.post('/:messageId/react', auth, loadMember, async (req, res) => {
    try {
        const { messageId } = req.params;
        const { emoji } = req.body;
        if (!emoji || emoji.length > 2) return res.status(400).json({ error: 'Invalid emoji' });

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ error: 'Message not found' });

        if (!message.reactions) message.reactions = {};
        const userReactions = message.reactions[emoji] || [];
        const index = userReactions.indexOf(req.userId);

        if (index > -1) {
            userReactions.splice(index, 1);
        } else {
            userReactions.push(req.userId);
        }

        if (userReactions.length === 0) {
            delete message.reactions[emoji];
        } else {
            message.reactions[emoji] = userReactions;
        }

        if (Object.keys(message.reactions).length > 20) {
            return res.status(400).json({ error: 'Too many different emojis' });
        }

        message.markModified('reactions');
        await message.save();
        res.json(message.reactions);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /:messageId/report (report message)
router.post('/:messageId/report', auth, loadMember, async (req, res) => {
    try {
        const { messageId, groupId } = req.params;
        const { reason } = req.body;
        
        if (!reason || reason.length > 300) {
            return res.status(400).json({ error: 'Reason required (max 300 chars)' });
        }

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'message_reported',
            details: { messageId, reason }
        });

        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
