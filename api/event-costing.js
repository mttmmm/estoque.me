import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { calculateEventItemSnapshot, CostingError } from '../event-costing.js';

function adminCredential() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return applicationDefault();
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  }
  return cert(serviceAccount);
}

function getAdminApp() {
  return getApps()[0] || initializeApp({ credential: adminCredential() });
}

function permissionEnabled(permissions, key) {
  if (Array.isArray(permissions)) return permissions.includes(key);
  return Boolean(permissions && typeof permissions === 'object' && permissions[key]);
}

async function assertCanManageEvents(db, uid, organizationId) {
  const [organizationSnap, userSnap] = await Promise.all([
    db.doc(`organizations/${organizationId}`).get(),
    db.doc(`usuarios/${uid}`).get()
  ]);
  if (!organizationSnap.exists) throw new CostingError('ORG_NOT_FOUND', 'Organização não encontrada.');
  const organization = organizationSnap.data();
  const user = userSnap.exists ? userSnap.data() : {};
  const isOwner = organization.ownerUid === uid;
  const belongsToOrg = user.organizationId === organizationId;
  const canManage = user.role === 'admin' || permissionEnabled(user.permissions, 'events_manage');
  if (!isOwner && !(belongsToOrg && canManage)) {
    throw new CostingError('FORBIDDEN', 'Você não tem permissão para calcular ou salvar eventos desta organização.');
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: { message: 'Método não permitido.' } });
  }

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return res.status(401).json({ error: { message: 'Autenticação obrigatória.' } });

    const app = getAdminApp();
    const decoded = await getAuth(app).verifyIdToken(token);
    const db = getFirestore(app);
    const { organizationId, eventId, items } = req.body || {};
    if (!organizationId || !Array.isArray(items)) {
      return res.status(400).json({ error: { message: 'Organização e itens são obrigatórios.' } });
    }
    await assertCanManageEvents(db, decoded.uid, organizationId);

    let closedEventItems = [];
    if (eventId) {
      const eventSnap = await db.doc(`organizations/${organizationId}/events/${eventId}`).get();
      if (eventSnap.exists && eventSnap.data().status === 'closed') {
        closedEventItems = eventSnap.data().items || [];
      }
    }

    const calculatedItems = await Promise.all(items.map(async (clientItem, index) => {
      const row = {
        itemId: String(clientItem?.itemId || ''),
        qtyRaw: clientItem?.qtyRaw,
        qtyUnit: String(clientItem?.qtyUnit || ''),
        returnedRaw: clientItem?.returnedRaw,
        returnedUnit: String(clientItem?.returnedUnit || '')
      };
      if (!row.itemId) throw new CostingError('ITEM_NOT_FOUND', 'Selecione um produto do estoque.');

      const itemSnap = await db.doc(`organizations/${organizationId}/items/${row.itemId}`).get();
      if (!itemSnap.exists) throw new CostingError('ITEM_NOT_FOUND', 'Um dos produtos não foi encontrado no estoque.');
      const inventoryItem = { id: itemSnap.id, ...itemSnap.data() };
      const storedSnapshot = closedEventItems[index]?.itemId === row.itemId
        ? closedEventItems[index]
        : closedEventItems.find(item => item.itemId === row.itemId);

      return calculateEventItemSnapshot({
        inventoryItem,
        qtyRaw: row.qtyRaw,
        qtyUnit: row.qtyUnit,
        returnedRaw: row.returnedRaw,
        returnedUnit: row.returnedUnit,
        pricingSnapshot: storedSnapshot || null
      });
    }));

    return res.status(200).json({
      items: calculatedItems,
      totalCost: calculatedItems.reduce((sum, item) => sum + item.totalCost, 0)
    });
  } catch (error) {
    const known = error instanceof CostingError;
    const status = error?.code === 'FORBIDDEN' ? 403 : known ? 400 : 500;
    console.error('[event-costing]', error);
    return res.status(status).json({
      error: { code: error?.code || 'CALCULATION_FAILED', message: known ? error.message : 'Não foi possível validar os custos do evento.' }
    });
  }
}
