const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// Default Firebase bucket used by invoices created before short links existed
const LEGACY_BUCKET = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
  `${import.meta.env.VITE_FIREBASE_PROJECT_ID}.appspot.com`;

/**
 * Random base62 object name for a shareable PDF (8 chars ~ 47.6 bits).
 * Rejection sampling (248 = 62 * 4) avoids modulo bias.
 */
export const generatePdfName = (length = 8) => {
  let name = '';
  const bytes = new Uint8Array(length * 2);
  while (name.length < length) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < 248 && name.length < length) name += BASE62[byte % 62];
    }
  }
  return name;
};

/**
 * Where an invoice's shareable PDF lives, and its public URL.
 * - New invoices carry pdfName + pdfBucket and use https://storage.googleapis.com/<bucket>/<name>.pdf
 * - Older invoices fall back to invoices/<invoice_id>.pdf in the default bucket (long Firebase link)
 */
export const getPdfLocation = (invoice) => {
  if (invoice.pdfName && invoice.pdfBucket) {
    const path = `${invoice.pdfName}.pdf`;
    return {
      legacy: false,
      bucket: invoice.pdfBucket,
      path,
      url: `https://storage.googleapis.com/${invoice.pdfBucket}/${path}`
    };
  }

  const path = `invoices/${invoice.invoice_id}.pdf`;
  return {
    legacy: true,
    bucket: LEGACY_BUCKET,
    path,
    url: `https://firebasestorage.googleapis.com/v0/b/${LEGACY_BUCKET}/o/${encodeURIComponent(path)}?alt=media`
  };
};
