# JS Fashion Jewellery Billing App — Architecture & Agent Guide

> **Audience:** AI coding agents (and humans) who need to change this app without re-reading the whole codebase.
> **Verified against:** branch `phase1` as of 2026-12-13 (production deployment built from the same code; see §14). Build verified with Node 25.9 / npm 11.12.
> **Rule of thumb:** where this doc and `README.md` disagree, this doc is right (the README is partly stale, see §13.1).
> References use file paths and symbol names (not line numbers) so they stay valid as code moves.

---

## 1. TL;DR

| Item | Value |
|---|---|
| What it is | Mobile-first **PWA** for one jewellery shop (JS Fashion Jewellery, India) to create invoices, generate branded PDFs and share them over WhatsApp/email. |
| Stack | React 18 + Vite 5 (JavaScript/JSX, **no TypeScript**), Tailwind CSS 3, React Router 6, Firebase 10 (Phone Auth + Firestore + Storage), jsPDF + jspdf-autotable, lucide-react, vite-plugin-pwa. |
| Backend | **None of our own.** The browser talks directly to Firebase. There is no server, API layer, Cloud Function, or proxy. |
| Persistence | **Firestore** (`invoices`, `product_types`) + **Cloud Storage** for PDFs: new invoices in the dedicated public bucket (`VITE_PDF_BUCKET`, short link), older ones in the default Firebase bucket (`invoices/<invoice_id>.pdf`, long link). *Not* localStorage (README is wrong); localStorage is used only to cache two images for PDFs. |
| State | Two React Contexts: `AuthContext` (Firebase user) and `AppContext` (Firestore data + in-memory invoice draft). No Redux/Zustand/React Query. |
| Tests / lint / types | **None configured** (no ESLint, Prettier, Jest/Vitest, tsconfig). `npm run build` is the only automated check. |
| Deploy | Vercel project `js-jewels` (`.vercel/` is git-ignored; no `vercel.json`). |
| Repo | Standalone git repo *inside* `mylab/`: `origin` = `schittimi/js-jewels`, `upstream` = `sreekanthc9/js-jewels`. Branches `main`, `phase1` (checked out). |
| Scale | ~4.8k lines in `src/`, 14 screens, 6 UI components, 2 contexts, 2 util modules. |

---

## 2. Commands

Run from `js_jewels_app/`.

| Task | Command | Notes |
|---|---|---|
| Install | `npm install` | `package-lock.json` is committed. |
| Dev server | `npm run dev` | Vite, default `http://localhost:5173`. |
| Production build | `npm run build` | Writes `dist/` (git-ignored). Takes ~2 s. Emits a harmless >500 kB chunk warning. |
| Build without touching `dist/` | `npx vite build --outDir /tmp/jsjewels-dist --emptyOutDir` | Preferred as a smoke test. Delete the temp dir afterwards. |
| Preview build | `npm run preview` | |
| Tests / lint | *(none)* | Don't claim to have run any. Verify by building and, for UI, by reading the code paths. |

**Environment variables** (Vite `import.meta.env`, defined in a git-ignored `.env`; see `src/config/firebase.js`):

```
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
VITE_PDF_BUCKET          # optional: dedicated public bucket for short PDF links (e.g. "jscv"); unset = legacy long links
```

- There is **no `.env` in this checkout**. Without it `firebase.js` falls back to placeholder strings (`"YOUR_API_KEY"`, …), so the app builds and renders but **login and all data calls fail**. Don't invent credentials, don't commit `.env`, and ask the user if real Firebase access is needed.
- Always set `VITE_FIREBASE_STORAGE_BUCKET` explicitly. The legacy PDF URL code falls back to `${PROJECT_ID}.appspot.com`, which is wrong for newer Firebase projects (`*.firebasestorage.app`). The production bucket is `js-jewels.firebasestorage.app`.
- `VITE_PDF_BUCKET` is a **build-time** switch (Vite inlines it). Changing it on Vercel requires a redeploy. See §6.4 for the prerequisites before enabling it.

---

## 3. Repository layout

```
js_jewels_app/
├── ARCHITECTURE.md            ← this file
├── README.md                  ← partly stale (see §13.1)
├── index.html                 ← Vite entry; Google Fonts (Inter, Playfair Display); PWA manifest link
├── vite.config.js             ← react plugin + VitePWA (autoUpdate, manifest, workbox glob)
├── tailwind.config.js         ← theme tokens: primary (blue), luxury.{purple,gold,cream}, fonts
├── postcss.config.js          ← tailwind + autoprefixer
├── package.json / -lock.json
├── public/                    ← static assets copied verbatim to dist/ (see §11)
│   ├── logo.png               ← fetched at runtime by pdfGenerator.js
│   ├── instagram-qr.png       ← fetched at runtime by pdfGenerator.js
│   ├── favicon.svg, pwa-192x192.svg
│   └── Inv_1769704793244.pdf  ← sample invoice tracked in git; ships to prod (see §13.6)
├── images/                    ← design source art / screenshots, NOT bundled
├── dist/                      ← build output (git-ignored)
├── .vercel/                   ← Vercel link (git-ignored)
└── src/
    ├── main.jsx               ← ErrorBoundary + providers + router mount
    ├── App.jsx                ← route table + ProtectedRoute / PublicRoute
    ├── index.css              ← Tailwind layers, 430px app shell, safe-area helpers, animations
    ├── config/firebase.js     ← initializeApp; exports auth, db, storage
    ├── context/
    │   ├── AuthContext.jsx    ← useAuth(): user, loading, sendOTP, verifyOTP, logout
    │   └── AppContext.jsx     ← useApp(): invoices, productTypes, currentInvoice, draft, CRUD, totals math
    ├── utils/
    │   ├── pdfGenerator.js   ← generateInvoicePDF(invoice), preloadPDFAssets()
    │   ├── pdfLink.js         ← generatePdfName(), getPdfLocation(invoice) → { legacy, bucket, path, url }
    │   └── helpers.js         ← ⚠ legacy/unused (see §13.3)
    ├── components/
    │   ├── ErrorBoundary.jsx  ← wraps the whole app in main.jsx; shows "Something went wrong" + message instead of a blank page
    │   ├── Logo.jsx           ← 'tile' (used on Dashboard) and 'full' variants
    │   └── ui/                ← Button, Card, Header, BottomSheet, Input*, Toggle* (*unused)
    └── screens/
        ├── Dashboard.jsx
        ├── auth/              ← Login, OTPVerification
        ├── invoice/           ← CustomerInfo, AddItems, ReviewInvoice, PaymentStatus, PDFViewer, ShareInvoice
        ├── history/           ← History, InvoiceDetails
        ├── products/          ← ProductTypes, AddEditProductType
        └── reports/           ← SalesReports (also builds its own report PDF)
```

**Sibling directory `../old_js_jewels/` is an older snapshot** (its own git repo with a single commit; no Sales Reports, differing screens). **Never edit it and never use it as a reference for current behaviour.** The other `mylab/` folders (`chathurya`, `docs`, `genpro_analysis`, `langgraph_analysis`, `runpod_scripts`, `sp_api`, `sqs_sample`) are unrelated.

---

## 4. Runtime architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (PWA, service worker via Workbox)"]
    direction TB
    Main["main.jsx<br/>BrowserRouter → AuthProvider → AppProvider → App"]
    Routes["App.jsx<br/>Routes + ProtectedRoute/PublicRoute"]
    Screens["screens/*"]
    UI["components/ui/*"]
    Auth["AuthContext<br/>(user, OTP)"]
    App["AppContext<br/>(Firestore data + invoiceDraft + currentInvoice)"]
    PDF["utils/pdfGenerator.js<br/>(jsPDF + autotable)"]
    LS[("localStorage<br/>pdf_logo_base64<br/>pdf_qr_base64")]
    Main --> Routes --> Screens --> UI
    Screens --> Auth
    Screens --> App
    Screens --> PDF
    PDF --> LS
    App -. needs user .-> Auth
  end
  subgraph Firebase
    FAuth["Auth<br/>Phone + invisible reCAPTCHA"]
    FS[("Firestore<br/>invoices, product_types")]
    FST[("Cloud Storage<br/>PDFs: short-link bucket + default bucket")]
  end
  Auth <--> FAuth
  App <-->|"onSnapshot + addDoc/updateDoc/deleteDoc"| FS
  Screens -->|"uploadBytes (ShareInvoice only)"| FST
  WA["WhatsApp / mailto / Web Share"]
  Screens -->|"window.open(url)"| WA
  WA -.->|"customer opens ?alt=media link"| FST
```

**Provider order matters** (`main.jsx`): `BrowserRouter` → `AuthProvider` → `AppProvider` → `App`. `AppProvider` calls `useAuth()`, so it must stay *inside* `AuthProvider`. Screens use `useNavigate`, so everything stays inside the router.

### 4.1 Routing (`src/App.jsx`)

All routes except login/OTP are wrapped individually in `<ProtectedRoute>` (shows a spinner while `loading`, redirects to `/login` if no `user`). `/login` and `/otp` are wrapped in `<PublicRoute>` (redirects to `/dashboard` if logged in). There is no layout route; each screen renders its own `<Header>`.

| Path | Screen | Purpose |
|---|---|---|
| `/login` | `auth/Login` | Enter 10-digit mobile, `sendOTP`. |
| `/otp` | `auth/OTPVerification` | 6-box OTP, resend timer (30 s), `verifyOTP`. |
| `/dashboard` (also `/` and `*`) | `Dashboard` | Stats, quick actions, 3 recent invoices, logout. |
| `/invoice/customer` | `invoice/CustomerInfo` | Step 1/3. Name (opt), phone (required, 10 digits), address (opt), Android contact picker. |
| `/invoice/items` | `invoice/AddItems` | Step 2/3. Type, amount, qty, per-item discount %. |
| `/invoice/review` | `invoice/ReviewInvoice` | Step 3/3. Totals; **"Generate Invoice" writes to Firestore**. |
| `/invoice/payment` | `invoice/PaymentStatus` | Mark Paid/Pending (updates Firestore). |
| `/invoice/pdf` | `invoice/PDFViewer` | HTML preview mimicking the PDF; Download; go to Share. |
| `/invoice/share` | `invoice/ShareInvoice` | WhatsApp / Email / Copy / Reminder + background PDF upload. |
| `/history` | `history/History` | Search + status filter, grouped by date, delete. |
| `/history/:id` | `history/InvoiceDetails` | Detail, change status, download, WhatsApp re-share, delete. `:id` is the **Firestore doc id** (also resolves by `invoice_id`). |
| `/products`, `/products/add`, `/products/edit/:id` | `products/*` | Product-type CRUD. |
| `/reports` | `reports/SalesReports` | Date/status/sort filters, summary, report PDF download/share. |

Adding a screen = create the file in `src/screens/<area>/`, import it in `App.jsx`, add a `<Route>` wrapped in `<ProtectedRoute>`.

---

## 5. State management

### 5.1 `AuthContext` (`src/context/AuthContext.jsx`)

Exposes via `useAuth()` (throws if used outside provider): `user`, `loading`, `phoneNumber`, `confirmationResult`, `sendOTP(phone)`, `verifyOTP(otp)`, `logout()`.

- `onAuthStateChanged` drives `user`/`loading`.
- `sendOTP` normalises to E.164 (`+91` prefix if it doesn't start with `+`), builds an **invisible** `RecaptchaVerifier` bound to the DOM element `#recaptcha-container`, stored on `window.recaptchaVerifier`, and calls `signInWithPhoneNumber`. On error it clears the verifier so a retry rebuilds it.
- **Both `Login.jsx` and `OTPVerification.jsx` render `<div id="recaptcha-container">`** because Resend runs on the OTP page. Keep it on any page that can call `sendOTP`.
- Methods return `{ success, error?, user? }` rather than throwing.

### 5.2 `AppContext` (`src/context/AppContext.jsx`)

Exposes via `useApp()` (note: returns `undefined`, not an error, outside the provider):

| Group | Members |
|---|---|
| Data (live) | `invoices` (newest first), `productTypes`, `loading` (set but not consumed by any screen) |
| Current invoice | `currentInvoice`, `setCurrentInvoice` — the *saved* invoice being worked on across `/invoice/payment → /pdf → /share`, and set by `InvoiceDetails`. |
| Invoice CRUD | `addInvoice` (alias `createInvoice`), `updateInvoice(docId, updates)`, `updateInvoiceStatus`, `deleteInvoice`, `getInvoiceById` (alias `getInvoice`) |
| Product type CRUD | `addProductType(name)`, `updateProductType(id, name)`, `deleteProductType(id)` |
| Draft (unsaved) | `invoiceDraft` `{customer_name, customer_phone, customer_address, items[]}`, `updateDraft`, `resetDraft`, `addItemToDraft`, `updateItemInDraft`, `removeItemFromDraft` |
| Math | `calculateTotals(items)` → `{subtotal, discountAmount, total}`; `calculateItemFinal(item)` |

Behaviour to know:

- **Live subscriptions.** A `useEffect` keyed on `user` opens two `onSnapshot` listeners (`invoices`, `product_types`), both `where('userId', '==', user.uid)`, and unsubscribes on cleanup/logout (state is cleared when `user` is null).
- **No `orderBy` in queries** on purpose (avoids requiring composite indexes). Sorting is done client-side (`created_at` for invoices, `createdAt` for product types). Keep this pattern.
- **`addInvoice`** stamps `invoice_id = "Inv_" + Date.now()`, `userId`, `created_at`, `updated_at` (and, when `VITE_PDF_BUCKET` is set, `pdfName` + `pdfBucket`, see §6.4), writes with `addDoc`, then sets `currentInvoice` to the new object (including Firestore `id`).
- **`updateInvoice`** always bumps `updated_at` and also patches `currentInvoice` locally if it's the same doc.
- **`deleteInvoice` / `deleteProductType`** lazy-import `deleteDoc` from `firebase/firestore`. Deleting an invoice does **not** delete its PDF from Storage.
- **Draft items** get a client id `item_<Date.now()>` and a default `discount_percent` of `10` when not supplied.
- **Default product types** are *virtual* (see §6.3).
- Draft and `currentInvoice` are **in-memory only**. A page refresh loses them (see §13.4).
- Code style in this file: **no semicolons**, single quotes. `AuthContext` and most other files use semicolons. Follow the style of the file you edit.

---

## 6. Data model

### 6.1 Firestore collection `invoices`

Actual fields written by `ReviewInvoice` → `addInvoice` (+ later updates). Every doc is scoped by `userId` (Firebase uid).

```jsonc
{
  "invoice_id": "Inv_1769704793244",   // "Inv_" + epoch ms at creation; also the Storage object name
  "userId": "<firebase uid>",
  "customer_name": "Asha",             // may be "" ; UI falls back to phone / "Walk-in Customer"
  "customer_phone": "9876543210",      // 10 digits, NO country code (digits only)
  "customer_address": "",              // optional
  "items": [
    {
      "id": "item_1769704790000",      // client-generated
      "type": "Ear Ring",              // product type NAME (copied, not a reference)
      "value": 900,                    // unit price in INR (rupees, integer)
      "qty": 2,
      "discount_percent": 10           // per-item, 0–100
    }
  ],
  "subtotal": 1800,                    // Σ value*qty
  "discount_amount": 180,              // Σ per-item rounded discounts
  "total": 1620,                       // subtotal - discount_amount
  "status": "pending",                 // 'pending' | 'paid'  (created as 'pending')
  "created_at": 1769704793244,         // epoch ms (number, not Timestamp)
  "updated_at": 1769704793244,
  "pdfName": "a8Kd93Ls",               // only when created with VITE_PDF_BUCKET set: random 8-char base62 object name
  "pdfBucket": "jscv",                 // …and the bucket that holds it (self-describing, survives config changes)
  "pdfUploaded": true                  // set by ShareInvoice after a successful Storage upload; absent otherwise
}
```

Notes: there is **no invoice-level `discount_percent`** (the README still documents one). Money is stored as plain numbers in rupees; no GST/tax fields exist. Mixed naming is intentional history: invoices use `snake_case`, product types use `camelCase`.

### 6.2 Firestore collection `product_types`

```jsonc
{ "name": "Ear Ring", "userId": "<uid>", "createdAt": 1769700000000 }
```

### 6.3 Virtual default product types

If the user has **zero** `product_types` docs, `AppContext` substitutes six in-memory entries with ids `default-1..6` (Ear Ring, Necklace, Bracelet, Ring, Bangle, Pendant). Consequences:

- As soon as the user adds **any** custom type (or edits a default, which `updateProductType` converts into a *new custom doc*), the snapshot is non-empty and **all remaining defaults disappear**.
- Deleting a default only filters local state; it reappears on the next snapshot/reload while the collection is still empty.

### 6.4 Cloud Storage (PDFs)

Every invoice's PDF location comes from **one function, `getPdfLocation(invoice)` in `src/utils/pdfLink.js`** (used by `ShareInvoice` and `InvoiceDetails`; don't rebuild URLs elsewhere):

| | New invoices (short link) | Older invoices (legacy) |
|---|---|---|
| Selected when | invoice has `pdfName` **and** `pdfBucket` | otherwise |
| Bucket | `invoice.pdfBucket` (currently `jscv`, a dedicated bucket) | default bucket (`VITE_FIREBASE_STORAGE_BUCKET`, `js-jewels.firebasestorage.app`) |
| Object | `<pdfName>.pdf` at bucket root | `invoices/<invoice_id>.pdf` |
| Public URL | `https://storage.googleapis.com/<bucket>/<pdfName>.pdf` (~48 chars) | `https://firebasestorage.googleapis.com/v0/b/<bucket>/o/invoices%2F<invoice_id>.pdf?alt=media` (~118 chars) |
| Read access | public via **Google Cloud IAM** (`allUsers` → *Storage Legacy Object Reader*: get, no list) | public via Firebase Storage rules (not in repo) |
| Upload metadata | `contentType`, `contentDisposition: inline; filename="<invoice_id>.pdf"`, `invoiceId`, `customerName` | `contentType`, `invoiceId`, `customerName` |

- **Rollout switch:** `VITE_PDF_BUCKET` (build time). Unset → `addInvoice` writes no `pdfName/pdfBucket`, so new invoices behave exactly like legacy ones. Set → new invoices use the short link. Invoices already created with a `pdfBucket` keep working if the variable is later unset (they carry their own bucket). Don't delete or rename the bucket while such invoices exist.
- **Name generation:** `generatePdfName()` = 8 chars from `crypto.getRandomValues` (rejection-sampled base62, ~47.6 bits), created in `addInvoice` so the link is known before the background upload finishes (§8.1). Collision odds are negligible for one shop (~3×10⁻⁶ per year at 100 invoices/day), but a collision would overwrite another PDF unless the bucket rules are create-only.
- **Upload:** `ShareInvoice.uploadInBackground` picks the Storage instance with `getStorageForBucket(bucket)` (`src/config/firebase.js`) for short-link invoices, and the default `storage` for legacy ones. Short-link PDFs are uploaded **once** (skipped when `pdfUploaded` is already true or an upload is in flight) because the name is fixed and the bucket is intended to be create-only.
- **Bucket setup status (verified 2026-12-13 with a service-account key):** `jscv` exists in `US-EAST1` (Standard, fine-grained ACLs, public access prevention *inherited/not enforced*), is linked to Firebase, has the rules shown in §13.6, and **public read is granted** (`allUsers` → Storage Legacy Object Reader). End-to-end check passed: public `GET` of an uploaded PDF → `200` + `application/pdf` + inline filename; missing object → `404`; bucket listing (XML and JSON APIs) → `403`/`401`; Firebase API read → `403`. To re-check: `gcloud storage buckets get-iam-policy gs://jscv`. To (re)grant: `gcloud storage buckets add-iam-policy-binding gs://jscv --member=allUsers --role=roles/storage.legacyObjectReader`.
- **Required bucket setup (outside the repo):** (1) bucket exists, Public Access Prevention **not** enforced; (2) `allUsers` has *Storage Legacy Object Reader* (not *Object Viewer*, which allows listing); (3) Firebase Storage rules for that bucket deny client reads and allow only authenticated, `application/pdf`, size-limited **creates** (e.g. `allow read: if false; allow create: if request.auth != null && request.resource.contentType == 'application/pdf' && request.resource.size < 2 * 1024 * 1024;` under `match /{file}`). Until (2) and (3) are in place, enabling `VITE_PDF_BUCKET` makes shared links 404 and uploads fail.
- **Consequence of create-only rules:** a stored PDF can never be refreshed, so it keeps the PAID/PENDING badge it had at first share (already true for `InvoiceDetails` re-shares today, see §8.2).
- Verify a bucket from outside: `curl -s https://storage.googleapis.com/<bucket>/` must be `AccessDenied` (no listing) and an uploaded test object must return `200` + `content-type: application/pdf` at `https://storage.googleapis.com/<bucket>/<name>`.

### 6.5 Local storage keys

`pdf_logo_base64`, `pdf_qr_base64` (written by `pdfGenerator.js`). Nothing else uses localStorage.

---

## 7. Core business logic

### 7.1 Discount and totals (single source of truth: per-item discount)

```
itemTotal    = value * qty
itemDiscount = discount_percent ? Math.round(itemTotal * discount_percent / 100) : 0
itemFinal    = itemTotal - itemDiscount
subtotal     = Σ itemTotal
discount_amount = Σ itemDiscount        // each item rounded individually
total        = subtotal - discount_amount
```

- Canonical implementation: `calculateTotals` / `calculateItemFinal` in `AppContext.jsx`.
- **The `itemTotal/itemDiscount/itemFinal` snippet is copy-pasted** (not imported) in `AppContext.jsx`, `AddItems.jsx`, `ReviewInvoice.jsx`, `PDFViewer.jsx`, `InvoiceDetails.jsx`, and `utils/pdfGenerator.js`. **If you change the discount rule, you must change all of them** (or, better, extract one shared function and replace them).
- The PDF and detail screens recompute per-item amounts from `items[]` but use the **stored** `subtotal`, `discount_amount`, `total` for the totals block. Historic invoices therefore keep the rule they were created with.
- New-item default discount is **10%** (`AppContext.addItemToDraft` and the `AddItems` form state); the user can set 0–100.

### 7.2 Status

Exactly two values: `'pending'` (default at creation) and `'paid'`. Changed from `PaymentStatus` (during creation) or `InvoiceDetails` (later). Reports/Dashboard/History key off this string.

### 7.3 Phone numbers

Stored as 10 raw digits. Displayed as `+91 <digits>` in the PDF. WhatsApp links use `91` + digits. Login auto-prefixes `+91`. The app is **India-only by design**; there is no country-code input.

### 7.4 Money formatting

- UI: `` `₹${n.toLocaleString()}` `` (device locale; no shared helper).
- PDF: `Rs.` + `formatIndianNumber(n)` (custom lakh/crore grouping), because jsPDF's built-in fonts don't contain `₹`. Don't "fix" this to `₹` without embedding a font.
- Sales report PDF uses `Rs.${n.toLocaleString()}` (device locale grouping), inconsistent with the invoice PDF.

---

## 8. Key flows

### 8.1 Create invoice → share

```mermaid
sequenceDiagram
  actor U as Shop user
  participant D as Dashboard
  participant C as CustomerInfo
  participant I as AddItems
  participant R as ReviewInvoice
  participant P as PaymentStatus
  participant V as PDFViewer
  participant S as ShareInvoice
  participant A as AppContext
  participant FS as Firestore
  participant ST as Storage
  participant WA as WhatsApp

  U->>D: New Invoice
  D->>A: resetDraft()
  D->>C: /invoice/customer
  C->>A: updateDraft(name, phone, address)
  I->>A: addItemToDraft / updateItemInDraft / removeItemFromDraft
  R->>A: createInvoice({... status:'pending'})
  A->>FS: addDoc(invoices)
  A-->>R: currentInvoice = {id, invoice_id, ...}
  R->>P: /invoice/payment
  P->>A: updateInvoice(id, {status})
  A->>FS: updateDoc
  P->>V: /invoice/pdf
  V->>V: preloadPDFAssets() + generateInvoicePDF() → blob URL (HTML preview is separate JSX)
  V->>S: /invoice/share
  U->>S: tap WhatsApp
  S->>S: preloadPDFAssets() + generate PDF blob
  S->>WA: window.open(wa link containing pre-formed Storage URL)
  S->>ST: uploadBytes (background, non-blocking)
  S->>A: updateInvoice(id, {pdfUploaded:true})
  U->>S: Back to Dashboard → resetDraft()
```

Key design decision: **the WhatsApp/email window opens as soon as the PDF is generated, with a URL computed locally (`getPdfLocation`, from `pdfName`/`pdfBucket` or `invoice_id`), *before* the upload finishes.** The link starts working once the background upload completes (the UI shows an "Uploading…/success/error" banner). Don't reorder this to "upload, then open": the extra network wait would delay the `window.open` further from the tap and risks mobile popup blockers. Note the handler already `await`s `preloadPDFAssets()` before `window.open`, so avoid adding more awaits ahead of it.

Persistence timing: the invoice is saved to Firestore at **Review → Generate**, *before* a payment status is chosen (it starts as `pending`).

### 8.2 Re-share from history (`InvoiceDetails.handleShare`)

- If `invoice.pdfUploaded`: WhatsApp message includes the stored-PDF link from `getPdfLocation(invoice).url` (short or legacy; no re-upload).
- Else: text-only message (no link).
- The uploaded PDF is a **snapshot from the last share**. If status changes later (e.g. pending → paid) the stored PDF still shows the old badge until the invoice is shared again from `ShareInvoice`.

### 8.3 Reminder (`ShareInvoice.handleReminder`)

Shown only for `status === 'pending'`. Opens WhatsApp with a reminder text + the pre-formed PDF URL. It does **not** upload anything.

### 8.4 Sales report (`SalesReports.jsx`)

Client-side only: filters `invoices` by date range (default last 7 days) and status, sorts, computes totals via `useMemo`, and builds its own jsPDF report (`generateReportPDF`, maroon header + autotable). Share uses `navigator.share({files})` when supported, else falls back to download. Presets: today / 7 / 30 / 90 days, plus a custom range.

### 8.5 Auth

`Login` → `sendOTP` → navigate `/otp` with `{state:{phone}}` → `verifyOTP` → `/dashboard`. `PublicRoute`/`ProtectedRoute` react to `onAuthStateChanged`. Logout is on the Dashboard header (`logout()` then `/login`).

---

## 9. PDF generation (`src/utils/pdfGenerator.js`)

- `generateInvoicePDF(invoice)` is **synchronous** and returns a `jsPDF` instance (A4 portrait, mm). Callers then use `.output('blob')` (preview/upload) or `.save(name)` (download).
- Sections (all hand-positioned with a running `y`): maroon header banner with circular logo (left) + business name/"INVOICE" (centre) + Instagram QR with a clickable link and "* TAP HERE *" (right) → invoice no./date → "BILL TO" → items table via `doc.autoTable` (Item/Qty/Disc/Amount) → totals (Subtotal, Total Discount if >0, Total) → PAID/PENDING badge → footer with thank-you + shop contact line.
- **Plugin pattern:** `import 'jspdf-autotable'` (side-effect) then `doc.autoTable({...})` / `doc.lastAutoTable.finalY` (jspdf-autotable v3 style). Keep it consistent in `SalesReports.jsx` too.
- **Images:** `preloadPDFAssets()` fetches `/logo.png` and `/instagram-qr.png`, converts to base64 and caches them in module variables **and `localStorage`** (`pdf_logo_base64`, `pdf_qr_base64`). The cache is **never invalidated**, so replacing `public/logo.png` or `public/instagram-qr.png` won't change PDFs on devices that already cached them unless you change the keys or clear storage. If images are missing the PDF still generates, just without them.
- Callers must `await preloadPDFAssets()` first. `PDFViewer` and `ShareInvoice` do. `InvoiceDetails.handleDownload` does **not** (works only because the cache is usually warm).
- Colours in code: maroon `#A3345D`, dark maroon `#8A2B4E`, gold `#D4AF37`. (README's "purple #6B2D5B" is the older theme; purple still appears in `Logo.jsx` and the preview's total colour.)
- The in-app `PDFViewer` preview is **separate JSX** that imitates the PDF; it is not the PDF. A layout change to the PDF needs a matching manual edit in `PDFViewer.jsx` if you want the preview to agree.
- Built-in fonts only (`helvetica`, `times`); no custom font embedding, so avoid non-Latin text. The status badge uses `✓`/`⏳` glyphs that Helvetica may not render — check visually before relying on them.

---

## 10. UI system & conventions

- **Mobile-first, single column.** `#root` is capped at `max-width: 430px` and centred on wide screens (`index.css`); full width ≤430px. Design for ~375–430 px portrait. `BottomSheet` also uses `max-w-[430px]`.
- **Screen skeleton** (follow it for new screens):
  ```jsx
  <div className="min-h-[100dvh] bg-gray-50 flex flex-col">
    <Header title="…" showBack showHome />               {/* sticky, h-14 */}
    <div className="flex-1 px-4 py-4 overflow-y-auto">…</div>
    <div className="sticky bottom-0 z-10 px-4 py-4 bg-white border-t border-gray-100 safe-area-bottom">
      <Button fullWidth size="lg" onClick={…}>…</Button>  {/* footer CTA, pinned to the visible bottom */}
    </div>
  </div>
  ```
  **Footer rule:** `100vh` (`min-h-screen`) is the *large* viewport on phones, taller than the visible screen while the browser's address bar shows, so a footer that merely sits at the bottom of a `min-h-screen` page lands below the fold and the user has to scroll to reach the button. Use `min-h-[100dvh]` for the page and `sticky bottom-0 z-10 … bg-white` for the footer (needs `bg-white` so scrolled content doesn't show through; `z-10` stays under the sticky header `z-40` and sheets `z-50`). Don't combine `min-h-screen min-h-[100dvh]`: Tailwind emits `min-h-screen` later, so it wins. **Only `CustomerInfo` uses this so far.** `AddItems`, `ReviewInvoice`, `PaymentStatus`, `PDFViewer`, `ShareInvoice`, `InvoiceDetails`, `History`-style screens, `ProductTypes`, `AddEditProductType` and `SalesReports` still use `min-h-screen` + a static footer and can show the same problem; apply the pattern to them when asked. The emulated test (Chrome, Pixel 7 profile) can't reproduce a real address bar, so it checks overflow cases and layout; the dvh/sticky behaviour on a real phone relies on standard browser semantics.
- **Components** (`src/components/ui/`):
  - `Button` — `variant`: `primary` (default) | `secondary` | `outline` | `ghost` | `danger` | `success`; `size`: `sm|md|lg|xl`; `fullWidth`, `loading` (spinner + disables), `type` defaults to `'button'`. It does **not** forward arbitrary props (only `onClick`, `type`, `className`, …); to override colours existing code uses `className="!bg-red-600 hover:!bg-red-700"`.
  - `Card` — `rounded-2xl border shadow-sm`; `hoverable` adds hover/cursor; `onClick`.
  - `Header` — `title`, `showBack` (uses `navigate(-1)` unless `onBack`), `showHome` (→ `/dashboard`), `rightAction`.
  - `BottomSheet` — `isOpen`, `onClose`, `title`, optional `fixedHeight`; locks body scroll; `slide-up` animation; used for all pickers/confirmations/delete dialogs. While open it (a) sets `overscroll-behavior-y: contain` on `html`/`body` and `overscroll-contain` on its scroll area, so a swipe past the end of a long list can't chain to the page and trigger Android pull-to-refresh (a reload wipes the in-memory draft), and (b) tracks `window.visualViewport` and lifts itself (`bottom`, `maxHeight`/`height`) to sit just above the on-screen keyboard. **Keep (b)**: Android Chrome and iOS Safari shrink only the visual viewport when the keyboard opens, so a bottom-anchored sheet that gets short (a search with 0–1 results) would otherwise sit entirely behind the keyboard and the screen looks blank. By default the sheet is as tall as its content (max 80vh). **`fixedHeight`** makes it always 80vh (or the visible area above the keyboard) so its top edge and any search box inside never move as the content grows/shrinks; the product-type picker in `AddItems` uses it. Use it for any sheet that contains a live-filtered list.
  - `Input`, `Toggle` — exist but **are not rendered anywhere** (screens use raw `<input>` styled inline). Prefer raw inputs with the existing class pattern (below) unless you're deliberately adopting `Input`.
- **Styling tokens:** `primary-*` blue scale (brand for the *internal app*, `#2563eb`), `luxury.{purple,gold,cream}` (used for logo/PDF-preview), fonts `Inter` (sans) and `Playfair Display` (serif). Inputs: `rounded-xl border border-gray-300 focus:border-primary-500 focus:ring-primary-500`, `py-3`/`py-3.5`. Status chips: paid `bg-green-100 text-green-700`, pending `bg-amber-100 text-amber-700`. Section labels: `text-sm font-semibold text-gray-500 uppercase tracking-wider`.
- **Icons:** `lucide-react` only.
- **Safe areas:** use `.safe-area-top` / `.safe-area-bottom` (defined in `index.css`) on sticky header/footer.
- **Wizard progress:** the three-bar indicator is hand-written inside `CustomerInfo` (1/3), `AddItems` (2/3), `ReviewInvoice` (3/3).
- **Validation style:** local `errors` state per field, red border + `<p className="text-sm text-red-600">`; destructive actions use a `BottomSheet` confirmation; failures use `console.error` plus (sometimes) `alert(...)`.
- **Language/style:** JavaScript + JSX, function components + hooks, default exports for screens, `export const`/`export function` for context hooks. No PropTypes, no TS.

### Hard-coded business constants (change in *all* places)

| Constant | Where |
|---|---|
| Shop name "JS Fashion Jewellery" | `index.html`, `vite.config.js` manifest, `Login.jsx`, `Dashboard.jsx`, `Logo.jsx`, `pdfGenerator.js`, `PDFViewer.jsx`, `ShareInvoice.jsx`, `InvoiceDetails.jsx` (share text), `SalesReports.jsx` |
| Phone `+91 84315 63827` | `pdfGenerator.js` footer, `PDFViewer.jsx` footer |
| Instagram `@jsfashionjewels` / `https://www.instagram.com/jsfashionjewels` | `pdfGenerator.js` (QR link + footer), `PDFViewer.jsx` |
| Currency INR / locale `en-IN` / `+91` | throughout |
| Brand colours | `tailwind.config.js` (`primary`, `luxury`), `pdfGenerator.js` (RGB arrays), `PDFViewer.jsx` (`#A3345D`, `#8A2B4E`), `SalesReports.jsx` (maroon) |

---

## 11. PWA, build & deploy

- `vite-plugin-pwa` (`registerType: 'autoUpdate'`, Workbox `generateSW`, precaches `**/*.{js,css,html,ico,png,svg,woff2}`). The service worker registers automatically (`dist/registerSW.js`); there is no manual registration in `main.jsx`.
- **Manifest/icon mismatch:** `vite.config.js` and `index.html` reference `pwa-192x192.png`, `pwa-512x512.png`, `apple-touch-icon.png`, `favicon.ico`, `logo.svg`, but `public/` only has `favicon.svg`, `pwa-192x192.svg`, `logo.png`, `instagram-qr.png`. The build still succeeds, but install icons will 404. Add the PNGs to `public/` if you work on installability.
- **Single JS bundle** (~1.15 MB / ~319 kB gzip; jsPDF + html2canvas + DOMPurify + Firebase). No route-level code splitting (`React.lazy`) yet; the Vite chunk-size warning is expected.
- **Deploy:** Vercel (project `js-jewels`). There is no `vercel.json`; if deep-link refreshes (e.g. `/history/abc`) 404 in production, add an SPA rewrite to `index.html`. *(Unverified in prod; the service worker's navigation fallback masks it after first load.)* The `vercel` CLI is listed under `dependencies` (not `devDependencies`).
- **Deploy: manual Vercel CLI, no Git integration** (no GitHub deployments/statuses on either remote). Team `sreekanth-cs-projects`, project `js-jewels`, production alias **https://js-jewels.vercel.app**. Run from `js_jewels_app/`: `vercel --prod --yes`. The CLI uploads the **working directory** (honouring `.gitignore`), so **uncommitted changes ship**; the build runs on Vercel with the project's stored env vars (all `VITE_*` variables live in Vercel, not in a local `.env`). If the CLI says the token is invalid, run `vercel login` and approve the device code in a browser. `VITE_PDF_BUCKET=jscv` is set for **Production only** (`vercel env ls` shows names/targets, not values); Preview/Development builds use legacy long links.
- **Corporate TLS inspection (Zscaler) on this machine:** `curl`/Node trust it via the macOS keychain, but gcloud's bundled Python does not (`CERTIFICATE_VERIFY_FAILED`). Workaround without disabling verification: export the keychains to a PEM (`security find-certificate -a -p /Library/Keychains/System.keychain /System/Library/Keychains/SystemRootCertificates.keychain ~/Library/Keychains/login.keychain-db > /tmp/ca.pem`) and set `CLOUDSDK_CORE_CUSTOM_CA_CERTS_FILE=/tmp/ca.pem`; use a throwaway `CLOUDSDK_CONFIG` dir and delete it afterwards.
- `node_modules/`, `dist/`, `.vercel/`, `.env` and `.env.local` are git-ignored (other `.env.*` variants are **not**).

---

## 12. How to… (recipes)

**Add a field to an invoice (e.g., notes, GST no.)**
1. Add it to `invoiceDraft` initial state and `resetDraft` in `AppContext.jsx` (both places).
2. Collect it in the right wizard screen via `updateDraft` (`CustomerInfo` for customer-level data).
3. Pass it in the `createInvoice({...})` call in `ReviewInvoice.jsx`. **Fields not listed there are not saved.**
4. Render it in `PDFViewer.jsx` (preview), `InvoiceDetails.jsx`, and `pdfGenerator.js` (the real PDF).
5. Update §6.1 of this doc. No migration is needed for Firestore, but old docs lack the field; render defensively.

**Change the discount/total rule** → §7.1: update `AppContext.calculateTotals`/`calculateItemFinal` *and* every duplicated per-item snippet; consider consolidating into one util. Existing invoices keep stored totals.

**Change PDF layout/branding** → edit `pdfGenerator.js` (positions are absolute; adjust `y` increments carefully), mirror in `PDFViewer.jsx` preview, and remember the localStorage image cache (§9). Check page overflow with many items (autotable paginates but the status badge/footer positions are fixed relative to the last table row and the page bottom).

**Add a screen** → §4.1 (file in `src/screens/`, import + `<ProtectedRoute>` route in `App.jsx`, add a Dashboard menu entry in `Dashboard.jsx#menuItems` if user-facing, follow §10 skeleton).

**Add a Firestore collection or field** → add a `where('userId','==',user.uid)` `onSnapshot` in `AppContext`'s effect (+ cleanup), keep queries free of `orderBy` and sort client-side, stamp `userId` on writes, expose through the context `value`.

**Change the share message / WhatsApp behaviour** → `ShareInvoice.jsx` (`shareMessage`, `handleWhatsAppShare`, `handleEmailShare`, `handleReminder`) and the two duplicate messages in `InvoiceDetails.jsx#handleShare` (PDF uploaded / not uploaded). The message is `JS Fashion Jewellery` / `Invoice: <id>` / `Customer: <name>` (omitted when the optional name is empty) / `Total: ₹…` / `View attached invoice ↓`, followed by the PDF link. The reminder and the email body reuse `shareMessage`, so they get the same lines. Links always come from `getPdfLocation` (`src/utils/pdfLink.js`). Keep `window.open` early in the handler (§8.1).

**Add a product-type attribute** → `addProductType`/`updateProductType` in `AppContext`, `AddEditProductType.jsx`, and note defaults are virtual (§6.3).

**Anything touching auth** → test only with real Firebase config; phone auth requires the host in Firebase "Authorized domains" and an enabled Phone provider.

---

## 13. Known issues, quirks & risks (verified in code)

Don't "fix" these silently as part of unrelated work; mention them or fix deliberately.

### 13.1 Stale README
- Says "Database: LocalStorage"; actual: Firestore + Storage.
- Documents an invoice-level `discount_percent` and discount toggle; actual: per-item discounts only.
- Says PDF is purple/gold; actual PDF header is maroon (`#A3345D`) + gold.
- `cd js_jewels` in the install steps (folder is `js_jewels_app`).

### 13.2 Dead code paths
- `ShareInvoice.jsx` and `InvoiceDetails.jsx` append "(after X% discount)" when `invoice.discount_percent > 0`, but that field is **never written**, so the suffix never appears.
- `calculateItemFinal` is destructured in `AddItems.jsx` but unused (the screen recomputes inline). `Percent` icon is imported but unused there.

### 13.3 Unused modules
`src/utils/helpers.js` (`formatCurrency`, `formatDate`, `formatPhone`, `generateId`, `isValidPhone`, `calculateInvoiceTotals` (legacy invoice-level discount), `debounce`, `storage`) is **not imported anywhere**; `components/ui/Input.jsx` and `Toggle.jsx` are never rendered (`Login`/`CustomerInfo` import `Input` but use raw `<input>`). `index.css` also has unused `.toggle-switch*` classes. Don't assume these reflect live behaviour.

### 13.4 Refresh/deep-link behaviour
Draft and `currentInvoice` are in memory. Reloading `/invoice/payment|pdf|share` redirects to `/dashboard` (guards call `navigate('/dashboard')` during render). Reloading `/invoice/items|review` shows an empty draft. `InvoiceDetails` re-hydrates from `invoices` and also sets `currentInvoice`. **Anything that reloads the page mid-flow (Android pull-to-refresh, PWA/browser reload) silently drops the draft**; to a user this looks like the screen "going blank" and coming back empty.

### 13.4a "Blank screen" causes (investigated 2026-12-13)
- **Root cause of the reported blank (typing `ni` in the product-type search, which matches only "Night dress"):** the on-screen keyboard shrinks only the *visual* viewport on Android Chrome (≥108) and iOS Safari, while `position: fixed` elements stay put. When the filtered list shrank to 0–1 items the bottom-anchored sheet collapsed to a short strip at the very bottom of the layout viewport, i.e. entirely behind the keyboard, leaving only the dimmed backdrop. Long result lists reached above the keyboard, hence "sometimes". Fixed in `BottomSheet` by following `window.visualViewport` (see §10). Reproduced in a model (fake `visualViewport`, layout viewport unchanged): 9 of 15 keyboard/search scenarios failed before the fix and all 15 pass after; the real-device behaviour was confirmed by the user's report, not by running a phone.
- A render exception unmounts the whole React tree (blank white page). `main.jsx` now wraps the app in `ErrorBoundary`, so a crash shows an error message + "Back to Dashboard" instead. If a user reports a blank screen again, ask for that message.
- Product-type documents are untrusted data: code must not call string methods on `type.name` without a guard (`AddItems.visibleTypes` now ignores docs whose `name` isn't a non-empty string; reproduced: one nameless doc blanked the app). Live data was checked on 2026-12-13: 47 `product_types` docs, all valid.
- The product-type sheet lists every saved type (47 at last check, ~4.6 screens). The search box scrolls out of view with the list (not sticky).
- **How to test sheet/keyboard behaviour without a phone:** run the real `AddItems`/`BottomSheet`/`AppContext` in a throwaway Vite harness outside the repo (alias `firebase/*` and `config/firebase` to stubs, symlink the app's `node_modules`, set `cacheDir` outside the repo), drive it with `playwright-core` + system Chrome (`devices['Pixel 7']`), and inject a fake `window.visualViewport` via `addInitScript` (EventTarget with `height`/`offsetTop`) to emulate the keyboard. Desktop Chrome can't emulate real IME/pull-to-refresh; a plain viewport resize models the *older* "resize content" keyboard mode and **hides** this bug, so always test the visual-viewport mode too. Delete the harness afterwards.

### 13.5 Product-type defaults (see §6.3), Dashboard wording
Defaults vanish after the first custom type. Dashboard "Today's Sales" shows the **count** of today's invoices, not the amount.

### 13.6 Security / privacy (needs a human decision)
- **Rules (read from the live project on 2026-12-13; they are still not in the repo, so keep this in sync if they change):**
  - `cloud.firestore`: `match /{document=**} { allow read, write: if request.auth != null; }` — **any signed-in user can read and write every user's invoices and product types.** Per-user isolation exists only as the client-side `where('userId' == uid)` filter. Because sign-in is phone OTP open to any number, this is a real exposure of customer PII (names, phones, addresses). A proper fix is `resource.data.userId == request.auth.uid` (reads/updates/deletes) and `request.resource.data.userId == request.auth.uid` (creates), and/or an allow-list on `request.auth.token.phone_number`.
  - `firebase.storage/js-jewels.firebasestorage.app` (legacy bucket): `invoices/{invoiceId}` is `allow read: if true; allow write: if request.auth != null;`, everything else requires auth. Listing the folder anonymously returns 403 (verified), but any signed-in user can overwrite or delete any legacy invoice PDF.
  - `firebase.storage/jscv` (short-link bucket): `match /{file}` with `allow read: if false; allow create: if request.auth != null && contentType == 'application/pdf' && size < 2 MB` (create-only: no overwrite, no delete from clients).
- **Legacy PDFs** are fetched via an **unauthenticated direct URL** whose path is `invoices/Inv_<epoch ms>.pdf`: guessable, and the PDFs contain customer name, phone and address. New invoices (when `VITE_PDF_BUCKET` is set) use unguessable random 8-char names in a dedicated bucket, but this only holds if that bucket's listing stays blocked (§6.4); anyone with a link can still view it, there is no expiry, and revoking means deleting the object. Old invoices are not migrated.
- `public/Inv_1769704793244.pdf` is a real-looking sample invoice committed and shipped to production; confirm it contains no real customer data.
- Deleting an invoice leaves its PDF in Storage.

### 13.7 Smaller quirks
- `SalesReports` date inputs are parsed with `new Date('YYYY-MM-DD')` (UTC midnight) and defaults use `toISOString()`; in IST this can shift the start bound by ~5.5 h and the "today" default near midnight.
- `InvoiceDetails.handleDownload` doesn't `await preloadPDFAssets()` (see §9).
- `ReviewInvoice` has no guard against an empty draft (e.g. after a reload of `/invoice/review`), so "Generate Invoice" can save an invoice with no items and a 0 total. It also guards double-submit only with local `isSubmitting` (no idempotency).
- `invoice_id` uses `Date.now()` (collision-prone only if two invoices are created in the same millisecond).
- Uses `alert()` for some errors; no toast system.
- No loading UI for `AppContext.loading`. (A top-level `ErrorBoundary` exists; there are no per-screen boundaries.)

---

## 14. Repository / deployment state (at time of writing)

- **State as of 2026-12-13:** everything described in this doc is committed on `phase1` in four topic commits (short PDF links + `Customer:` line in share messages; product-type search + blank-screen fixes; Customer Details sticky footer; this doc + README) and is also what production runs (deployed with `vercel --prod --yes` from the same tree before it was committed). Run `git status` / `git log` for the current state; commits are local until pushed (`origin` = `schittimi/js-jewels`, `upstream` = `sreekanthc9/js-jewels`).
- **Untracked stray file:** `src/screens/invoice/mylab.code-workspace` (a VS Code workspace file, not part of the app). Don't commit it; don't treat it as source.
- Recent history (newest first): contact picker for Android → WhatsApp direct-message fix → footer/"tap here" → qty ± UI + share from detail → async PDF upload + pre-formed URL → removed short-URL dependency → sales reports/delete/home button → item-level discounts → logo/QR banner → initial app files.

---

## 15. Agent working agreements for this repo

1. **Read this file first; don't re-survey the app.** Open only the files your task touches (§3, §12 tell you which).
2. Treat `old_js_jewels/` as read-only history. The active app is `js_jewels_app/`.
3. Make surgical edits; match the target file's style (semicolons vs none, quotes, Tailwind class patterns).
4. After changes run `npm run build` (or the temp-dir variant in §2). There are no tests/linters; don't claim otherwise.
5. Never commit `.env`, Firebase secrets, `dist/`, or `.vercel/`. Don't print env values.
6. If you change behaviour documented here (routes, data model, flows, constants), **update this file in the same change**.
7. Anything in §13.6 (rules, public PDFs) is a product/security decision: surface it, don't change it unprompted.
