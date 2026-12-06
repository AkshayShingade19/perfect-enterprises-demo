import { Router } from 'express';
import { authRequired, requirePerm } from '../auth';
import { ah, intParam } from '../lib/http';
import { bomList, getBomById, createBom, updateBom, deleteBom, produce, productionList, getProductionById, cancelProduction } from '../services/manufacturing';

const router = Router();
router.use(authRequired);

router.get('/boms', requirePerm('manufacturing.view'), ah((req, res) => res.json(bomList(req.query))));
router.get('/boms/:id', requirePerm('manufacturing.view'), ah((req, res) => res.json({ bom: getBomById(intParam(req)) })));
router.post('/boms', requirePerm('manufacturing.write'), ah((req, res) => res.status(201).json({ bom: createBom(req.body, req.user!) })));
router.put('/boms/:id', requirePerm('manufacturing.write'), ah((req, res) => res.json({ bom: updateBom(intParam(req), req.body, req.user!) })));
router.delete('/boms/:id', requirePerm('manufacturing.write'), ah((req, res) => res.json(deleteBom(intParam(req), req.user!))));

router.get('/production', requirePerm('manufacturing.view'), ah((req, res) => res.json(productionList(req.query))));
router.get('/production/:id', requirePerm('manufacturing.view'), ah((req, res) => res.json({ order: getProductionById(intParam(req)) })));
router.post('/production', requirePerm('manufacturing.write'), ah((req, res) => res.status(201).json({ order: produce(req.body, req.user!) })));
router.post('/production/:id/cancel', requirePerm('manufacturing.write'), ah((req, res) => res.json({ order: cancelProduction(intParam(req), String(req.body?.reason || ''), req.user!) })));

export default router;
