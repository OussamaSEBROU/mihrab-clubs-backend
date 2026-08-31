const express = require('express');
const router = express.Router({ mergeParams: true });
const auth = require('../middleware/auth');
const { loadMember, requirePermission } = require('../middleware/permissions');
const Stage = require('../models/Stage');
const AuditLog = require('../models/AuditLog');

// GET / (list stages)
router.get('/', auth, loadMember, async (req, res) => {
    try {
        const { groupId } = req.params;
        const stages = await Stage.find({ groupId }).sort({ orderIndex: 1 });
        
        // Return stages. Filtering could be customized based on spoilerLevel in the future.
        res.json(stages);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST / (create stage)
router.post('/', auth, loadMember, requirePermission('manage_stages'), async (req, res) => {
    try {
        const { groupId } = req.params;
        const { title, description, pageStart, pageEnd, chapterReference, startsAt, endsAt, spoilerLevel, discussionQuestion } = req.body;

        const maxStage = await Stage.findOne({ groupId }).sort({ orderIndex: -1 });
        const orderIndex = maxStage ? maxStage.orderIndex + 1 : 1;

        const stage = new Stage({
            groupId,
            title,
            description,
            pageStart,
            pageEnd,
            chapterReference,
            startsAt,
            endsAt,
            spoilerLevel: spoilerLevel || 0,
            discussionQuestion,
            orderIndex
        });

        await stage.save();

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'stage_created',
            details: { stageId: stage._id }
        });

        req.app.get('io').to(`group:${groupId}`).emit('club:stage_created', stage);
        res.status(201).json(stage);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// PUT /:stageId (update stage)
router.put('/:stageId', auth, loadMember, requirePermission('manage_stages'), async (req, res) => {
    try {
        const { groupId, stageId } = req.params;
        const updateFields = req.body;

        const stage = await Stage.findOneAndUpdate(
            { _id: stageId, groupId },
            { $set: updateFields },
            { new: true }
        );

        if (!stage) return res.status(404).json({ error: 'Stage not found' });

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'stage_updated',
            details: { stageId }
        });

        req.app.get('io').to(`group:${groupId}`).emit('club:stage_updated', stage);
        res.json(stage);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /:stageId (delete stage)
router.delete('/:stageId', auth, loadMember, requirePermission('manage_stages'), async (req, res) => {
    try {
        const { groupId, stageId } = req.params;
        
        const stage = await Stage.findOneAndDelete({ _id: stageId, groupId });
        if (!stage) return res.status(404).json({ error: 'Stage not found' });

        await AuditLog.create({
            groupId,
            actorId: req.userId,
            action: 'stage_deleted',
            details: { stageId }
        });

        req.app.get('io').to(`group:${groupId}`).emit('club:stage_deleted', { stageId });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
