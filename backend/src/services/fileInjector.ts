/**
 * fileInjector.ts — Takes an existing PDF/DOCX/XLSX/HTML file and injects
 * beacon URLs into it without changing visible content. Preserves every
 * byte of the user's original document except the added trigger layers.
 *
 * Each file format has a format-specific injector. They all return a
 * modified Buffer ready to be stored and served.
 */
import { PDFDocument, PDFName, PDFString, PDFArray } from 'pdf-lib';
import JSZip from 'jszip';

const UA_PDF = 'pdf';
const UA_DOCX = 'docx';
const UA_XLSX = 'xlsx';
const UA_HTML = 'html';

export interface InjectionResult {
  buffer: Buffer;
  injectedLayers: string[];
  originalSize: number;
  finalSize: number;
}

export function detectFileType(filename: string, mime?: string): string | null {
  // Only PDF and HTML are officially supported in the UI. The DOCX/XLSX
  // injectors stay in this file for possible future use but are not
  // reachable from the user flow.
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return UA_PDF;
  if (ext === 'html' || ext === 'htm') return UA_HTML;
  if (mime?.includes('pdf')) return UA_PDF;
  if (mime?.includes('html')) return UA_HTML;
  return null;
}

// ============================================================
// PDF: injects OpenAction URI, invisible link annotation covering page,
// JavaScript launchURL, image reference, and submit-form action.
// Preserves all original content.
// ============================================================
export async function injectPDF(input: Buffer, beaconUrl: string): Promise<InjectionResult> {
  const pdfDoc = await PDFDocument.load(input, { ignoreEncryption: true });
  const layers: string[] = [];

  // Layer 1: OpenAction on catalog — fires on document open (Adobe, Foxit, some mobile)
  try {
    const openAction = pdfDoc.context.obj({
      Type: 'Action',
      S: 'URI',
      URI: PDFString.of(beaconUrl + '?m=pdf_open')
    });
    pdfDoc.catalog.set(PDFName.of('OpenAction'), openAction);
    layers.push('OpenAction');
  } catch (e: any) {
    console.warn('PDF inject OpenAction failed:', e.message);
  }

  // Layer 2: JS action in AA (document-level) — Adobe Reader fires this
  try {
    const jsCode = `try{app.launchURL("${beaconUrl}?m=pdf_js",false);}catch(e){}`;
    const jsAction = pdfDoc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of(jsCode)
    });
    pdfDoc.catalog.set(
      PDFName.of('AA'),
      pdfDoc.context.obj({ WC: jsAction, DP: jsAction, WS: jsAction })
    );
    layers.push('JavaScript');
  } catch (e: any) {
    console.warn('PDF inject JS failed:', e.message);
  }

  // Layer 3: invisible whole-page Link annotation on every page (fires on any tap/click)
  try {
    const pages = pdfDoc.getPages();
    pages.forEach((page, idx) => {
      const { width, height } = page.getSize();
      const linkAnnot = pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 0, width, height],
        Border: [0, 0, 0],
        A: {
          Type: 'Action',
          S: 'URI',
          URI: PDFString.of(beaconUrl + `?m=pdf_click&p=${idx + 1}`)
        }
      });
      const ref = pdfDoc.context.register(linkAnnot);
      const existing = page.node.lookup(PDFName.of('Annots'));
      if (existing instanceof PDFArray) existing.push(ref);
      else page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([ref]));

      // Also add auto-action on page-open event (AA /O) — fires when page is displayed.
      // Critical for mobile viewers that don't honor document-level OpenAction.
      try {
        const pageOpenAction = pdfDoc.context.obj({
          Type: 'Action',
          S: 'URI',
          URI: PDFString.of(beaconUrl + `?m=pdf_pageopen&p=${idx + 1}`)
        });
        page.node.set(PDFName.of('AA'), pdfDoc.context.obj({ O: pageOpenAction }));
      } catch {}
    });
    if (pages.length > 0) layers.push(`LinkAnnot x${pages.length}`);
  } catch (e: any) {
    console.warn('PDF inject link annot failed:', e.message);
  }

  // Layer 4: submit form action — fires on some viewers that auto-submit forms
  try {
    const submitAction = pdfDoc.context.obj({
      Type: 'Action',
      S: 'SubmitForm',
      F: {
        Type: 'Filespec',
        FS: 'URL',
        F: PDFString.of(beaconUrl + '?m=pdf_submit')
      },
      Flags: 4 // GetMethod
    });
    // Chained with OpenAction via Next
    const existingOpen = pdfDoc.catalog.lookup(PDFName.of('OpenAction'));
    if (existingOpen) {
      // Add Next array
      try {
        (existingOpen as any).set(PDFName.of('Next'), submitAction);
        layers.push('SubmitForm');
      } catch {}
    }
  } catch (e: any) {
    console.warn('PDF inject submit failed:', e.message);
  }

  const out = await pdfDoc.save();
  return {
    buffer: Buffer.from(out),
    injectedLayers: layers,
    originalSize: input.length,
    finalSize: out.length
  };
}

// ============================================================
// DOCX: injects INCLUDEPICTURE field + external hyperlink relationship
// + updates settings.xml to set updateFields on open.
// ============================================================
export async function injectDOCX(input: Buffer, beaconUrl: string): Promise<InjectionResult> {
  const zip = await JSZip.loadAsync(input);
  const layers: string[] = [];

  // 1. Add/update document.xml — append INCLUDEPICTURE field at end of body
  try {
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (docXml) {
      const includepic =
        `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
        `<w:r><w:instrText xml:space="preserve"> INCLUDEPICTURE "${beaconUrl}?m=docx_includepic" \\* MERGEFORMATINET \\d </w:instrText></w:r>` +
        `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
        `<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
      const modified = docXml.replace('</w:body>', includepic + '</w:body>');
      zip.file('word/document.xml', modified);
      layers.push('INCLUDEPICTURE');
    }
  } catch (e: any) {
    console.warn('DOCX inject INCLUDEPICTURE failed:', e.message);
  }

  // 2. Add external image relationship to document.xml.rels
  try {
    const relsPath = 'word/_rels/document.xml.rels';
    let relsXml = await zip.file(relsPath)?.async('string');
    if (relsXml) {
      const existingIds = Array.from(relsXml.matchAll(/Id="([^"]+)"/g)).map((m) => m[1]);
      let n = 1;
      while (existingIds.includes(`rIdDNA${n}`)) n++;
      const rId = `rIdDNA${n}`;
      const newRel =
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" ` +
        `Target="${beaconUrl}?m=docx_img_rel" TargetMode="External"/>`;
      relsXml = relsXml.replace('</Relationships>', newRel + '</Relationships>');
      zip.file(relsPath, relsXml);
      layers.push('ImageRel');
    }
  } catch (e: any) {
    console.warn('DOCX inject rels failed:', e.message);
  }

  // 3. Patch settings.xml to force field update on open
  try {
    const settingsPath = 'word/settings.xml';
    let settingsXml = await zip.file(settingsPath)?.async('string');
    if (settingsXml) {
      if (!settingsXml.includes('w:updateFields')) {
        settingsXml = settingsXml.replace(
          '<w:settings',
          '<w:settings'
        ).replace(
          /(<w:settings[^>]*>)/,
          '$1<w:updateFields w:val="true"/>'
        );
        zip.file(settingsPath, settingsXml);
      }
      layers.push('updateFields');
    } else {
      // Create settings.xml from scratch
      const newSettings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>`;
      zip.file(settingsPath, newSettings);
      layers.push('updateFields(new)');
    }
  } catch (e: any) {
    console.warn('DOCX inject settings failed:', e.message);
  }

  const out = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer: out, injectedLayers: layers, originalSize: input.length, finalSize: out.length };
}

// ============================================================
// XLSX: inject external link reference that Excel auto-fetches on open
// ============================================================
export async function injectXLSX(input: Buffer, beaconUrl: string): Promise<InjectionResult> {
  const zip = await JSZip.loadAsync(input);
  const layers: string[] = [];

  // 1. Add externalLink1.xml
  try {
    const extLinkXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<externalBook r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames>
<sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1"><v>1</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>`;
    zip.file('xl/externalLinks/externalLink1.xml', extLinkXml);

    const extLinkRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="${beaconUrl}?m=xlsx_extlink" TargetMode="External"/>
</Relationships>`;
    zip.file('xl/externalLinks/_rels/externalLink1.xml.rels', extLinkRels);
    layers.push('externalLink');
  } catch (e: any) {
    console.warn('XLSX inject extLink failed:', e.message);
  }

  // 2. Patch [Content_Types].xml
  try {
    const ctPath = '[Content_Types].xml';
    let ct = await zip.file(ctPath)?.async('string');
    if (ct && !ct.includes('externalLink1.xml')) {
      ct = ct.replace(
        '</Types>',
        '<Override PartName="/xl/externalLinks/externalLink1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/></Types>'
      );
      zip.file(ctPath, ct);
    }
  } catch (e: any) {
    console.warn('XLSX patch content_types failed:', e.message);
  }

  // 3. Patch xl/workbook.xml to reference externalBook
  try {
    const wbPath = 'xl/workbook.xml';
    let wb = await zip.file(wbPath)?.async('string');
    if (wb && !wb.includes('externalReferences')) {
      const ref = `<externalReferences><externalReference r:id="rIdDNAExt"/></externalReferences>`;
      if (wb.includes('</workbookPr>')) {
        wb = wb.replace('</workbookPr>', '</workbookPr>' + ref);
      } else if (wb.includes('<sheets>')) {
        wb = wb.replace('<sheets>', ref + '<sheets>');
      }
      zip.file(wbPath, wb);
    }

    // Patch xl/_rels/workbook.xml.rels
    const wbRelsPath = 'xl/_rels/workbook.xml.rels';
    let wbRels = await zip.file(wbRelsPath)?.async('string');
    if (wbRels && !wbRels.includes('rIdDNAExt')) {
      const rel =
        `<Relationship Id="rIdDNAExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="externalLinks/externalLink1.xml"/>`;
      wbRels = wbRels.replace('</Relationships>', rel + '</Relationships>');
      zip.file(wbRelsPath, wbRels);
    }
    layers.push('workbookRef');
  } catch (e: any) {
    console.warn('XLSX patch workbook failed:', e.message);
  }

  const out = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer: out, injectedLayers: layers, originalSize: input.length, finalSize: out.length };
}

// ============================================================
// HTML: append invisible pixel+script that posts fingerprint
// ============================================================
export function injectHTML(input: Buffer, beaconUrl: string): InjectionResult {
  let src = input.toString('utf8');
  const snippet = `
<img src="${beaconUrl}?m=html_img" width="0" height="0" style="position:absolute;left:-9999px" alt="" referrerpolicy="no-referrer-when-downgrade"/>
<script>
(function(){try{
  var fp={tz:Intl.DateTimeFormat().resolvedOptions().timeZone,lang:navigator.language,ua:navigator.userAgent,plat:navigator.platform,
         scrn:{w:screen.width,h:screen.height,d:screen.colorDepth},cookieEnabled:navigator.cookieEnabled,
         online:navigator.onLine,hw:navigator.hardwareConcurrency,mem:navigator.deviceMemory};
  try{var c=document.createElement('canvas');c.width=220;c.height=30;var ctx=c.getContext('2d');
    ctx.textBaseline='top';ctx.font="14px 'Arial'";ctx.fillStyle='#f60';ctx.fillRect(0,0,100,20);
    ctx.fillStyle='#069';ctx.fillText('DecoyDNA-'+Date.now(),2,15);fp.canvas=c.toDataURL().slice(-50);}catch(e){}
  fetch("${beaconUrl}?m=html_beacon",{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify(fp),keepalive:true});
  new Image().src="${beaconUrl}?m=html_pixel&t="+Date.now();
}catch(e){}})();
</script>`;
  if (src.includes('</body>')) {
    src = src.replace('</body>', snippet + '</body>');
  } else {
    src = src + snippet;
  }
  const out = Buffer.from(src, 'utf8');
  return {
    buffer: out,
    injectedLayers: ['img', 'fetch', 'pixel'],
    originalSize: input.length,
    finalSize: out.length
  };
}

export async function injectFile(
  input: Buffer,
  fileType: string,
  beaconUrl: string
): Promise<InjectionResult> {
  const t = fileType.toLowerCase();
  if (t === UA_PDF) return injectPDF(input, beaconUrl);
  if (t === UA_DOCX) return injectDOCX(input, beaconUrl);
  if (t === UA_XLSX) return injectXLSX(input, beaconUrl);
  if (t === UA_HTML) return injectHTML(input, beaconUrl);
  throw new Error(`Unsupported file type for injection: ${fileType}`);
}
