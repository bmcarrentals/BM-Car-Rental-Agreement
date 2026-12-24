import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'agreements.json');

interface StoredAgreement {
  id: string;
  agreementNumber: string;
  signToken: string;
  status: 'draft' | 'awaiting_signature' | 'signed' | 'returned';
  createdAt: string;
  updatedAt: string;
  signedAt?: string;
  [key: string]: unknown;
}

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2), 'utf8');
  }
}

function readAgreements(): StoredAgreement[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAgreements(items: StoredAgreement[]): void {
  ensureStore();
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(items, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // List all saved agreements (newest first)
  app.get('/api/agreements', (_req: Request, res: Response) => {
    const list = readAgreements().sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    res.json({ agreements: list });
  });

  // Get single agreement by ID
  app.get('/api/agreements/:id', (req: Request, res: Response) => {
    const id = sanitizeId(req.params.id);
    const list = readAgreements();
    const found = list.find((item) => item.id === id);
    if (!found) {
      res.status(404).json({ error: 'Agreement not found' });
      return;
    }
    res.json({ agreement: found });
  });

  // Create or upsert an agreement
  app.post('/api/agreements', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid agreement payload' });
      return;
    }

    const list = readAgreements();
    const now = new Date().toISOString();
    const incomingId = typeof body.id === 'string' && body.id.trim() ? sanitizeId(body.id) : '';
    const existingIndex = incomingId ? list.findIndex((item) => item.id === incomingId) : -1;

    if (existingIndex >= 0) {
      const existing = list[existingIndex];
      const updated: StoredAgreement = {
        ...existing,
        ...body,
        id: existing.id,
        signToken: existing.signToken || crypto.randomBytes(12).toString('hex'),
        createdAt: existing.createdAt,
        updatedAt: now,
      };
      list[existingIndex] = updated;
      writeAgreements(list);
      res.json({ agreement: updated });
      return;
    }

    const id = incomingId || `agr_${crypto.randomBytes(8).toString('hex')}`;
    const signToken = typeof body.signToken === 'string' && body.signToken.length >= 8
      ? sanitizeId(body.signToken)
      : crypto.randomBytes(12).toString('hex');

    const created: StoredAgreement = {
      ...body,
      id,
      signToken,
      status: body.status || 'draft',
      createdAt: now,
      updatedAt: now,
    };
    list.unshift(created);
    writeAgreements(list);
    res.status(201).json({ agreement: created });
  });

  // Update agreement by ID
  app.patch('/api/agreements/:id', (req: Request, res: Response) => {
    const id = sanitizeId(req.params.id);
    const list = readAgreements();
    const idx = list.findIndex((item) => item.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Agreement not found' });
      return;
    }
    const now = new Date().toISOString();
    const updated: StoredAgreement = {
      ...list[idx],
      ...req.body,
      id: list[idx].id,
      signToken: list[idx].signToken,
      createdAt: list[idx].createdAt,
      updatedAt: now,
    };
    list[idx] = updated;
    writeAgreements(list);
    res.json({ agreement: updated });
  });

  // Delete agreement by ID
  app.delete('/api/agreements/:id', (req: Request, res: Response) => {
    const id = sanitizeId(req.params.id);
    const list = readAgreements();
    const next = list.filter((item) => item.id !== id);
    if (next.length === list.length) {
      res.status(404).json({ error: 'Agreement not found' });
      return;
    }
    writeAgreements(next);
    res.json({ ok: true });
  });

  // Public signing route lookup (for customer WhatsApp / Email link)
  app.get('/api/sign/:token', (req: Request, res: Response) => {
    const token = sanitizeId(req.params.token);
    const list = readAgreements();
    const found = list.find((item) => item.signToken === token);
    if (!found) {
      res.status(404).json({ error: 'Signing link not found or expired' });
      return;
    }
    res.json({ agreement: found });
  });

  // Customer submits remote signature
  app.post('/api/sign/:token', (req: Request, res: Response) => {
    const token = sanitizeId(req.params.token);
    const { hirerSignature, hirerName, leftDocumentOption, agreedTerms } = req.body || {};
    if (typeof hirerSignature !== 'string' || !hirerSignature.startsWith('data:image/')) {
      res.status(400).json({ error: 'Valid signature image is required' });
      return;
    }
    if (!agreedTerms) {
      res.status(400).json({ error: 'Please confirm you agree to the rental terms' });
      return;
    }

    const list = readAgreements();
    const idx = list.findIndex((item) => item.signToken === token);
    if (idx < 0) {
      res.status(404).json({ error: 'Signing link not found or expired' });
      return;
    }

    const now = new Date().toISOString();
    const updated: StoredAgreement = {
      ...list[idx],
      hirerSignature,
      hirerName: typeof hirerName === 'string' && hirerName.trim() ? hirerName.trim() : list[idx].hirerName,
      leftDocumentOption: leftDocumentOption ?? list[idx].leftDocumentOption,
      status: 'signed',
      signedAt: now,
      updatedAt: now,
    };
    list[idx] = updated;
    writeAgreements(list);
    res.json({ agreement: updated });
  });

  // Dev Vite middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BM Car Rental server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
