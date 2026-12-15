const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { chatStream } = require('../controllers/assistantController');

// POST /api/assistant/chat — Trợ lý hướng dẫn sử dụng FACTS (SSE Streaming, yêu cầu JWT)
router.post('/chat', authMiddleware, chatStream);

module.exports = router;
