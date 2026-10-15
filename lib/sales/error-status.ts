import type { LocalDatabase, LocalUploadError } from "@/lib/sales/local-store";

export function errorIsResolved(db: LocalDatabase, error: LocalUploadError) {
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
