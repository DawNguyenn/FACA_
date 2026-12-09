/**
 * slideIndexer.js — Boc tach text & ghi chu tung slide .pptx bang STREAMING ZIP (yauzl).
 *
 * Toi uu cho file PowerPoint >= 2GB:
 *  - KHONG doc toan bo file vao RAM (khong dung fs.readFileSync / PizZip).
 *  - Mo stream truc tiep tu o dia bang yauzl (lazyEntries: true), CHI doc:
 *      + ppt/presentation.xml & ppt/_rels/presentation.xml.rels (thu tu slide)
 *      + ppt/slides/slide*.xml (noi dung text)
 *      + ppt/slides/_rels/slide*.xml.rels + ppt/notesSlides/notesSlide*.xml (ghi chu dien gia)
 *    BO QUA HOAN TOAN ppt/media/* (anh/video nang hang GB).
 *  - Ghi DB theo lo (batch multi-row INSERT 50 dong/query) trong Transaction.
 */
const yauzl = require('yauzl');
const { DOMParser } = require('@xmldom/xmldom');
const { poolPromise, sql } = require('../config/db');

const MAX_SLIDE_TEXT_LENGTH = 8000;
const INSERT_BATCH_SIZE = 50;

const ensureSlideIndexesTable = async (pool) => {
    await pool.request().query(`
        IF OBJECT_ID('dbo.SlideIndexes', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.SlideIndexes (
                IndexId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SlideIndexes PRIMARY KEY,
                FileId NVARCHAR(255) NOT NULL,
                FileName NVARCHAR(255) NOT NULL,
                SharePointEmbedUrl NVARCHAR(MAX) NOT NULL,
                SlideIndex INT NOT NULL,
                SlideText NVARCHAR(MAX) NOT NULL,
                LastScannedAt DATETIME NOT NULL CONSTRAINT DF_SlideIndexes_LastScannedAt DEFAULT (GETDATE())
            );
            CREATE UNIQUE INDEX UX_SlideIndexes_File_Slide ON dbo.SlideIndexes (FileId, SlideIndex);
        END
    `);
};

/** Lay toan bo text trong 1 slide/notes XML (<a:t> ke ca text trong bang/shape). */
const extractTextFromSlideXml = (xmlString) => {
    const xml = String(xmlString || '');
    if (!xml) return '';
    try {
        const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
        const nodes = doc.getElementsByTagName('a:t');
        const parts = [];
        for (let i = 0; i < nodes.length; i += 1) {
            const text = nodes[i] && nodes[i].textContent ? String(nodes[i].textContent).trim() : '';
            if (text) parts.push(text);
        }
        if (parts.length) return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch { /* fallback regex ben duoi */ }

    const matches = xml.match(/<a:t[^>]*>([^<]*)<\/a:t>/g) || [];
    return matches
        .map((m) => m.replace(/<[^>]+>/g, '').trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
};

/** Doc 1 entry XML nho trong yauzl thanh chuoi UTF-8. */
const readEntryAsText = (zipfile, entry) =>
    new Promise((resolve, reject) => {
        zipfile.openReadStream(entry, (err, readStream) => {
            if (err) return reject(err);
            const chunks = [];
            readStream.on('data', (chunk) => chunks.push(chunk));
            readStream.on('error', reject);
            readStream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        });
    });

/** Chuan hoa duong dan tuong doi trong PPTX ZIP (vd '../notesSlides/notesSlide1.xml' -> 'ppt/notesSlides/notesSlide1.xml'). */
const normalizePptPath = (target, baseDir = 'ppt') => {
    const clean = String(target || '').replace(/\\/g, '/').trim();
    if (!clean) return '';
    if (clean.startsWith('/')) return clean.slice(1);
    if (clean.startsWith('ppt/')) return clean;
    const parts = `${baseDir}/${clean}`.split('/');
    const stack = [];
    for (const p of parts) {
        if (!p || p === '.') continue;
        if (p === '..') stack.pop();
        else stack.push(p);
    }
    return stack.join('/');
};

/** Kiem tra entry co can doc XML hay khong (bo qua 100% ppt/media/*). */
const isRelevantXmlEntry = (name) => {
    if (!name || name.startsWith('ppt/media/')) return false;
    return (
        name === 'ppt/presentation.xml' ||
        name === 'ppt/_rels/presentation.xml.rels' ||
        /^ppt\/slides\/slide\d+\.xml$/i.test(name) ||
        /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/i.test(name) ||
        /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name)
    );
};

/**
 * Doc truc tiep file .pptx bang stream ZIP (yauzl) -> [{ slideIndex: 1, content: '...' }].
 * An toan voi file >= 2GB (chay voi luong RAM thap, khong giai nen ppt/media/).
 */
const extractSlidesFromPPTX = (filePath) =>
    new Promise((resolve, reject) => {
        yauzl.open(filePath, { lazyEntries: true, autoClose: true }, (openErr, zipfile) => {
            if (openErr) {
                const wrapped = new Error(`Khong mo duoc file .pptx (${openErr.code || 'ZIP_ERR'}): ${openErr.message}`);
                wrapped.code = openErr.code;
                return reject(wrapped);
            }

            let presXml = '';
            let presRelsXml = '';
            const slideXmlMap = new Map();       // 'ppt/slides/slide1.xml' -> text
            const slideToNoteRel = new Map();    // 'ppt/slides/slide1.xml' -> 'ppt/notesSlides/notesSlide1.xml'
            const notesXmlMap = new Map();       // 'ppt/notesSlides/notesSlide1.xml' -> text

            let settled = false;
            const fail = (err) => {
                if (settled) return;
                settled = true;
                try { zipfile.close(); } catch { /* bo qua */ }
                reject(err);
            };

            zipfile.on('error', fail);

            zipfile.on('entry', (entry) => {
                const name = entry.fileName;
                if (!isRelevantXmlEntry(name)) {
                    zipfile.readEntry();
                    return;
                }

                readEntryAsText(zipfile, entry)
                    .then((xml) => {
                        if (name === 'ppt/presentation.xml') {
                            presXml = xml;
                        } else if (name === 'ppt/_rels/presentation.xml.rels') {
                            presRelsXml = xml;
                        } else if (/^ppt\/slides\/slide\d+\.xml$/i.test(name)) {
                            const txt = extractTextFromSlideXml(xml);
                            slideXmlMap.set(name.toLowerCase(), { origPath: name, text: txt });
                        } else if (/^ppt\/slides\/_rels\/(slide\d+\.xml)\.rels$/i.test(name)) {
                            const m = /^ppt\/slides\/_rels\/(slide\d+\.xml)\.rels$/i.exec(name);
                            const slideKey = `ppt/slides/${m[1]}`.toLowerCase();
                            const relMatches = [...xml.matchAll(/<Relationship[^>]*>/g)];
                            for (const rm of relMatches) {
                                const tag = rm[0];
                                if (/notesSlide/i.test(tag)) {
                                    const target = (tag.match(/Target="([^"]+)"/) || [])[1];
                                    if (target) {
                                        slideToNoteRel.set(slideKey, normalizePptPath(target, 'ppt/slides').toLowerCase());
                                        break;
                                    }
                                }
                            }
                        } else if (/^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name)) {
                            const txt = extractTextFromSlideXml(xml);
                            if (txt) notesXmlMap.set(name.toLowerCase(), txt);
                        }
                        zipfile.readEntry();
                    })
                    .catch(fail);
            });

            zipfile.on('end', () => {
                if (settled) return;
                settled = true;

                // Xac dinh thu tu slide chuan tu presentation.xml + presentation.xml.rels
                let ordered = [];
                try {
                    if (presXml && presRelsXml) {
                        const idOrder = [...presXml.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
                        const relMap = {};
                        [...presRelsXml.matchAll(/<Relationship[^>]*>/g)].forEach((m) => {
                            const id = (m[0].match(/Id="([^"]+)"/) || [])[1];
                            const target = (m[0].match(/Target="([^"]+)"/) || [])[1];
                            if (id && target) relMap[id] = target;
                        });
                        for (const rId of idOrder) {
                            const target = relMap[rId];
                            if (target && /slides?\/slide\d+\.xml/i.test(target)) {
                                ordered.push(normalizePptPath(target, 'ppt').toLowerCase());
                            }
                        }
                    }
                } catch {
                    ordered = [];
                }

                if (ordered.length === 0) {
                    ordered = [...slideXmlMap.keys()].sort((a, b) => {
                        const na = parseInt((a.match(/slide(\d+)\.xml/i) || [])[1] || '0', 10);
                        const nb = parseInt((b.match(/slide(\d+)\.xml/i) || [])[1] || '0', 10);
                        return na - nb;
                    });
                }

                const slides = [];
                ordered.forEach((slideKey, pos) => {
                    const slideIndex = pos + 1;
                    const entryObj = slideXmlMap.get(slideKey);
                    const slideText = entryObj ? entryObj.text : '';
                    const noteKey = slideToNoteRel.get(slideKey);
                    const noteText = noteKey ? (notesXmlMap.get(noteKey) || '') : '';
                    const combined = [slideText, noteText].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
                    if (combined) {
                        slides.push({ slideIndex, content: combined });
                    }
                });

                resolve(slides);
            });

            zipfile.readEntry();
        });
    });

/** Doc 1 file .pptx bang stream va luu chi muc theo lo (batch insert 50 dong/query). */
const processAndIndexPPTX = async (filePath, fileMetadata = {}) => {
    const pool = await poolPromise;
    await ensureSlideIndexesTable(pool);

    const fileId = String(fileMetadata.fileId || filePath).slice(0, 255);
    const fileName = String(fileMetadata.fileName || String(filePath).split(/[\\/]/).pop() || 'unknown.pptx').slice(0, 255);
    const embedUrl = String(fileMetadata.sharePointEmbedUrl || '');

    const slides = await extractSlidesFromPPTX(filePath);

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
        await new sql.Request(tx)
            .input('fileId', sql.NVarChar(255), fileId)
            .query('DELETE FROM dbo.SlideIndexes WHERE FileId = @fileId');

        for (let offset = 0; offset < slides.length; offset += INSERT_BATCH_SIZE) {
            const batch = slides.slice(offset, offset + INSERT_BATCH_SIZE);
            const reqDb = new sql.Request(tx);
            reqDb.input('fileId', sql.NVarChar(255), fileId);
            reqDb.input('fileName', sql.NVarChar(255), fileName);
            reqDb.input('embedUrl', sql.NVarChar(sql.MAX), embedUrl);

            const valuesSql = batch.map((s, idx) => {
                reqDb.input(`si_${idx}`, sql.Int, s.slideIndex);
                reqDb.input(`st_${idx}`, sql.NVarChar(sql.MAX), String(s.content).slice(0, MAX_SLIDE_TEXT_LENGTH));
                return `(@fileId, @fileName, @embedUrl, @si_${idx}, @st_${idx}, GETDATE())`;
            });

            await reqDb.query(`
                INSERT INTO dbo.SlideIndexes
                    (FileId, FileName, SharePointEmbedUrl, SlideIndex, SlideText, LastScannedAt)
                VALUES ${valuesSql.join(', ')};
            `);
        }

        await tx.commit();
    } catch (error) {
        try { await tx.rollback(); } catch { /* bo qua */ }
        throw error;
    }

    return { slideCount: slides.length, fileId };
};

module.exports = {
    extractSlidesFromPPTX,
    processAndIndexPPTX,
    ensureSlideIndexesTable,
    MAX_SLIDE_TEXT_LENGTH,
};
