const router = require('express').Router();
const { poolPromise } = require('../config/db');
const auth = require('../middlewares/authMiddleware');
const { requireRoles, ROLES } = require('../middlewares/roleMiddleware');
const { analytics, workspace, sampleHistory } = require('../services/operations');

router.use(auth, requireRoles(Object.values(ROLES)));
const read = handler => async (req,res) => {
  try {
    const data = await handler(await poolPromise, req);
    res.json({ success: true, data });
  } catch (err) {
    console.error('Operations', req.path, err.message);
    res.status(500).json({ success: false, message: 'Không tải được dữ liệu vận hành.' });
  }
};
router.get('/analytics', requireRoles([ROLES.PM, ROLES.WAREHOUSE, ROLES.QA]), read((pool,{query}) =>
  analytics(pool, [7,30,90,365].includes(Number(query.days)) ? Number(query.days) : 30,
    ['lab','leftover'].includes(query.group) ? query.group : 'all',query)));
router.get('/workspace', read((pool,req) => workspace(pool,req.user.userId)));
router.get('/samples', read((pool,{query,user}) => {
  const code = String(query.code || '').trim();
  return code && code.length <= 160 ? sampleHistory(pool,code,user.userId) : { records:[], requests:[] };
}));
module.exports = router;
