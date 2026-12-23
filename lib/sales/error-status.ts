import type { LocalDatabase, LocalUploadError } from "@/lib/sales/local-store";

export function errorIsResolved(db: LocalDatabase, error: LocalUploadError) {
  if (error.resolution?.kind === 'customer_cancelled') return true;
  const recovery = db.uploads.find(upload => upload.status === "completed" && upload.fileHash === `recovered-error:${error.uploadId}:${error.rowNumber}`);
  if (recovery && db.items.some(item => item.uploadId === recovery.id)) return true;
  // A successful re-upload of the same source row also resolves its old error.
  return db.items.some(item => item.channelCode === error.channelCode && Object.keys(error.rawRow).length > 0 &&
    Object.keys(item.rawRow).length === Object.keys(error.rawRow).length &&
    Object.entries(error.rawRow).every(([key, value]) => JSON.stringify(item.rawRow[key]) === JSON.stringify(value)));
}

export function uploadErrorCounts(db: LocalDatabase, uploadId: string) {
  const rows = new Map<number, boolean>();
  for (const error of db.errors.filter(row => row.uploadId === uploadId)) {
    rows.set(error.rowNumber, (rows.get(error.rowNumber) ?? true) && errorIsResolved(db, error));
  }
  const resolved = [...rows.values()].filter(Boolean).length;
  return { total: rows.size, resolved, pending: rows.size - resolved };
}

export function allUploadErrorCounts(db: LocalDatabase) {
  const activeIds = new Set(db.uploads.filter(upload => upload.status !== "deleted").map(upload => upload.id));
  const errors = db.errors.filter(error => activeIds.has(error.uploadId));
  const fingerprint = (row: LocalUploadError["rawRow"]) =>
    JSON.stringify(Object.keys(row).sort().map(key => [key, JSON.stringify(row[key])]));
  const keys = new Map<LocalUploadError, string>();
  const unmatched = new Set<string>();
  for (const error of errors) {
    if (Object.keys(error.rawRow).length === 0) continue;
    const key = `${error.channelCode}:${fingerprint(error.rawRow)}`;
    keys.set(error, key);
    unmatched.add(key);
  }
  const channels = new Set(errors.map(error => error.channelCode));
  const itemUploadIds = new Set<string>();
  for (const item of db.items) {
    itemUploadIds.add(item.uploadId);
    if (unmatched.size > 0 && channels.has(item.channelCode)) {
      unmatched.delete(`${item.channelCode}:${fingerprint(item.rawRow)}`);
    }
  }
  const recoveries = new Set(db.uploads.filter(upload => upload.status === "completed" && itemUploadIds.has(upload.id)).map(upload => upload.fileHash));
  const byUpload = new Map<string, Map<number, boolean>>();
  for (const error of errors) {
    const rows = byUpload.get(error.uploadId) ?? new Map<number, boolean>();
    const key = keys.get(error);
    const resolved = error.resolution?.kind === 'customer_cancelled' || recoveries.has(`recovered-error:${error.uploadId}:${error.rowNumber}`) || (key !== undefined && !unmatched.has(key));
    rows.set(error.rowNumber, (rows.get(error.rowNumber) ?? true) && resolved);
    byUpload.set(error.uploadId, rows);
  }
  return new Map([...byUpload].map(([id, rows]) => {
    const resolved = [...rows.values()].filter(Boolean).length;
    return [id, { total: rows.size, resolved, pending: rows.size - resolved }] as const;
  }));
}
