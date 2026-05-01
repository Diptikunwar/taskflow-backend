const router = require('express').Router();
const { Op } = require('sequelize');
const { Task, User, Project } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const { status, priority, projectId, search } = req.query;
    const where = {};
    if (req.user.role !== 'admin') where.assignedTo = req.user.id;
    if (status) where.status = status;
    if (priority) where.priority = priority;
    if (projectId) where.projectId = projectId;
    if (search) where.name = { [Op.like]: `%${search}%` };
    const tasks = await Task.findAll({
      where,
      include: [
        { model: User, as: 'assignee', attributes: ['id', 'name', 'email'] },
        { model: Project, as: 'project', attributes: ['id', 'name'] },
      ],
      order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
    });
    res.json(tasks);
  } catch (err) { next(err); }
});

router.get('/stats', async (req, res, next) => {
  try {
    const where = req.user.role !== 'admin' ? { assignedTo: req.user.id } : {};
    const today = new Date().toISOString().split('T')[0];
    const [total, inprogress, done, overdue] = await Promise.all([
      Task.count({ where }),
      Task.count({ where: { ...where, status: 'inprogress' } }),
      Task.count({ where: { ...where, status: 'done' } }),
      Task.count({ where: { ...where, status: { [Op.ne]: 'done' }, dueDate: { [Op.lt]: today } } }),
    ]);
    res.json({ total, inprogress, done, overdue });
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const task = await Task.findByPk(req.params.id, {
      include: [
        { model: User, as: 'assignee', attributes: ['id', 'name', 'email'] },
        { model: Project, as: 'project', attributes: ['id', 'name'] },
      ],
    });
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (req.user.role !== 'admin' && task.assignedTo !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(task);
  } catch (err) { next(err); }
});

router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, description, projectId, assignedTo, priority, dueDate } = req.body;
    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: 'Task name must be at least 2 characters' });
    }
    if (!projectId) return res.status(400).json({ error: 'Project is required' });
    const project = await Project.findByPk(projectId);
    if (!project) return res.status(400).json({ error: 'Invalid project' });
    const task = await Task.create({
      name: name.trim(),
      description: description?.trim() || '',
      projectId,
      assignedTo: assignedTo || null,
      priority: priority || 'medium',
      dueDate: dueDate || null,
      createdBy: req.user.id,
    });
    const full = await Task.findByPk(task.id, {
      include: [
        { model: User, as: 'assignee', attributes: ['id', 'name'] },
        { model: Project, as: 'project', attributes: ['id', 'name'] },
      ],
    });
    res.status(201).json(full);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (req.user.role === 'admin') {
      const { name, description, projectId, assignedTo, priority, dueDate, status } = req.body;
      await task.update({
        name: name?.trim() || task.name,
        description: description !== undefined ? description.trim() : task.description,
        projectId: projectId || task.projectId,
        assignedTo: assignedTo !== undefined ? assignedTo : task.assignedTo,
        priority: priority || task.priority,
        dueDate: dueDate !== undefined ? dueDate : task.dueDate,
        status: status || task.status,
      });
    } else {
      if (task.assignedTo !== req.user.id) {
        return res.status(403).json({ error: 'You can only update tasks assigned to you' });
      }
      if (req.body.status) await task.update({ status: req.body.status });
    }
    res.json(task);
  } catch (err) { next(err); }
});

router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    await task.destroy();
    res.json({ message: 'Task deleted' });
  } catch (err) { next(err); }
});

module.exports = router;