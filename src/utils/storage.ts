import type { RentalAgreement } from '../types/agreement';

const LOCAL_LIST_KEY = 'bm_car_rental_agreements_v1';
const LOCAL_DRAFT_KEY = 'bm_car_rental_draft_v1';

function readLocalList(): RentalAgreement[] {
  try {
    const raw = localStorage.getItem(LOCAL_LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalList(items: RentalAgreement[]): void {
  try {
    localStorage.setItem(LOCAL_LIST_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors if large photos exist
  }
}

export function saveDraftLocally(draft: RentalAgreement): void {
  try {
    localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota limits
  }
}

export function loadDraftLocally(): RentalAgreement | null {
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as RentalAgreement;
  } catch {
    return null;
  }
}

export function clearDraftLocally(): void {
  try {
    localStorage.removeItem(LOCAL_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function getNextAgreementNumber(list: RentalAgreement[]): string {
  let maxNum = 218;
  for (const item of list) {
    const digits = String(item.agreementNumber || '').replace(/\D/g, '');
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1).padStart(4, '0');
}

export async function fetchAgreements(): Promise<RentalAgreement[]> {
  try {
    const res = await fetch('/api/agreements');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.agreements)) {
        writeLocalList(data.agreements);
        return data.agreements as RentalAgreement[];
      }
    }
  } catch {
    // Fallback to localStorage offline cache
  }
  return readLocalList();
}

export async function saveAgreementRecord(agreement: RentalAgreement): Promise<RentalAgreement> {
  const local = readLocalList();
  const idx = local.findIndex((item) => item.id === agreement.id);
  const now = new Date().toISOString();
  const localCopy = { ...agreement, updatedAt: now };
  if (idx >= 0) {
    local[idx] = localCopy;
  } else {
    local.unshift(localCopy);
  }
  writeLocalList(local);

  try {
    const res = await fetch('/api/agreements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localCopy),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.agreement) {
        const merged = readLocalList().map((item) =>
          item.id === data.agreement.id ? data.agreement : item
        );
        writeLocalList(merged);
        return data.agreement as RentalAgreement;
      }
    }
  } catch {
    // Keep local copy
  }
  return localCopy;
}

export async function deleteAgreementRecord(id: string): Promise<void> {
  const next = readLocalList().filter((item) => item.id !== id);
  writeLocalList(next);
  try {
    await fetch(`/api/agreements/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Ignore network error
  }
}

export async function fetchBySignToken(token: string): Promise<RentalAgreement | null> {
  try {
    const res = await fetch(`/api/sign/${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return (data.agreement as RentalAgreement) || null;
  } catch {
    return null;
  }
}

export async function submitRemoteSignature(
  token: string,
  payload: {
    hirerSignature: string;
    hirerName: string;
    leftDocumentOption: RentalAgreement['leftDocumentOption'];
    agreedTerms: boolean;
  }
): Promise<{ agreement?: RentalAgreement; error?: string }> {
  try {
    const res = await fetch(`/api/sign/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return { error: data.error || 'Could not submit signature' };
    }
    return { agreement: data.agreement as RentalAgreement };
  } catch {
    return { error: 'Network error. Please try again.' };
  }
}
