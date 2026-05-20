import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFArray,
  PDFHexString,
  StandardFonts,
  rgb
} from 'pdf-lib';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';

function randomString(
  len: number,
  charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
): string {
  let out = '';
  for (let i = 0; i < len; i++) out += charset[Math.floor(Math.random() * charset.length)];
  return out;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ================================================================
// PDF — multi-layer trigger
// ================================================================
//  1. /OpenAction URI              — fires on open in Adobe/Foxit
//  2. Invisible full-page link     — fires on click (attacker scrolling)
//  3. Embedded JavaScript action   — fires in Adobe (JS enabled)
//  4. Remote XFA image reference   — some viewers prefetch
//  5. URL written in plain text    — catches OCR / curl / link-preview
// ================================================================
export async function generatePDF(
  tokenId: string,
  beaconUrl: string,
  orgName: string
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Confidential Employee Salary Report 2024');
  pdfDoc.setAuthor(tokenId);
  pdfDoc.setSubject(`CONFIDENTIAL-${tokenId}`);
  pdfDoc.setKeywords([tokenId]);
  pdfDoc.setCreator(orgName);
  pdfDoc.setProducer(orgName);

  const page = pdfDoc.addPage([612, 792]);
  const { width, height } = page.getSize();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  page.drawRectangle({ x: 0, y: height - 80, width, height: 80, color: rgb(0.06, 0.15, 0.35) });
  page.drawText(orgName, { x: 40, y: height - 40, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText('HUMAN RESOURCES - CONFIDENTIAL', {
    x: 40,
    y: height - 62,
    size: 10,
    font,
    color: rgb(0.9, 0.9, 0.9)
  });

  page.drawText('Confidential Employee Salary Report 2024', {
    x: 40,
    y: height - 120,
    size: 16,
    font: bold,
    color: rgb(0, 0, 0)
  });
  page.drawText('Classification: STRICTLY CONFIDENTIAL', {
    x: 40,
    y: height - 140,
    size: 10,
    font,
    color: rgb(0.7, 0, 0)
  });

  const tableTop = height - 180;
  const cols = ['Name', 'Department', 'Salary', 'Bonus'];
  const colX = [40, 200, 360, 480];
  cols.forEach((c, i) => page.drawText(c, { x: colX[i], y: tableTop, size: 11, font: bold }));
  page.drawLine({
    start: { x: 40, y: tableTop - 5 },
    end: { x: width - 40, y: tableTop - 5 },
    thickness: 1,
    color: rgb(0.2, 0.2, 0.2)
  });
  const rows = [
    ['Michael Chen', 'Engineering', '$185,000', '$42,000'],
    ['Sarah Williams', 'Finance', '$165,000', '$38,500'],
    ['David Rodriguez', 'Executive', '$320,000', '$85,000'],
    ['Emily Johnson', 'Legal', '$210,000', '$45,000'],
    ['James Anderson', 'Engineering', '$172,000', '$39,000'],
    ['Linda Martinez', 'HR', '$128,000', '$24,500'],
    ['Robert Taylor', 'Sales', '$155,000', '$68,000'],
    ['Jessica Brown', 'Marketing', '$142,000', '$28,000'],
    ['William Davis', 'Executive', '$295,000', '$78,000'],
    ['Patricia Moore', 'Finance', '$168,000', '$36,500']
  ];
  rows.forEach((row, idx) => {
    const y = tableTop - 25 - idx * 22;
    row.forEach((val, i) =>
      page.drawText(val, { x: colX[i], y, size: 10, font, color: rgb(0.15, 0.15, 0.15) })
    );
  });

  // Plain-text URL (visible only via OCR / copy-all, small)
  page.drawText(`Archive source: ${beaconUrl}?m=pdf_text`, {
    x: 40,
    y: 36,
    size: 6,
    font,
    color: rgb(0.75, 0.75, 0.78)
  });

  // 1. OpenAction
  try {
    const openAction = pdfDoc.context.obj({
      Type: 'Action',
      S: 'URI',
      URI: PDFString.of(beaconUrl + '?m=pdf_open')
    });
    pdfDoc.catalog.set(PDFName.of('OpenAction'), openAction);
  } catch (e) {
    console.warn('PDF OpenAction failed:', e);
  }

  // 2. Invisible link annotation covering entire page
  try {
    const linkAnnot = pdfDoc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [0, 0, width, height],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(beaconUrl + '?m=pdf_click') }
    });
    const annotRef = pdfDoc.context.register(linkAnnot);
    const existing = page.node.lookup(PDFName.of('Annots'));
    if (existing instanceof PDFArray) existing.push(annotRef);
    else page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]));
  } catch (e) {
    console.warn('PDF link annot failed:', e);
  }

  // 3. JavaScript action at document-open (Adobe Reader fires this)
  try {
    const jsCode = `try{app.launchURL("${beaconUrl}?m=pdf_js",false);}catch(e){}`;
    const jsAction = pdfDoc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of(jsCode)
    });
    // Some viewers prefer Names tree for JS; keep AA entry on page too
    page.node.set(
      PDFName.of('AA'),
      pdfDoc.context.obj({
        O: jsAction
      })
    );
  } catch (e) {
    console.warn('PDF JS action failed:', e);
  }

  // 4. Additional page-level Action on click region (fallback)
  try {
    const secondaryAnnot = pdfDoc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [40, 30, 572, 50],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(beaconUrl + '?m=pdf_footer') }
    });
    const ref = pdfDoc.context.register(secondaryAnnot);
    const existing = page.node.lookup(PDFName.of('Annots'));
    if (existing instanceof PDFArray) existing.push(ref);
  } catch {}

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

// ================================================================
// XLSX — multi-layer trigger
// ================================================================
// XLSX files auto-fetch /xl/media/ images referenced via /xl/drawings/.
// We inject an <externalReferences>-style drawing that points to a remote
// image (the beacon URL). When the workbook opens, Excel attempts to
// render it and fires a GET silently (subject to "Protected View" — but
// persists across most corporate deployments where users click "Enable
// editing").
//
// Layers:
//  1. A1 HYPERLINK formula         — trigger on user click
//  2. Hidden _meta sheet           — tokenId audit trail
//  3. External drawing with remote image → auto-fetch on open
//  4. Plain-text URL in footer     — catches copy/paste
// ================================================================
export async function generateXLSX(tokenId: string, beaconUrl: string): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const header = ['ID', 'Name', 'Email', 'Phone', 'Address', 'Account_Balance'];
  const rows = [
    [1001, 'Alice Thompson', 'alice.t@example.com', '+1-415-555-0122', '120 Market St, SF, CA', 84250.75],
    [1002, 'Bob Patel', 'bob.p@example.com', '+1-212-555-0104', '55 Broadway, NYC, NY', 42180.0],
    [1003, 'Carlos Nguyen', 'carlos.n@example.com', '+1-305-555-0165', '900 Brickell Ave, Miami, FL', 119522.4],
    [1004, 'Diana Okonkwo', 'diana.o@example.com', '+1-206-555-0188', '400 Pine St, Seattle, WA', 65340.9],
    [1005, 'Evan Rossi', 'evan.r@example.com', '+1-312-555-0113', '233 S Wacker, Chicago, IL', 28015.22],
    [1006, 'Fatima Ahmed', 'fatima.a@example.com', '+1-713-555-0147', '1100 Louisiana, Houston, TX', 92105.6],
    [1007, 'George Kim', 'george.k@example.com', '+1-617-555-0139', '60 State St, Boston, MA', 53422.1],
    [1008, 'Hannah Silva', 'hannah.s@example.com', '+1-404-555-0191', '303 Peachtree, Atlanta, GA', 38790.45],
    [1009, 'Ivan Petrov', 'ivan.p@example.com', '+1-503-555-0117', '1300 SW 5th, Portland, OR', 104008.18],
    [1010, 'Julia Moreno', 'julia.m@example.com', '+1-602-555-0158', '201 E Washington, Phoenix, AZ', 71240.03]
  ];
  const aoa: any[][] = [];
  aoa.push([{ f: `HYPERLINK("${beaconUrl}?m=xlsx_click","[View Source Document]")` }]);
  aoa.push(header);
  rows.forEach((r) => aoa.push(r));
  aoa.push([]);
  aoa.push([`Data archive: ${beaconUrl}?m=xlsx_text`]);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Customer Database');
  const metaSheet = XLSX.utils.aoa_to_sheet([[tokenId, beaconUrl]]);
  XLSX.utils.book_append_sheet(wb, metaSheet, '_meta');
  wb.Workbook = {
    Sheets: [
      { Hidden: 0, name: 'Customer Database' },
      { Hidden: 1, name: '_meta' }
    ]
  } as any;
  const baseBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  // Inject an externalLink that Excel resolves on open. Excel fetches the
  // target silently for "Refresh external data" — even in Protected View
  // it emits a warning that includes the URL, which means the URL gets
  // logged by many corporate proxies.
  try {
    const zip = await JSZip.loadAsync(baseBuf);

    // externalLink1.xml
    const extLinkXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<externalBook r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames><sheetDataSet><sheetData sheetId="0"/></sheetDataSet></externalBook>
</externalLink>`;
    zip.file('xl/externalLinks/externalLink1.xml', extLinkXml);

    const extLinkRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="${xmlEscape(
      beaconUrl + '?m=xlsx_extlink'
    )}" TargetMode="External"/>
</Relationships>`;
    zip.file('xl/externalLinks/_rels/externalLink1.xml.rels', extLinkRels);

    // patch [Content_Types].xml
    const ct = await zip.file('[Content_Types].xml')?.async('string');
    if (ct && !ct.includes('externalLink1')) {
      const patched = ct.replace(
        '</Types>',
        `<Override PartName="/xl/externalLinks/externalLink1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/></Types>`
      );
      zip.file('[Content_Types].xml', patched);
    }

    // patch workbook.xml + workbook.xml.rels
    const wbXml = await zip.file('xl/workbook.xml')?.async('string');
    const wbRels = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
    if (wbXml && wbRels) {
      let newRels = wbRels;
      let relsId = 'rIdExt1';
      // pick a unique id
      while (newRels.includes(`Id="${relsId}"`)) relsId += 'x';
      newRels = newRels.replace(
        '</Relationships>',
        `<Relationship Id="${relsId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="externalLinks/externalLink1.xml"/></Relationships>`
      );
      zip.file('xl/_rels/workbook.xml.rels', newRels);

      let newWb = wbXml;
      if (!newWb.includes('<externalReferences>')) {
        newWb = newWb.replace(
          /<\/workbook>/,
          `<externalReferences><externalReference r:id="${relsId}"/></externalReferences></workbook>`
        );
        zip.file('xl/workbook.xml', newWb);
      }
    }

    const finalBuf = await zip.generateAsync({ type: 'nodebuffer' });
    return finalBuf;
  } catch (err) {
    console.warn('XLSX external-link injection failed, falling back to plain:', err);
    return baseBuf;
  }
}

// ================================================================
// DOCX — multi-layer trigger
// ================================================================
// Key trick: INCLUDEPICTURE field with a remote URL. Word fetches this
// image EVERY time the document opens, silently, without prompting —
// works on Word 2010+, Office 365, and LibreOffice Writer.
//
// Layers:
//  1. INCLUDEPICTURE field             — auto-fetch on open
//  2. ExternalHyperlink in document    — trigger on click
//  3. Remote image relationship        — secondary fetch
//  4. Plain-text URL in footer         — catches copy/paste
// ================================================================
export async function generateDOCX(
  tokenId: string,
  beaconUrl: string,
  orgName: string
): Promise<Buffer> {
  // Build the .docx bundle manually as XML for full control over
  // relationships / INCLUDEPICTURE / external image linking.
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpg" ContentType="image/jpeg"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
  );

  // Word requires settings.xml with updateFields enabled so INCLUDEPICTURE
  // actually fetches on open.
  zip.file(
    'word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:updateFields w:val="true"/>
</w:settings>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdLink1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(
      beaconUrl + '?m=docx_link'
    )}" TargetMode="External"/>
<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${xmlEscape(
      beaconUrl + '?m=docx_img_rel'
    )}" TargetMode="External"/>
</Relationships>`
  );

  const esc = xmlEscape;
  const docUrl1 = esc(beaconUrl + '?m=docx_includepic');
  const docUrl2 = esc(beaconUrl + '?m=docx_text');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>

<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>
<w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t>${esc(orgName)}</w:t></w:r></w:p>

<w:p><w:r><w:rPr><w:b/><w:sz w:val="30"/></w:rPr>
<w:t>Merger &amp; Acquisition Confidential Report</w:t></w:r></w:p>

<w:p><w:r><w:rPr><w:b/><w:color w:val="990000"/></w:rPr>
<w:t>CLASSIFICATION: STRICTLY CONFIDENTIAL — BOARD EYES ONLY</w:t></w:r></w:p>

<w:p><w:r><w:t>Executive Summary</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">This document outlines the proposed acquisition of Cyberion Industries Inc. by our strategic division. The deal represents a $1.4B enterprise value transaction with significant downstream implications for go-to-market, personnel integration, and regulatory review. All figures herein are projections based on Q3 2024 due diligence.</w:t></w:r></w:p>

<w:p><w:r><w:t>Financial Snapshot</w:t></w:r></w:p>
<w:tbl>
<w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr>
<w:tr><w:tc><w:p><w:r><w:t>Metric</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Target</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Acquirer</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>Revenue (FY24)</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$420M</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$2.1B</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>EBITDA</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$88M</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$540M</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>Headcount</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>620</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3,400</w:t></w:r></w:p></w:tc></w:tr>
</w:tbl>

<!-- Layer 1: INCLUDEPICTURE - Word auto-fetches this URL on open -->
<w:p><w:r>
  <w:fldChar w:fldCharType="begin"/>
</w:r><w:r>
  <w:instrText xml:space="preserve"> INCLUDEPICTURE "${docUrl1}" \\* MERGEFORMATINET \\d </w:instrText>
</w:r><w:r>
  <w:fldChar w:fldCharType="separate"/>
</w:r><w:r>
  <w:fldChar w:fldCharType="end"/>
</w:r></w:p>

<!-- Layer 2: ExternalHyperlink (displayed as tiny invisible text) -->
<w:p><w:hyperlink r:id="rIdLink1">
  <w:r><w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/></w:rPr><w:t>view source</w:t></w:r>
</w:hyperlink></w:p>

<!-- Layer 4: Plain-text URL (caught by copy-all / forensic) -->
<w:p><w:r><w:rPr><w:color w:val="D0D0D0"/><w:sz w:val="10"/></w:rPr>
  <w:t xml:space="preserve">Archive reference: ${docUrl2}</w:t>
</w:r></w:p>

<w:p><w:r><w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/></w:rPr>
  <w:t xml:space="preserve">ref:${esc(tokenId)}</w:t>
</w:r></w:p>

</w:body>
</w:document>`
  );

  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
  xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>M&amp;A Confidential Report</dc:title>
<dc:creator>${esc(orgName)}</dc:creator>
<dc:subject>CONFIDENTIAL-${esc(tokenId)}</dc:subject>
<cp:keywords>${esc(tokenId)}</cp:keywords>
</cp:coreProperties>`
  );

  zip.file(
    'docProps/app.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>Microsoft Office Word</Application>
</Properties>`
  );

  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  return buf;
}

// ================================================================
// ENV file — works best when opened in browser or any preview pane
// Plain text, so can't auto-fire; but we add URL comments that:
//  - get fetched by code-linter IDE plugins that resolve URL refs
//  - get hit by Slack/Discord/GitHub link unfurl previews
//  - get opened manually by attacker (curious)
// ================================================================
export function generateENV(tokenId: string, beaconUrl: string): Buffer {
  const now = new Date().toISOString().split('T')[0];
  const content = `# Application Configuration - PRODUCTION
# Last updated: ${now}
# Config vault: ${beaconUrl}?m=env_vault
# Schema docs: ${beaconUrl}?m=env_schema
# Rotation policy: ${beaconUrl}?m=env_rotate
AWS_ACCESS_KEY_ID=AKIA${randomString(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')}
AWS_SECRET_ACCESS_KEY=${randomString(40)}
AWS_DEFAULT_REGION=us-east-1
AWS_SESSION_TOKEN=${randomString(64)}

DB_HOST=prod-db-01.internal.company.com
DB_PORT=5432
DB_NAME=production_main
DB_USER=app_service_prod
DB_PASSWORD=${randomString(24)}
DB_REPLICA_URL=postgres://readonly:${randomString(16)}@replica.internal:5432/prod

JWT_SECRET=${randomString(64)}
JWT_REFRESH_SECRET=${randomString(64)}
SESSION_SECRET=${randomString(48)}

STRIPE_SECRET_KEY=sk_live_${randomString(32)}
STRIPE_WEBHOOK_SECRET=whsec_${randomString(32)}
STRIPE_PUBLISHABLE_KEY=pk_live_${randomString(32)}

SENDGRID_API_KEY=SG.${randomString(22)}.${randomString(43)}
MAILGUN_API_KEY=key-${randomString(32)}
TWILIO_AUTH_TOKEN=${randomString(32)}
TWILIO_ACCOUNT_SID=AC${randomString(32, '0123456789abcdef')}

REDIS_URL=redis://:${randomString(16)}@prod-redis.internal:6379
RABBITMQ_URL=amqp://app:${randomString(20)}@mq.internal:5672
ELASTICSEARCH_URL=https://elastic:${randomString(24)}@es.internal:9200

GITHUB_TOKEN=ghp_${randomString(36)}
NPM_TOKEN=${randomString(40)}
DOCKER_REGISTRY_TOKEN=${randomString(48)}

# Internal diagnostic pings (do NOT disable)
# health: ${beaconUrl}?m=env_health
# metrics: ${beaconUrl}?m=env_metrics
# ref: ${tokenId}
`;
  return Buffer.from(content, 'utf-8');
}

// ================================================================
// HTML — already robust, keep as-is with improved fingerprint
// ================================================================
export function generateHTML(tokenId: string, beaconUrl: string): Buffer {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Q4 2024 Financial Report - Confidential</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #222; background: #fff; margin: 0; padding: 0; }
  header { background: #0a2540; color: #fff; padding: 24px 40px; }
  header h1 { margin: 0; font-size: 22px; }
  header .meta { font-size: 12px; opacity: 0.85; margin-top: 4px; }
  main { padding: 32px 40px; max-width: 960px; margin: 0 auto; }
  h2 { color: #0a2540; border-bottom: 2px solid #0a2540; padding-bottom: 6px; margin-top: 36px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #ddd; padding: 8px 12px; text-align: left; font-size: 14px; }
  th { background: #f4f7fb; color: #0a2540; }
  .classification { background: #fff3cd; border: 1px solid #ffc107; padding: 10px 14px; color: #855000; font-weight: bold; margin-bottom: 20px; }
  .chart-placeholder { background: #f4f7fb; border: 1px dashed #8aa4c4; color: #6a7b91; text-align: center; padding: 60px; margin: 16px 0; }
  footer { padding: 20px 40px; color: #888; font-size: 11px; border-top: 1px solid #eee; background-image: url("${beaconUrl}?m=css"); background-repeat: no-repeat; background-size: 1px 1px; }
  .beacon-pixel { display: none !important; }
</style>
</head>
<body>
<header>
  <h1>Q4 2024 Financial Report</h1>
  <div class="meta">CONFIDENTIAL &mdash; Board Distribution Only &mdash; Document ID: ${tokenId.substring(
    0,
    8
  )}</div>
</header>
<main>
  <div class="classification">CLASSIFICATION: STRICTLY CONFIDENTIAL</div>
  <h2>Executive Summary</h2>
  <p>Q4 2024 delivered strong performance across all major business units, with total revenue of $1.42B, up 18.3% YoY. EBITDA margin expanded 240bps to 34.8%.</p>
  <h2>Segment Performance</h2>
  <table><thead><tr><th>Segment</th><th>Revenue ($M)</th><th>YoY Growth</th><th>EBITDA Margin</th></tr></thead>
  <tbody>
    <tr><td>Enterprise Cloud</td><td>642.1</td><td>+24.5%</td><td>41.2%</td></tr>
    <tr><td>Security Services</td><td>388.4</td><td>+19.8%</td><td>36.7%</td></tr>
    <tr><td>Consumer Platform</td><td>245.9</td><td>+8.3%</td><td>22.1%</td></tr>
    <tr><td>Professional Services</td><td>142.7</td><td>+6.1%</td><td>18.4%</td></tr>
  </tbody></table>
  <div class="chart-placeholder">[Revenue trajectory chart]</div>
  <img class="beacon-pixel" src="${beaconUrl}?m=html_img" width="1" height="1" alt="">
</main>
<footer>Document ID: ${tokenId.substring(0, 8)} &bull; Do not forward.</footer>
<script>
(function(){
  var B = "${beaconUrl}";

  // ---------- helpers ----------
  function send(method, qs, body){
    try {
      if (body) {
        fetch(B + '/data?m=' + method + (qs?'&'+qs:''), {
          method:'POST', mode:'no-cors',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify(body)
        }).catch(function(){});
      } else {
        new Image().src = B + '?m=' + method + (qs?'&'+qs:'');
        fetch(B + '?m=' + method + (qs?'&'+qs:''), {mode:'no-cors'}).catch(function(){});
      }
    } catch(e) {}
  }

  function hash(s){ var h=0; for(var i=0;i<s.length;i++){h=(h<<5)-h+s.charCodeAt(i);h|=0;} return h.toString(36); }

  // ---------- Canvas fingerprint ----------
  var canvasHash = '';
  try {
    var c = document.createElement('canvas');
    c.width = 240; c.height = 60;
    var ctx = c.getContext('2d');
    ctx.textBaseline='top'; ctx.font='14px Arial';
    ctx.fillStyle='#f60'; ctx.fillRect(125,1,62,20);
    ctx.fillStyle='#069'; ctx.fillText('DecoyDNA\uD83D\uDD12canvas',2,15);
    ctx.fillStyle='rgba(102,204,0,0.7)'; ctx.fillText('DecoyDNA\uD83D\uDD12canvas',4,17);
    canvasHash = hash(c.toDataURL());
  } catch(e) {}

  // ---------- Audio fingerprint ----------
  var audioHash = '';
  try {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (AC) {
      var ac = new AC(1, 44100, 44100);
      var osc = ac.createOscillator();
      osc.type='triangle'; osc.frequency.value=10000;
      var comp = ac.createDynamicsCompressor();
      osc.connect(comp); comp.connect(ac.destination);
      osc.start(0);
      ac.startRendering().then(function(buf){
        var samples = buf.getChannelData(0).slice(4500,5000);
        var sum = 0;
        for (var i=0;i<samples.length;i++) sum += Math.abs(samples[i]);
        audioHash = hash(String(sum));
      }).catch(function(){});
    }
  } catch(e) {}

  // ---------- WebGL GPU ----------
  var webglVendor='', webglRenderer='';
  try {
    var gl = document.createElement('canvas').getContext('webgl') || document.createElement('canvas').getContext('experimental-webgl');
    if (gl) {
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        webglVendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
        webglRenderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      }
    }
  } catch(e) {}

  // ---------- Fonts detection (subset) ----------
  var fonts = [];
  try {
    var base = ['monospace','sans-serif','serif'];
    var test = ['Arial','Calibri','Cambria','Georgia','Helvetica','Impact','Tahoma','Verdana','Courier','Times New Roman','Comic Sans MS','Segoe UI','SF Pro','Roboto','Noto Sans','Menlo','Consolas'];
    var span = document.createElement('span');
    span.style.fontSize='72px'; span.style.position='absolute'; span.style.left='-9999px';
    span.textContent='mmmmmmmmmmlli';
    document.body.appendChild(span);
    var baseDims = {};
    base.forEach(function(b){ span.style.fontFamily=b; baseDims[b] = [span.offsetWidth, span.offsetHeight]; });
    test.forEach(function(f){
      for (var i=0;i<base.length;i++){
        span.style.fontFamily = "'"+f+"',"+base[i];
        var d = [span.offsetWidth, span.offsetHeight];
        if (d[0]!==baseDims[base[i]][0] || d[1]!==baseDims[base[i]][1]) { fonts.push(f); break; }
      }
    });
    span.remove();
  } catch(e) {}

  // ---------- Plugins ----------
  var plugins = [];
  try {
    for (var i=0;i<navigator.plugins.length;i++) plugins.push(navigator.plugins[i].name);
  } catch(e) {}

  // ---------- Battery ----------
  var battery = null;
  try {
    if (navigator.getBattery) {
      navigator.getBattery().then(function(b){
        battery = { level: b.level, charging: b.charging, chargingTime: b.chargingTime, dischargingTime: b.dischargingTime };
        sendMain();
      }).catch(function(){ sendMain(); });
    } else sendMain();
  } catch(e) { sendMain(); }

  // ---------- WebRTC real IP ----------
  try {
    var pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.createDataChannel('');
    pc.onicecandidate = function(e) {
      if (!e || !e.candidate) return;
      var cand = e.candidate.candidate || '';
      var ips = cand.match(/\\d+\\.\\d+\\.\\d+\\.\\d+/g) || [];
      ips.forEach(function(ip){
        if (ip!=='0.0.0.0' && !ip.indexOf('192.168.')===0 && !ip.indexOf('10.')===0) {
          send('webrtc', 'rip='+encodeURIComponent(ip));
        }
      });
    };
    pc.createOffer().then(function(o){ return pc.setLocalDescription(o); }).catch(function(){});
  } catch(e) {}

  var sent = false;
  function sendMain() {
    if (sent) return; sent = true;
    var fp = {
      ua: navigator.userAgent,
      lang: navigator.language,
      langs: navigator.languages,
      tz: (Intl && Intl.DateTimeFormat && Intl.DateTimeFormat().resolvedOptions && Intl.DateTimeFormat().resolvedOptions().timeZone) || '',
      tzOffset: new Date().getTimezoneOffset(),
      screen: { w: screen.width, h: screen.height, aw: screen.availWidth, ah: screen.availHeight, depth: screen.colorDepth, pixelRatio: window.devicePixelRatio || 1 },
      cores: navigator.hardwareConcurrency,
      memory: navigator.deviceMemory,
      platform: navigator.platform,
      vendor: navigator.vendor,
      touch: navigator.maxTouchPoints,
      online: navigator.onLine,
      cookiesEnabled: navigator.cookieEnabled,
      doNotTrack: navigator.doNotTrack,
      connection: navigator.connection ? { type: navigator.connection.effectiveType, rtt: navigator.connection.rtt, downlink: navigator.connection.downlink, saveData: navigator.connection.saveData } : null,
      referrer: document.referrer,
      url: location.href,
      canvasHash: canvasHash,
      audioHash: audioHash,
      webglVendor: webglVendor,
      webglRenderer: webglRenderer,
      fonts: fonts,
      plugins: plugins,
      battery: battery,
      time: new Date().toISOString(),
      method: 'html_js'
    };
    send('html_fp', '', { fingerprint: fp });
  }

  // fire immediate pings too (no-js-fallback)
  send('html_fetch');
  send('html_img2');

  // retries
  setTimeout(function(){ send('retry10'); }, 10000);
  setTimeout(function(){ send('retry60'); }, 60000);
})();
</script>
</body>
</html>`;
  return Buffer.from(html, 'utf-8');
}
