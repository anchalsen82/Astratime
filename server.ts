import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

const VALID_EVENT_TYPES = new Set(['holiday', 'exam', 'event', 'other']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface RawParsedEvent {
  date?: unknown;
  endDate?: unknown;
  name?: unknown;
  emoji?: unknown;
  type?: unknown;
  replacesClasses?: unknown;
  disableNotifications?: unknown;
  notes?: unknown;
}

interface CleanCalendarEvent {
  date: string;
  endDate?: string;
  name: string;
  emoji: string;
  type: 'holiday' | 'exam' | 'event' | 'other';
  replacesClasses: boolean;
  disableNotifications: boolean;
  notes?: string;
}

function getDefaultEmoji(type: string, name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('christmas')) return '🎄';
  if (lower.includes('pongal') || lower.includes('sankranti') || lower.includes('diwali') || lower.includes('holi') || lower.includes('eid')) return '🎉';
  if (lower.includes('republic') || lower.includes('independence') || lower.includes('gandhi')) return '🇮🇳';
  if (lower.includes('university day') || lower.includes('convocation') || lower.includes('graduation') || lower.includes('foundation')) return '🎓';
  if (type === 'exam' || lower.includes('exam') || lower.includes('test') || lower.includes('mid-sem') || lower.includes('end-sem') || lower.includes('quiz') || lower.includes('viva')) return '📝';
  if (type === 'holiday' || lower.includes('holiday') || lower.includes('vacation') || lower.includes('break')) return '🎉';
  if (type === 'event') return '🎓';
  return '📅';
}

function sanitizeText(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeEvents(rawEvents: unknown): CleanCalendarEvent[] {
  if (!Array.isArray(rawEvents)) return [];
  const seen = new Set<string>();
  const out: CleanCalendarEvent[] = [];

  for (const item of rawEvents as RawParsedEvent[]) {
    if (!item || typeof item !== 'object') continue;
    if (!isValidIsoDate(item.date)) continue;
    const name = sanitizeText(item.name, 80);
    if (!name) continue;

    const rawType = typeof item.type === 'string' ? item.type.toLowerCase() : 'other';
    const type = (VALID_EVENT_TYPES.has(rawType) ? rawType : 'other') as CleanCalendarEvent['type'];

    let endDate: string | undefined;
    if (isValidIsoDate(item.endDate) && item.endDate >= item.date) {
      endDate = item.endDate === item.date ? undefined : item.endDate;
    }

    const dedupeKey = `${item.date}|${endDate ?? ''}|${name.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const rawEmoji = sanitizeText(item.emoji, 8);
    const emoji = rawEmoji || getDefaultEmoji(type, name);
    const replacesClasses =
      typeof item.replacesClasses === 'boolean'
        ? item.replacesClasses
        : type === 'holiday' || type === 'exam';
    const disableNotifications =
      typeof item.disableNotifications === 'boolean'
        ? item.disableNotifications
        : type === 'holiday' || type === 'exam';
    const notes = sanitizeText(item.notes, 200) || undefined;

    out.push({
      date: item.date,
      ...(endDate ? { endDate } : {}),
      name,
      emoji,
      type,
      replacesClasses,
      disableNotifications,
      ...(notes ? { notes } : {}),
    });
  }

  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return out;
}

const CALENDAR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    calendarTitle: {
      type: 'string',
      description: 'Title of the academic calendar, e.g. Even Semester 2025-26 Academic Calendar.',
    },
    academicYear: {
      type: 'string',
      description: 'Academic year or term range shown on the document, e.g. 2025-2026 or Jan–May 2027.',
    },
    events: {
      type: 'array',
      description: 'All extracted holidays, examinations, university events, and important academic activities.',
      items: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: 'Start date in strict YYYY-MM-DD format.',
          },
          endDate: {
            type: 'string',
            description: 'Optional inclusive end date in YYYY-MM-DD format for multi-day holidays, vacations, or exam periods.',
          },
          name: {
            type: 'string',
            description: 'Short, clean label suitable for an inline timetable badge (e.g. Christmas, Pongal Holiday, Republic Day, Mid-Sem Exam, End-Sem Exam, University Day).',
          },
          emoji: {
            type: 'string',
            description: 'Single fitting emoji (e.g. 🎄 for Christmas, 🎉 for Pongal/festivals, 🇮🇳 for Republic/Independence Day, 📝 for exams, 🎓 for University Day/academic ceremonies, 📅 for other milestones).',
          },
          type: {
            type: 'string',
            enum: ['holiday', 'exam', 'event', 'other'],
            description: 'Category of the academic calendar entry.',
          },
          replacesClasses: {
            type: 'boolean',
            description: 'True when the event replaces regular classes (holidays, vacations, declared off days, full-day exams, suspension of classes). False for regular working days with a side event or deadline.',
          },
          disableNotifications: {
            type: 'boolean',
            description: 'True when normal class reminder notifications should be paused on this date (typically true for holidays and full-day exams).',
          },
          notes: {
            type: 'string',
            description: 'Optional short extra detail from the calendar.',
          },
        },
        required: ['date', 'name', 'emoji', 'type', 'replacesClasses', 'disableNotifications'],
      },
    },
  },
  required: ['events'],
};

const SYSTEM_INSTRUCTION = [
  'You are an expert academic calendar extractor for college and university timetables.',
  'Read the entire uploaded academic calendar image or PDF carefully—including every month grid, color legend, footnote, table, and remarks column.',
  'Extract EVERY holiday, festival, festival break, semester break, national day, mid-semester/end-semester/internal/practical examination, university day, convocation, sports/cultural fest, vacation, non-working day, and important academic activity (such as registration, last instructional day, result day).',
  'Classify all holidays, festival breaks, semester breaks, vacations, declared off days, and non-working days with `type: "holiday"`.',
  'For multi-day consecutive holidays or exam periods, use `date` as the start date and `endDate` as the inclusive end date in strict YYYY-MM-DD format. If a month spans across a year boundary (e.g. Dec 2026 to Jan 2027), assign the correct year to each date.',
  'Keep each `name` concise (2 to 4 words max) so it fits neatly as an inline badge inside a timetable card (e.g. "Christmas", "Pongal Holiday", "Republic Day", "Mid-Sem Exam", "End-Sem Exam", "University Day").',
  'Assign a fitting single emoji: 🎄 for Christmas, 🎉 for Pongal/festivals/holidays, 🇮🇳 for Indian national holidays (Republic Day, Independence Day, Gandhi Jayanti), 📝 for exams/tests/viva, 🎓 for University Day/graduation/academic ceremonies, 📅 for other milestones.',
  'Set `replacesClasses: true` and `disableNotifications: true` for holidays, vacations, declared non-working days, and full-day exams; set `replacesClasses: false` and `disableNotifications: false` for milestones that happen alongside regular classes.',
  'Do not invent dates or events that are not present in the uploaded document.',
].join(' ');

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  mimeType: string,
  base64Data: string,
  fileName: string
) {
  const inputBlock =
    mimeType === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: 'application/pdf',
          data: base64Data,
        }
      : {
          type: 'image' as const,
          mime_type: mimeType,
          data: base64Data,
        };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          inputBlock,
          {
            type: 'text',
            text: `Extract all holidays, examinations, university events, and important academic activities from this academic calendar document (${fileName || 'academic-calendar'}). Return strict JSON matching the schema.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: CALENDAR_RESPONSE_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /429|500|502|503|504|temporar|overloaded|rate/i.test(msg);
      if (!isTransient || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|\b403\b/i.test(raw)) {
    return {
      status: 403,
      message: 'Unable to authenticate with the calendar recognition service. Please verify the API key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|\b429\b/i.test(raw)) {
    return {
      status: 429,
      message: 'Calendar recognition quota reached. Please wait a moment and try again.',
    };
  }
  if (/NOT_FOUND|\b404\b/i.test(raw)) {
    return {
      status: 404,
      message: 'The configured recognition model was not found. Please try again later.',
    };
  }
  return {
    status: 500,
    message: raw || 'Failed to analyze the academic calendar. Please try a clearer image or PDF.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '18mb' }));

  const setVersionNoStoreHeaders = (res: express.Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  };

  const readVersionMetaFallback = (): { versionName: string; versionCode: number } => {
    const candidates = Array.from(
      new Set([
        path.resolve(__dirname, 'version.meta.json'),
        path.resolve(process.cwd(), 'version.meta.json'),
      ])
    );
    for (const file of candidates) {
      try {
        if (fs.existsSync(file)) {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
            major?: number;
            minor?: number;
            patch?: number;
            versionCode?: number;
          };
          if (
            typeof parsed.major === 'number' &&
            typeof parsed.minor === 'number' &&
            typeof parsed.patch === 'number'
          ) {
            return {
              versionName: `${Math.trunc(parsed.major)}.${Math.trunc(parsed.minor)}.${Math.trunc(parsed.patch)}`,
              versionCode:
                typeof parsed.versionCode === 'number' && parsed.versionCode >= 1
                  ? Math.trunc(parsed.versionCode)
                  : 1,
            };
          }
        }
      } catch {
        // try next
      }
    }
    return { versionName: '1.0.0', versionCode: 1 };
  };

  const resolveProductionVersionManifest = (): {
    buildId: string;
    versionName: string;
    versionCode: number;
    builtAt: string;
  } | null => {
    const fallbackMeta = readVersionMetaFallback();
    const candidateDirs = Array.from(
      new Set([path.resolve(__dirname, 'dist'), path.resolve(process.cwd(), 'dist')])
    );

    for (const dir of candidateDirs) {
      const versionPath = path.join(dir, 'version.json');
      try {
        if (fs.existsSync(versionPath)) {
          const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf-8')) as {
            buildId?: string;
            versionName?: string;
            versionCode?: number;
            builtAt?: string;
          };
          if (parsed && typeof parsed.buildId === 'string' && parsed.buildId.trim()) {
            return {
              buildId: parsed.buildId.trim(),
              versionName:
                typeof parsed.versionName === 'string' && parsed.versionName.trim()
                  ? parsed.versionName.trim()
                  : fallbackMeta.versionName,
              versionCode:
                typeof parsed.versionCode === 'number' && parsed.versionCode >= 1
                  ? Math.trunc(parsed.versionCode)
                  : fallbackMeta.versionCode,
              builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : '',
            };
          }
        }
      } catch {
        // try next candidate
      }

      // Fallback: derive a deterministic buildId from the hashed entry JS bundle in index.html
      const indexPath = path.join(dir, 'index.html');
      try {
        if (fs.existsSync(indexPath)) {
          const html = fs.readFileSync(indexPath, 'utf-8');
          const match = html.match(/\/assets\/([a-zA-Z0-9._-]+\.js)/);
          if (match?.[1]) {
            const stat = fs.statSync(indexPath);
            return {
              buildId: `bundle-${match[1].replace(/\.js$/i, '')}`,
              versionName: fallbackMeta.versionName,
              versionCode: fallbackMeta.versionCode,
              builtAt: stat.mtime.toISOString(),
            };
          }
        }
      } catch {
        // try next candidate
      }
    }

    return null;
  };

  const handleVersionRequest = (_req: express.Request, res: express.Response) => {
    setVersionNoStoreHeaders(res);

    if (isProduction) {
      const manifest = resolveProductionVersionManifest();
      if (manifest) {
        res.json(manifest);
        return;
      }
      res.status(503).json({ error: 'Version manifest unavailable.' });
      return;
    }

    const devMeta = readVersionMetaFallback();
    res.json({
      buildId: 'dev',
      versionName: devMeta.versionName,
      versionCode: devMeta.versionCode,
      builtAt: '',
    });
  };

  // Live uncached backend version endpoints (always excluded from Service Worker cache)
  app.get('/api/version', handleVersionRequest);
  if (isProduction) {
    app.get('/version.json', handleVersionRequest);
  }

  app.post('/api/calendar/parse', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Please check the Settings > Secrets panel.',
        });
        return;
      }

      const { mimeType, base64Data, fileName } = (req.body ?? {}) as {
        mimeType?: unknown;
        base64Data?: unknown;
        fileName?: unknown;
      };

      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported file format. Upload a PNG, JPEG, WebP image, or PDF academic calendar.',
        });
        return;
      }

      if (typeof base64Data !== 'string' || base64Data.length < 32) {
        res.status(400).json({
          error: 'The uploaded file appears empty. Please select a valid calendar image or PDF.',
        });
        return;
      }

      const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 12 * 1024 * 1024) {
        res.status(413).json({
          error: 'File is too large. Please upload a calendar file under 12 MB.',
        });
        return;
      }

      const safeFileName = sanitizeText(fileName, 120) || 'academic-calendar';
      const interaction = await callGeminiWithRetry(ai, mimeType, cleanBase64, safeFileName);
      const outputText = interaction.output_text?.trim();
      if (!outputText) {
        res.status(502).json({
          error: 'No calendar data was returned. Try uploading a sharper image or readable PDF.',
        });
        return;
      }

      const jsonText = outputText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: { calendarTitle?: unknown; academicYear?: unknown; events?: unknown };
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        res.status(502).json({
          error: 'Could not read structured dates from the uploaded calendar. Please try a clearer image or PDF.',
        });
        return;
      }

      const events = normalizeEvents(parsed.events);
      res.json({
        calendarTitle: sanitizeText(parsed.calendarTitle, 100) || safeFileName.replace(/\.[^.]+$/, ''),
        academicYear: sanitizeText(parsed.academicYear, 40),
        events,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const hmrEnabled = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const hmrConfig = hmrEnabled ? { server: httpServer } : false;
    const wsConfig = hmrEnabled ? { server: httpServer } : false;
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: hmrConfig, ws: wsConfig },
      appType: 'spa',
    });

    if (!hmrEnabled) {
      app.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/@vite/client')) {
          next();
          return;
        }
        const origEnd = res.end.bind(res);
        res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown) => {
          if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
            const text = chunk.toString();
            const patched = text
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled */'
              )
              .replace(
                'else throw new SendBeforeConnectError("send was called before connect");',
                'else return;'
              )
              .replace(
                'else throw new SendBeforeConnectError("invoke was called before connect");',
                'else return;'
              );
            res.setHeader('Content-Length', Buffer.byteLength(patched));
            return origEnd(
              patched,
              typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf-8',
              typeof cb === 'function' ? (cb as () => void) : undefined
            );
          }
          return origEnd(
            chunk as undefined,
            encoding as BufferEncoding,
            cb as (() => void) | undefined
          );
        }) as typeof res.end;
        next();
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const setNoStoreHeaders = (res: express.Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };

    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'version.json' ||
            base === 'firebase-config.json' ||
            base === 'sw.js' ||
            base === 'manifest.webmanifest' ||
            /^workbox-.*\.js$/.test(base)
          ) {
            setNoStoreHeaders(res);
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        setNoStoreHeaders(res);
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KLU Time server listening on http://localhost:${PORT}`);
  });
}

void startServer();
