import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const projectId = process.env.FIREBASE_PROJECT_ID || 'estoque-me-f456b';
const authFile = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
const outputFile = process.argv[2] || `backups/firestore-${new Date().toISOString().replaceAll(':', '-')}.json`;

if (!fs.existsSync(authFile)) {
  throw new Error(`Firebase CLI auth file not found: ${authFile}`);
}

const auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
const token = auth.tokens?.access_token;
if (!token) throw new Error('No Firebase CLI access token found. Run: npx firebase login');

const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const headers = { Authorization: `Bearer ${token}` };

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${await response.text()}`);
  return response.json();
}

function decode(value) {
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('stringValue' in value) return value.stringValue;
  if ('bytesValue' in value) return value.bytesValue;
  if ('referenceValue' in value) return value.referenceValue;
  if ('geoPointValue' in value) return value.geoPointValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]));
  return value;
}

async function collectionIds(parentPath = '') {
  const url = parentPath ? `${base}/${parentPath}:listCollectionIds` : `${base}:listCollectionIds`;
  const result = await request(url, { method: 'POST', body: JSON.stringify({ pageSize: 1000 }) });
  return result.collectionIds || [];
}

async function documents(collectionPath) {
  const result = await request(`${base}/${collectionPath}?pageSize=1000`);
  return result.documents || [];
}

const collections = {};
async function walk(parentPath = '') {
  for (const collectionId of await collectionIds(parentPath)) {
    const collectionPath = parentPath ? `${parentPath}/${collectionId}` : collectionId;
    const docs = await documents(collectionPath);
    collections[collectionPath] = {};
    for (const document of docs) {
      const documentPath = document.name.split('/documents/')[1];
      const documentId = documentPath.split('/').at(-1);
      collections[collectionPath][documentId] = {
        ...Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, decode(value)])),
        ...(document.createTime ? { _createTime: document.createTime } : {}),
        ...(document.updateTime ? { _updateTime: document.updateTime } : {}),
      };
      await walk(documentPath);
    }
  }
}

await walk();
fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, `${JSON.stringify({ exportedAt: new Date().toISOString(), projectId, collections }, null, 2)}\n`);
console.log(`Exported ${Object.keys(collections).length} collections to ${outputFile}`);
