import { parseFilter, filterCameras, toGeoJson, toCsv, type RegistryCamera } from './server/registry/query';
import { createRegistryMirror, startRegistrySync, type RegistryMirror } from './server/registry/postgis';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { google } from 'googleapis';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createConnectorHub } from './server/connectors/hub';
import { createMockConnectors } from './server/connectors/mock';
import { createPlateEnricher } from './server/connectors/enrich';
import { registerConnectorRoutes } from './server/connectors/routes';
import { createFirebaseDirectory } from './server/admin/firebaseDirectory';
import { registerAdminRoutes } from './server/admin/routes';
import { createMemoryBus } from './server/bus/memoryBus';
import { createKafkaBus } from './server/bus/kafkaBus';
import { createRedisBus } from './server/bus/redisBus';
import type { EventBus } from './server/bus/types';
import { createVmsConnectorTypes } from './server/connectors/vms/index';
import { createRegistrySync } from './server/connectors/vms/registrySync';
import { createVmsService, createFileCursorStore } from './server/connectors/vms/service';
import { createEventPipeline } from './server/events/pipeline';
import { createWebhookService, type WebhookService } from './server/connectors/webhook/service';
import { registerWebhookAdminRoutes, registerWebhookIngest } from './server/connectors/webhook/routes';
import { registerVmsRoutes } from './server/connectors/vms/routes';
import { createFederationService, type FederationService } from './server/federation/service';
import { registerReportRoutes } from './server/reports/routes';
import { registerTrailRoutes } from './server/trail/routes';
import { createWallService } from './server/wall/service';
import { createClipRequestStore, registerClipRoutes, registerClipUpload, type ClipRoutesContext } from './server/gateway/clips';
import { registerWallRoutes } from './server/wall/routes';
import { registerSnippetRoutes } from './server/snippets/routes';
import { createFileSnippetStore, createPostgresSnippetStore, type SnippetStore } from './server/snippets/store';
import { createRedisUsageStore, type UsageStore } from './server/federation/usageStore';
import { registerFederationAdminRoutes, registerFederationClientRoutes } from './server/federation/routes';
import { recordingEnv } from './server/recording/env';
import { createRecordingStore } from './server/recording/store';
import { createS3Client } from './server/recording/s3';
import { createS3ColdTier } from './server/recording/coldTier';
import { createHoldStore, createPolicyStore, runRetention } from './server/recording/retention';
import { createDiskWatch, readDisk, signingKeyFromEnv } from './server/recording/evidence';
import { masterKeyFromEnv } from './server/recording/exportCrypto';
import { mediaServerOrigins, registerCspReport, securityMiddleware } from './server/security/headers';
import { registerOps } from './server/security/ops';
import { createPathAccess, createStreamTokens, registerMediaAuth } from './server/media/streamAuth';
import { mediaPathId } from './src/lib/gridCamId';
import { auditCsv, buildAuditExport } from './server/security/auditExport';
import { registerRecordingRoutes } from './server/recording/routes';
import { createAuthz, createBatchedLog, createRingLog, type AccessLogEntry } from './server/authz/authz';
import { decide, eventScope, type Principal } from './server/authz/policy';
import { getFirestore, FieldValue, Firestore } from 'firebase-admin/firestore';
import { checkFfmpeg, extractFrameWithFfmpeg, extractFrameDetailed, grabFrame, gridCameraId, isSafeCameraUrl } from './server/frameSource';
import { createGridGuard, createRedisGridStore, GridRefusedError, PauseError } from './server/gridGuard';
import { createAnalysisWorker, AnalysisWorker, WorkerCamera } from './server/analysisWorker';
import { createAnprClient, AnprClient } from './server/anprClient';
import { mergePlates } from './server/plateMerge';
import { assessFrame, boxFractions, readabilityOf, type DiagnosedPlate } from './server/plateReadability';
import { createMotionGate } from './server/frameGate';
import { createLocalBackend, JobBackend } from './server/jobBackend';
import { createBullBackend } from './server/bullBackend';
import { createFirestoreEventStore, createPostgresEventStore, createTeeEventStore, EventStore, FirestoreLogMode, PostgresEventStore } from './server/eventStore';
import { createFirestoreLeases } from './server/leaseStore';
import { trimLiveManifest } from './server/hlsManifest';
import { createProfileStore, RECIPES, type ProfileStore } from './server/cameraProfile';
import { createSelfHealer, healConfigFromEnv, healModeFromEnv, type SelfHealer } from './server/selfHeal';
import { createMediaLogParser } from './server/mediaEvents';
import { tailFile, type LogTail } from './server/logTail';
import { createReprobeScheduler, reprobeConfigFromEnv, reprobeEnabledFromEnv, type ReprobeScheduler } from './server/reprobeScheduler';
import { fetchActivePaths, runningTranscodes } from './server/mediaWatch';
import { registerTrackingRoutes } from './server/trackingRoutes';
import { readFile } from 'node:fs/promises';
import type { HealView, RecipeCode } from './src/lib/cameraProfileView';
import { applyToMedia, importSaved, listViews, saveReport, summarize } from './server/profileService';
import { createProbeJob } from './server/probeJob';
import { probeCamera, type ProbeTarget } from './server/cameraProbeRun';
import { createDefaultAdapters } from './server/adapters';
import { EVENT_TOPIC } from './server/bus/topics';
import { createAnomalyDetector } from './server/analytics/anomaly';
import { createInferenceClient, createRemoteDetectorAnalyzer } from './server/analytics/remoteInference';
import { createDefaultPipeline } from './server/analytics';
import { CHAT_MODELS, VISION_MODELS, generateContentWithFallback } from './server/gemini';
import { aiConfigured, aiKeyVar } from './server/llm';
import { loadUserContext } from './server/userContext';
import { secretBoxFromEnv } from './server/sources/secretBox';
import { SOURCES_SITE, createPostgresSourceStore, type SourceStore } from './server/sources/store';
import { createOnboarding } from './server/sources/onboard';
import { createFirestoreRegistryWriter } from './server/sources/firestoreRegistry';
import { registerSourceRoutes } from './server/sources/routes';
import { sourcesMediaPlan } from './server/sources/media';
import { applySourcesMedia } from './server/sources/apply';
import { openSourceAddress } from './server/sources/address';
import { createAlertEngine } from './server/events/alertEngine';
import { makeEvent, type PlatformEvent } from './server/events/schema';
import { createFirestoreGatewayDocs, createGatewayCentral, type GatewayCentral } from './server/gateway/central';
import { captureRawBody, registerGatewayRoutes } from './server/gateway/routes';
import type { AssignedCamera } from './server/gateway/protocol';
import { createChannelRegistry, createEmailChannel, createLogChannel, createRecordingHoldChannel, createSmsChannel, createSmtpSender, createWebhookChannel } from './server/events/channels';
import { announceIncidents } from './server/incidents/notify';
import { registerEventRoutes } from './server/events/routes';
import { createCorrelator } from './server/incidents/correlator';
import { registerIncidentRoutes } from './server/incidents/routes';
import { createMemoryIncidentStore, createPostgresIncidentStore, type IncidentStore } from './server/incidents/store';
import { createMemoryAlertStore, createPostgresAlertStore, type AlertStore } from './server/events/store';
import { registerAdapterRoutes } from './server/adapterRoutes';
import { pathBuildOptionsFromEnv } from './server/mediaPlan';
import { credentialResolver } from './server/siteSecrets';
import { profileFiles } from './server/profileFiles';
import { randomUUID } from 'crypto';

// Dedicated plate detector + OCR service (anpr-service/). Optional: when
// unset, plates are read by Gemini as before.
const anprClient: AnprClient | null = process.env.ANPR_SERVICE_URL
  ? createAnprClient({
      url: process.env.ANPR_SERVICE_URL,
      apiKey: process.env.ANPR_API_KEY,
      timeoutMs: Number(process.env.ANPR_TIMEOUT_MS) || 8_000,
      minConfidence: process.env.ANPR_MIN_CONFIDENCE ? Number(process.env.ANPR_MIN_CONFIDENCE) : 0.6,
    })
  : null;

// A distinctive custom UA on every upstream request to this camera grid
// (fronted by Cloudflare) is a textbook bot-throttling trigger — real
// browsers requesting the same paths don't get the ~30s-per-6s-segment
// throughput this proxy was measured at, and a plain RTSP client bypassing
// Cloudflare's HTTP layer entirely loaded the same camera in ~5s. Blending
// in as an ordinary browser is worth trying before assuming the origin
// itself just can't serve fast enough.
const UPSTREAM_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// The grid answers "403 browser required" to a bare Chrome User-Agent. Verified by hand with curl: the same
// session cookie that was refused with only a User-Agent got the manifest once these headers were added.
const UPSTREAM_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent': UPSTREAM_USER_AGENT,
  'Accept': '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
  'sec-ch-ua': '"Chromium";v="128", "Not;A=Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
};

// The camera grid's email and password come from the caller (Settings → stream access, sent as
// X-Stream-Email / X-Stream-Password or query parameters) or from the server's STREAM_EMAIL /
// STREAM_PASSWORD. Nothing is built into the code.
function streamCredentials(req: express.Request): { email: string; password: string } {
  return {
    email: (req.header('X-Stream-Email') || (req.query.email as string | undefined) || process.env.STREAM_EMAIL || '').trim(),
    password: (req.header('X-Stream-Password') || (req.query.password as string | undefined) || process.env.STREAM_PASSWORD || '').trim(),
  };
}
const MISSING_CREDENTIALS_MESSAGE = 'Stream access email and password are not set. Enter them under Settings → stream access, or set STREAM_EMAIL and STREAM_PASSWORD on the server.';

const auth = new google.auth.GoogleAuth({
  credentials: process.env.GOOGLE_SHEETS_CREDENTIALS ? JSON.parse(process.env.GOOGLE_SHEETS_CREDENTIALS) : undefined,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

// Central Registry API-based onboarding (Sentinel Mesh Model 1 — mandatory
// foundation). Uses the Admin SDK so trusted external systems can onboard
// cameras server-to-server without a Firebase client session, bypassing the
// per-user Firestore rules by design. Disabled (returns 501) until a
// service account is configured.
let registryDb: Firestore | null = null;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const app = initializeApp({
      credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
    });
    registryDb = getFirestore(app);
    console.log('[REGISTRY API] Firebase Admin initialized — API-based onboarding is live.');
  } catch (err) {
    console.error('[REGISTRY API] Failed to initialize Firebase Admin:', err);
  }
}

function requireRegistryAuth(req: express.Request, res: express.Response): boolean {
  if (!registryDb) {
    res.status(501).json({ error: 'Registry API is not configured (missing FIREBASE_SERVICE_ACCOUNT).' });
    return false;
  }
  const expectedKey = process.env.REGISTRY_API_KEY;
  if (expectedKey && req.header('X-Registry-Api-Key') !== expectedKey) {
    res.status(401).json({ error: 'Missing or invalid X-Registry-Api-Key header.' });
    return false;
  }
  return true;
}

// Every upstream fetch to a camera CDN below routes through this instead of
// calling fetch() directly. Without a timeout, one dead/slow camera hangs
// its request indefinitely — and since browsers cap concurrent connections
// per origin at ~6, one stuck request occupies a slot that every other
// camera queued behind this proxy is waiting on, so the whole grid stalls
// behind a single bad camera. A short timeout plus a couple of retries
// turns that into "this one camera fails fast" instead.
// The grid enforces one session per IP and answered ~30 simultaneous requests too slowly to finish, so the
// HLS proxy lets only a few through at a time and queues the rest instead of timing them all out together.
const HLS_UPSTREAM_CONCURRENCY = Math.max(1, Number(process.env.HLS_UPSTREAM_CONCURRENCY) || 8);
// Newest segments served per playlist (6 s each, so 100 is about 10 minutes of video) and how long a
// rewritten playlist may be reused. The grid's playlists are recordings that end with ENDLIST, so a window
// must be long enough to be worth watching; the cache makes player retries and page reloads instant.
const HLS_LIVE_WINDOW_SEGMENTS = Math.max(3, Number(process.env.HLS_LIVE_WINDOW_SEGMENTS) || 100);
const HLS_MANIFEST_CACHE_MS = Math.max(1_000, Number(process.env.HLS_MANIFEST_CACHE_MS) || 120_000);
const HLS_LIVE_MANIFEST_CACHE_MS = Math.max(1_000, Number(process.env.HLS_LIVE_MANIFEST_CACHE_MS) || 4_000);
const manifestLogAt = new Map<string, number>();
// The grid caps each account's viewing time. Over the limit it answers "403 watch time limit reached ...
// wait for your cooldown" on HLS and "401 Unauthorized" on RTSP and WHEP, and every retry just adds load (and
// may extend the cooldown). So once any route sees that, all grid routes stop contacting the grid for that
// account for a while and answer 429 straight away. The grid does not say how long the cooldown lasts, so the
// first pause is a guess (HLS_COOLDOWN_MS, default 5 min) and it doubles on each repeat up to 30 min.
// Keyed by the credentials, so entering corrected ones is not held up by the old account's block, and a
// wrong password is never mistaken for someone else's limit.
const HLS_COOLDOWN_MS = Math.max(10_000, Number(process.env.HLS_COOLDOWN_MS) || 5 * 60_000);
const GRID_LIMIT_RE = /watch time limit|cooldown/i;
// Keeps the analysis within the account's viewing-time allowance and pauses it while the grid refuses the account (server/gridGuard.ts).
// GRID_GRABS_PER_MIN (default 10) limits how many grabs the analysis may start per minute.
const gridGuard = createGridGuard({ perMinute: Number(process.env.GRID_GRABS_PER_MIN) || 10, cooldownMs: HLS_COOLDOWN_MS });
const gridBlocks = new Map<string, { until: number; trips: number; message: string }>();
const gridKey = (email: string, password: string) => `${email}\u0000${password}`;
function gridBlockedFor(email: string, password: string): { retryAfterSec: number; message: string } | null {
  const b = gridBlocks.get(gridKey(email, password));
  if (!b || Date.now() >= b.until) return null;
  return { retryAfterSec: Math.ceil((b.until - Date.now()) / 1000), message: b.message };
}
function tripGridBlock(email: string, password: string, source: string, message: string): number {
  void gridGuard.trip(message, source); // also tell the analysis, which grabs from another process than the one serving this route
  const key = gridKey(email, password);
  const prev = gridBlocks.get(key);
  const trips = prev && Date.now() < prev.until + 60_000 ? prev.trips + 1 : 0;
  const ms = Math.min(HLS_COOLDOWN_MS * 2 ** Math.min(trips, 3), HLS_COOLDOWN_MS * 6);
  if (!prev || Date.now() >= prev.until) {
    console.warn(`[GRID] ${source}: the grid refused this account (${message}). Pausing every grid request for it for ${Math.round(ms / 1000)}s.`);
  }
  gridBlocks.set(key, { until: Date.now() + ms, trips, message });
  return Math.round(ms / 1000);
}
function clearGridBlock(email: string, password: string) {
  const b = gridBlocks.get(gridKey(email, password));
  if (b) gridBlocks.set(gridKey(email, password), { ...b, trips: 0 });
}
function sendGridBlocked(res: express.Response, blocked: { retryAfterSec: number; message: string }) {
  res.setHeader('Retry-After', String(blocked.retryAfterSec));
  res.status(429).send(`The camera grid is refusing this account (${blocked.message}). Not contacting it for another ${blocked.retryAfterSec}s.`);
}
// A manifest already being fetched: later requests for it wait for that result instead of queueing their own.
const pendingManifests = new Map<string, Promise<void>>();
// Each snapshot runs an ffmpeg process (tens of MB each); on a small instance several at once can exhaust
// memory, and the grid limits how much one account can pull at a time anyway.
// The grid's RTSP origin took 5-7 s to hand over a first frame in practice (it waits for a keyframe), so
// the old 7 s limit cut off most attempts.
const RTSP_SNAPSHOT_TIMEOUT_MS = Math.max(5_000, Number(process.env.RTSP_SNAPSHOT_TIMEOUT_MS) || 20_000);
const SNAPSHOT_CONCURRENCY = Math.max(1, Number(process.env.SNAPSHOT_CONCURRENCY) || 3);
function createLimiter(max: number) {
  let active = 0;
  const waiters: Array<() => void> = [];
  return async function <T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((resolve) => waiters.push(resolve));
    active++;
    try { return await task(); }
    finally { active--; waiters.shift()?.(); }
  };
}
const withSnapshotSlot = createLimiter(SNAPSHOT_CONCURRENCY);
// Some grid cameras send a keyframe only every 20-40 s, and an RTSP grab cannot produce a clean picture
// before one arrives. Cameras that have already timed out get their own lane, a longer timeout and a
// longer-lived cache, so they never hold up the cameras that answer in a few seconds.
// Floor of 90 s: a clean keyframe can take 30-40 s on a fast link (measured locally on cam07) and longer on a small
// instance; a 50 s limit still cut off cam07/cam25. The result is cached, so a client that gave up still benefits.
const RTSP_SLOW_TIMEOUT_MS = Math.max(90_000, Number(process.env.RTSP_SLOW_SNAPSHOT_TIMEOUT_MS) || 60_000);
const withSlowSnapshotSlot = createLimiter(Math.max(1, Number(process.env.SLOW_SNAPSHOT_CONCURRENCY) || 2));
const slowCams = new Set<string>();
const inflightSnapshots = new Map<string, Promise<Buffer | null>>();
let hlsUpstreamActive = 0;
const hlsUpstreamWaiters: Array<() => void> = [];
async function withHlsUpstreamSlot<T>(task: () => Promise<T>): Promise<T> {
  if (hlsUpstreamActive >= HLS_UPSTREAM_CONCURRENCY) await new Promise<void>((resolve) => hlsUpstreamWaiters.push(resolve));
  hlsUpstreamActive++;
  try { return await task(); }
  finally { hlsUpstreamActive--; hlsUpstreamWaiters.shift()?.(); }
}

async function fetchUpstream(url: string, options: RequestInit = {}, { timeoutMs = 20_000, retries = 1 }: { timeoutMs?: number; retries?: number } = {}): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function writeRegistryAudit(
  db: Firestore,
  entry: { cameraId: string; cameraName: string; action: 'create' | 'update' | 'delete'; source: 'api'; userId: string }
) {
  await db.collection('registryAudit').add({
    ...entry,
    performedBy: 'registry-api',
    timestamp: FieldValue.serverTimestamp(),
  });
}

interface FrameAnalysisInput {
  imageBase64: string;
  /** The same picture at a higher resolution for the plate reader (the scene description does not need it). */
  plateImageBase64?: string;
  knownFaces?: Array<{ name: string; imageData: string }>;
  watchlist?: string[];
  camera?: {
    id?: string;
    userId?: string;
    department?: string;
    name?: string;
    sensitivity?: number;
    peopleThreshold?: number;
    vehicleThreshold?: number;
    suspiciousRules?: string;
    aiAnalysis?: boolean;
    analyzers?: Record<string, unknown>;
  };
}

// Shared by the browser-driven /api/gemini/analyze-frame route and the
// server-side analysis worker, so both produce identical results.
// The analyzers a frame goes through (server/analytics): Gemini scene analysis, the plate reader when ANPR_SERVICE_URL is set, camera-tamper
// detection, and anything added to the list. ANALYZERS_OFF=camera-tamper,anpr-plates switches built-ins off.
const analyzerPipeline = createDefaultPipeline({
  generate: (params) => generateContentWithFallback(VISION_MODELS, params as never),
  anpr: anprClient,
  off: (process.env.ANALYZERS_OFF || '').split(',').map((x) => x.trim()).filter(Boolean),
  // INFERENCE_SERVICE_URL: a detector on a separate (GPU) service counts people and vehicles too (docs/inference-service.md).
  extra: process.env.INFERENCE_SERVICE_URL ? [createRemoteDetectorAnalyzer({ client: createInferenceClient({ url: process.env.INFERENCE_SERVICE_URL, apiKey: process.env.INFERENCE_API_KEY || undefined, timeoutMs: Number(process.env.INFERENCE_TIMEOUT_MS) || 5000 }) })] : [],
});

async function analyzeFrame({ imageBase64, plateImageBase64, knownFaces, watchlist, camera }: FrameAnalysisInput) {
  const { result, events, outcomes } = await analyzerPipeline.analyze({
    camera: { ...camera, id: camera?.id ?? 'unknown', name: camera?.name ?? 'Unknown' },
    frame: { jpeg: Buffer.from(imageBase64, 'base64'), base64: imageBase64, ...(plateImageBase64 ? { plateJpeg: Buffer.from(plateImageBase64, 'base64') } : {}) },
    user: { knownFaces: (knownFaces || []).slice(0, 6), watchlist: watchlist || [] },
    now: new Date(),
  });
  return { ...result, events, analyzers: outcomes };
}

async function startServer() {
  const app = express();
  // AI Studio's proxy expects 3000; hosts such as Render tell us which port to bind through PORT.
  const PORT = Number(process.env.PORT) || 3000;

  // Default 100kb limit is far too small: a captured frame plus up to 6
  // base64-encoded known-face reference images easily runs several MB.
  // The webhook receiver is public (a camera cannot sign in; a per-source token protects it), so it is mounted BEFORE the global JSON parser below,
  // which would read up to 25 MB of an unauthenticated body. It has its own 512 KB limit. The service behind it is created further down.
  // Security headers on every response, HTTPS enforcement when asked, and a place for CSP violation reports (server/security/headers.ts).
  app.disable('x-powered-by');
  // Set when start-up has finished (readiness) and cleared when shutdown begins.
  let serverReady = false;
  let analysisWorker: AnalysisWorker | null = null;
  const eventPipelineRef: { pipeline: { stats(): { delivered: number; failures: number; deadLettered: number } } | null } = { pipeline: null };
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', true);
  app.use(securityMiddleware({
    csp: (['report', 'enforce', 'off'].includes(process.env.SECURITY_CSP || '') ? process.env.SECURITY_CSP : 'report') as 'report' | 'enforce' | 'off',
    extraOrigins: [...(process.env.SECURITY_CSP_EXTRA || '').split(',').map((s) => s.trim()).filter(Boolean), ...mediaServerOrigins(process.env.MEDIA_SERVER_URL)], forceHttps: process.env.FORCE_HTTPS === 'true', trustProxy: process.env.TRUST_PROXY === 'true',
  }));
  // Health probes for an orchestrator (liveness, readiness) and, when METRICS_ENABLED=true, Prometheus metrics (server/security/ops.ts, deploy/k8s).
  registerOps(app, {
    ready: () => serverReady,
    metrics: { enabled: process.env.METRICS_ENABLED === 'true', token: process.env.METRICS_TOKEN || undefined },
    gauges: {
      omnisee_analysis_queued: { help: 'Analysis jobs waiting.', value: () => analysisWorker?.status().queue.queued ?? 0 },
      omnisee_analysis_active: { help: 'Analysis jobs running.', value: () => analysisWorker?.status().queue.active ?? 0 },
      omnisee_analysis_cameras: { help: 'Cameras this process analyses.', value: () => analysisWorker?.status().cameras.length ?? 0 },
      omnisee_events_delivered_total: { help: 'Events the alerting consumer handled since start.', value: () => eventPipelineRef.pipeline?.stats().delivered ?? 0 },
      omnisee_events_dead_lettered_total: { help: 'Events moved to the dead-letter topic since start.', value: () => eventPipelineRef.pipeline?.stats().deadLettered ?? 0 },
    },
  });
  app.post('/api/csp-report', express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: '16kb' }));
  registerCspReport(app);
  const webhookRef: { service: WebhookService | null } = { service: null };
  if (process.env.WEBHOOK_ENABLED !== 'false') registerWebhookIngest(app, () => webhookRef.service);
  // The federation client routes (API-key identities, event push, session leases) are public in the same way, with their own small limits.
  // Central clip fetch from regional gateways (server/gateway/clips.ts): the gateway uploads a clip here; it is filed as an evidence export.
  const clipCtxRef: { ctx: ClipRoutesContext | null } = { ctx: null };
  registerClipUpload(app, () => clipCtxRef.ctx);
  const federationRef: { service: FederationService | null } = { service: null };
  if (process.env.FEDERATION_ENABLED !== 'false') registerFederationClientRoutes(app, () => federationRef.service);
  app.use(express.json({ limit: '25mb', verify: captureRawBody }));

  // Test mode (TRACKING_FAKE_FRAMES_DIR, see scripts/fake-grid.mjs): there are no real cameras, so the routes that would talk to the grid
  // answer at once instead of sending anything to it, and the snapshot route serves the pretend pictures. Never set this in production.
  if (process.env.TRACKING_FAKE_FRAMES_DIR) {
    const fakeDir = process.env.TRACKING_FAKE_FRAMES_DIR;
    app.use(['/api/whep-proxy', '/api/proxy-hls'], (_req, res) => { res.status(503).send('Test mode: there are no real cameras behind this route.'); });
    app.get('/api/camera-snapshot', async (req, res) => {
      const id = String(req.query.camId || '').toLowerCase();
      if (!/^[a-z0-9_-]{1,64}$/.test(id)) { res.status(400).send('camId is required'); return; }
      try { res.setHeader('Content-Type', 'image/jpeg'); res.send(await readFile(path.join(fakeDir, `${id}.jpg`))); }
      catch { res.status(404).send('No such pretend camera.'); }
    });
  }

  // API routes
  app.post('/api/alerts', (req, res) => {
    const { alert, timestamp } = req.body;
    console.log(`[SECURITY INTEGRATION] Alert Received at ${timestamp}:`, alert);
    res.status(200).json({ status: 'received', integration: 'mock_security_v1' });
  });

  app.post('/api/proxy-webhook', async (req, res) => {
    const { url, payload } = req.body;
    if (!url) {
      return res.status(400).json({ error: "url is required" });
    }

    try {
      console.log(`[PROXY WEBHOOK] Relay payload to: ${url}`);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': UPSTREAM_USER_AGENT
        },
        body: JSON.stringify(payload)
      });

      const text = await response.text();
      res.status(200).json({
        success: response.ok,
        status: response.status,
        responseText: text
      });
    } catch (err: unknown) {
      console.error("[PROXY WEBHOOK] Dispatch failed:", err);
      res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to dispatch webhook'
      });
    }
  });

  app.get('/api/proxy-frame', async (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) {
      res.status(400).send("Parameter 'url' is required");
      return;
    }

    try {
      console.log(`[PROXY FRAME] Fetching from: ${targetUrl}`);
      const response = await fetchUpstream(targetUrl, {
        method: 'GET',
        headers: {
          'ngrok-skip-browser-warning': 'true',
          'User-Agent': UPSTREAM_USER_AGENT
        }
      });

      if (!response.ok) {
        let errMsg = `Failed to fetch remote frame. Status: ${response.status}`;
        try {
          const bodyText = await response.text();
          if (bodyText) {
            errMsg += ` - ${bodyText.slice(0, 150)}`;
          }
        } catch {
          // ignore
        }
        if (response.status === 500) {
          errMsg += " [Hint: go2rtc returned 500. Ensure the 'src' parameter in your URL is correct, your RTSP source is online, and there are no connection timeouts in go2rtc]";
        }
        throw new Error(errMsg);
      }

      const contentType = response.headers.get('content-type') || 'image/jpeg';
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.status(200).send(buffer);
    } catch (err: unknown) {
      console.warn("[PROXY FRAME] Error proxying frame:", err instanceof Error ? err.message : String(err));
      res.status(502).send(err instanceof Error ? err.message : 'Error retrieving remote frame');
    }
  });

  // Some camera CDNs (confirmed against the corp8.cloud grid) gate access
  // with a plain server-rendered login form (POST /auth/login, field name
  // "password") rather than a header/query-param scheme, setting a
  // long-lived session cookie on success.
  // CRITICAL: Upstream strictly enforces ONE SESSION PER IP.
  // Multiple concurrent logins or uncoordinated requests will invalidate the
  // active session and return "403: one session per IP".
  // We use a singleton promise mutex per host to serialize logins and share
  // the resulting valid session cookie across all camera feeds.
  const sessionCookieCache = new Map<string, string>();
  const activeLoginPromises = new Map<string, Promise<string | null>>();
  const manifestCache = new Map<string, { content: string; cachedAt: number; ttlMs: number }>();

  async function loginForSessionCookie(targetUrl: string, password: string, email?: string, forceFresh = false): Promise<string | null> {
    const host = new URL(targetUrl).host;
    const cacheKey = `${host}|${email || ''}|${password}`;
    
    if (!forceFresh && sessionCookieCache.has(cacheKey)) {
      return sessionCookieCache.get(cacheKey)!;
    }

    if (activeLoginPromises.has(cacheKey)) {
      return activeLoginPromises.get(cacheKey)!;
    }

    const promise = (async () => {
      try {
        const oldCookie = sessionCookieCache.get(cacheKey);
        sessionCookieCache.delete(cacheKey);

        // If replacing an existing session or force-fresh, notify upstream logout first
        // so it clears its single-session-per-IP lock before we establish a new one.
        if (oldCookie || forceFresh) {
          try {
            const logoutUrl = new URL('/auth/logout', targetUrl).toString();
            await fetchUpstream(logoutUrl, {
              method: 'GET',
              headers: {
                ...UPSTREAM_BROWSER_HEADERS,
                ...(oldCookie ? { 'Cookie': oldCookie } : {})
              },
              redirect: 'manual'
            }, { timeoutMs: 5_000, retries: 0 });
          } catch {}
          // Short backoff to allow upstream Redis/session store to settle
          await new Promise(resolve => setTimeout(resolve, 300));
        }

        const loginUrl = new URL('/auth/login', targetUrl).toString();
        const body = email
          ? `email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`
          : `password=${encodeURIComponent(password)}`;

        const res = await fetchUpstream(loginUrl, {
          method: 'POST',
          headers: {
            ...UPSTREAM_BROWSER_HEADERS,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Referer': new URL('/', targetUrl).toString()
          },
          body,
          redirect: 'manual',
        }, { timeoutMs: 12_000, retries: 0 });

        const setCookie = res.headers.get('set-cookie');
        const match = setCookie?.match(/([a-zA-Z0-9_]+=[^;]+)/);
        if (match) {
          sessionCookieCache.set(cacheKey, match[1]);
          console.log(`[PROXY HLS] Successfully authenticated new session on ${host}`);
          return match[1];
        } else {
          console.warn(`[PROXY HLS] Login responded with status ${res.status} but no set-cookie header was found`);
        }
      } catch (err) {
        console.warn('[PROXY HLS] Session login failed or timed out:', err instanceof Error ? err.message : String(err));
      } finally {
        activeLoginPromises.delete(cacheKey);
      }
      return null;
    })();

    activeLoginPromises.set(cacheKey, promise);
    return promise;
  }

  // HLS proxy — CORS is a browser-enforced policy, so a cross-origin camera
  // CDN that doesn't send Access-Control-Allow-Origin blocks hls.js (and
  // even a plain <video> load) outright, before any app code runs. Fetching
  // server-to-server sidesteps that entirely, and lets the access password
  // be forwarded without the browser ever seeing the upstream exchange.
  // Manifests are rewritten so every segment/key URI also routes back
  // through this proxy, carrying the same auth.
  app.get('/api/proxy-hls', async (req, res) => {
    const targetUrl = req.query.url as string;
    const { email, password } = streamCredentials(req);
    if (!targetUrl) {
      res.status(400).send("Parameter 'url' is required");
      return;
    }
    if (!password) {
      res.status(401).send(MISSING_CREDENTIALS_MESSAGE);
      return;
    }

    const isManifest = targetUrl.toLowerCase().includes('.m3u8');
    const isKeyFile = /\.key(\?|$)/i.test(targetUrl);
    const isTsSegment = /\.ts(\?|$)/i.test(targetUrl);

    const blockedNow = gridBlockedFor(email, password);
    if (blockedNow) { sendGridBlocked(res, blockedNow); return; }

    // The browser gives up on a slow request and retries; without this the server would keep working
    // on every abandoned one and the retries would queue up behind them.
    let clientGone = false;
    res.on('close', () => { if (!res.writableEnded) clientGone = true; });

    const manifestCacheKey = `${targetUrl}|${email || ''}|${password || ''}`;
    const sendCachedManifest = (): boolean => {
      const cached = isManifest ? manifestCache.get(manifestCacheKey) : undefined;
      if (!cached || Date.now() - cached.cachedAt >= cached.ttlMs) return false;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Cache', 'HIT');
      res.status(200).send(cached.content);
      return true;
    };
    if (sendCachedManifest()) return;

    if (isManifest) {
      const inflight = pendingManifests.get(manifestCacheKey);
      if (inflight) {
        await inflight;
        if (clientGone || sendCachedManifest()) return;
      }
    }
    let finishPending: (() => void) | undefined;
    if (isManifest) pendingManifests.set(manifestCacheKey, new Promise<void>((resolve) => { finishPending = resolve; }));

    const queuedAt = Date.now();
    try {
      await withHlsUpstreamSlot(async () => {
      if (clientGone) return;
      const slotAt = Date.now();
      const buildHeaders = (cookie?: string | null): Record<string, string> => {
        const headers: Record<string, string> = {
          ...UPSTREAM_BROWSER_HEADERS,
          'Referer': new URL('/', targetUrl).toString()
        };
        if (password) headers['Authorization'] = 'Basic ' + Buffer.from(`${email || ''}:${password}`).toString('base64');
        if (cookie) headers['Cookie'] = cookie;
        return headers;
      };

      const fetchOpts = { timeoutMs: 35_000, retries: 0 };
      const cacheKey = password ? `${new URL(targetUrl).host}|${email || ''}|${password}` : null;

      let upstream: Response;
      if (password && cacheKey) {
        let cachedCookie = await loginForSessionCookie(targetUrl, password, email);
        upstream = await fetchUpstream(targetUrl, { headers: buildHeaders(cachedCookie), redirect: 'manual' }, fetchOpts);

        const upstreamBodyPreview = (!upstream.ok) ? await upstream.clone().text().catch(() => '') : '';
        const isAuthOrSessionError = (upstream.status >= 300 && upstream.status < 400) ||
          upstream.status === 401 ||
          (upstream.status === 403 && /one session per IP|browser required/i.test(upstreamBodyPreview));

        if (isAuthOrSessionError) {
          console.warn(`[PROXY HLS] Upstream session invalid (${upstream.status}: ${upstreamBodyPreview.slice(0, 80)}). Re-authenticating...`);
          const freshCookie = await loginForSessionCookie(targetUrl, password, email, true);
          upstream = await fetchUpstream(targetUrl, { headers: buildHeaders(freshCookie), redirect: 'manual' }, fetchOpts);
        }
      } else {
        upstream = await fetchUpstream(targetUrl, { headers: buildHeaders(), redirect: 'manual' }, fetchOpts);
      }

      const headersAt = Date.now();
      if (!upstream.ok) {
        const bodyText = await upstream.text().catch(() => '');
        if (upstream.status === 403 && GRID_LIMIT_RE.test(bodyText)) {
          tripGridBlock(email, password, 'HLS', bodyText.slice(0, 120));
          sendGridBlocked(res, gridBlockedFor(email, password) ?? { retryAfterSec: Math.round(HLS_COOLDOWN_MS / 1000), message: bodyText.slice(0, 120) });
          return;
        }
        console.warn(`[PROXY HLS] Upstream rejected ${targetUrl} -> ${upstream.status} ${upstream.statusText}. Body: ${bodyText.slice(0, 200)}`);
        res.status(upstream.status >= 300 && upstream.status < 400 ? 401 : upstream.status).send(
          upstream.status >= 300 && upstream.status < 400
            ? 'Upstream redirected to a login page — the stream access password was rejected.'
            : `Upstream error ${upstream.status}${bodyText ? ': ' + bodyText.slice(0, 200) : ''}`
        );
        return;
      }

      if (isManifest) {
        const text = await upstream.text();
        const bodyAt = Date.now();
        if (!text.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U')) {
          if (cacheKey) sessionCookieCache.delete(cacheKey);
          console.warn(`[PROXY HLS] Upstream returned non-manifest for ${targetUrl}: ${text.slice(0, 200)}`);
          res.status(502).send('Upstream returned a 2xx status but the response was not a valid HLS manifest.');
          return;
        }
        // The grid's playlists keep growing but end with ENDLIST. Left in, a player treats the window as a finished recording and
        // stops when it reaches the end of it. For the grid the marker is dropped, so the player stays at the live edge and reloads.
        const gridLive = new URL(targetUrl).hostname.toLowerCase() === 'cctv.corp8.cloud';
        const trim = trimLiveManifest(text, HLS_LIVE_WINDOW_SEGMENTS, { live: gridLive });
        // Where the time goes: queued here, waiting for the grid to start answering, or downloading the body.
        const path = new URL(targetUrl).pathname;
        const timings = `queued ${((slotAt - queuedAt) / 1000).toFixed(1)}s, grid first byte ${((headersAt - slotAt) / 1000).toFixed(1)}s, body ${((bodyAt - headersAt) / 1000).toFixed(1)}s`;
        const slow = bodyAt - queuedAt > 10_000;
        const lastLogged = manifestLogAt.get(path) ?? 0;
        if (slow || Date.now() - lastLogged > 300_000) {
          manifestLogAt.set(path, Date.now());
          console.log(`[PROXY HLS] ${path}: ${trim.totalSegments} segments (${text.length} bytes)${trim.trimmed ? `, serving the newest ${trim.keptSegments}` : ''}${trim.hadEndList ? ' [ENDLIST]' : ''}${trim.hadPlaylistType ? ' [PLAYLIST-TYPE]' : ''}; ${timings}`);
        }
        const cleanText = trim.text.replace(/^\uFEFF/, '');
        const baseUrl = new URL(targetUrl);
        const passwordQuery = password ? `&password=${encodeURIComponent(password)}` : '';
        const emailQuery = email ? `&email=${encodeURIComponent(email)}` : '';
        const proxyLine = (uri: string) => `/api/proxy-hls?url=${encodeURIComponent(new URL(uri, baseUrl).toString())}${passwordQuery}${emailQuery}`;

        const rewritten = cleanText.split('\n').map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return trimmed.replace(/URI="([^"]+)"/, (_m, uri) => `URI="${proxyLine(uri)}"`);
          }
          return proxyLine(trimmed);
        }).join('\n');

        // A live playlist is reused only for about one segment, or the player would run out of new segments before it refreshes.
        manifestCache.set(manifestCacheKey, { content: rewritten, cachedAt: Date.now(), ttlMs: gridLive ? Math.min(HLS_MANIFEST_CACHE_MS, HLS_LIVE_MANIFEST_CACHE_MS) : HLS_MANIFEST_CACHE_MS });

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).send(rewritten);
      } else {
        const contentType = upstream.headers.get('content-type') || 'video/mp2t';
        if (!isKeyFile && /text\/html|text\/plain/i.test(contentType)) {
          if (cacheKey) sessionCookieCache.delete(cacheKey);
          const bodyText = await upstream.text().catch(() => '');
          console.warn(`[PROXY HLS] Segment returned text/html for ${targetUrl}: ${bodyText.slice(0, 200)}`);
          res.status(502).send('Upstream returned HTML/text instead of media segment.');
          return;
        }
        const arrayBuffer = await upstream.arrayBuffer();
        if (!isKeyFile && arrayBuffer.byteLength < 500) {
          if (cacheKey) sessionCookieCache.delete(cacheKey);
          res.status(502).send(`Segment body was only ${arrayBuffer.byteLength} bytes.`);
          return;
        }

        // Correct MIME types so browsers and hls.js never reject playback
        const finalContentType = isKeyFile
          ? 'application/octet-stream'
          : isTsSegment
            ? 'video/mp2t'
            : contentType;

        res.setHeader('Content-Type', finalContentType);
        res.setHeader('Cache-Control', isTsSegment || isKeyFile ? 'public, max-age=300' : 'no-store');
        res.status(200).send(Buffer.from(arrayBuffer));
      }
      });
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || /aborted due to timeout/i.test(err.message));
      console.warn(`[PROXY HLS] ${isTimeout ? 'Upstream request timed out' : 'Upstream proxy error'} for ${targetUrl}:`, err instanceof Error ? err.message : String(err));
      if (!res.headersSent) res.status(isTimeout ? 504 : 502).send(err instanceof Error ? err.message : 'Error proxying HLS resource');
    } finally {
      if (isManifest) {
        pendingManifests.delete(manifestCacheKey);
        finishPending?.();
      }
    }
  });

  // Fast server-side snapshot endpoint: extracts a single still JPEG frame
  // Uses direct RTSP over TCP (1-3s) for grid cameras, falling back to HLS with cache.
  const snapshotCache = new Map<string, { buffer: Buffer; timestamp: number }>();
  app.get('/api/camera-snapshot', async (req, res) => {
    const targetUrl = (req.query.url as string) || '';
    const camIdParam = (req.query.camId as string) || '';
    const extractedCamId = camIdParam || (targetUrl.match(/\/(cam\d+)/i)?.[1] ?? '');
    
    if (!targetUrl && !extractedCamId) {
      res.status(400).send("Parameter 'url' or 'camId' is required");
      return;
    }
    const { email, password } = streamCredentials(req);
    if (!password || !email) {
      res.status(401).send(MISSING_CREDENTIALS_MESSAGE);
      return;
    }

    const blockedSnap = gridBlockedFor(email, password);
    if (blockedSnap) { sendGridBlocked(res, blockedSnap); return; }

    const cacheKey = `${extractedCamId || targetUrl}|${email}|${password}`;
    const cached = snapshotCache.get(cacheKey);
    const now = Date.now();
    const cacheTtlMs = slowCams.has(extractedCamId.toLowerCase()) ? 300_000 : 60_000;
    if (cached && (now - cached.timestamp) < cacheTtlMs) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=10');
      res.status(200).send(cached.buffer);
      return;
    }

    // ffmpeg's error text can echo the input URL, which carries the grid credentials.
    const scrub = (text: string) => [email, encodeURIComponent(email), encodeURIComponent(email).replace(/@/g, '%40'), password, encodeURIComponent(password)]
      .filter(Boolean).reduce((t, secret) => t.split(secret).join('***'), text);
    const tag = extractedCamId || targetUrl;

    try {
      // Requests for a camera that is already being captured share that capture (a retrying tile would
      // otherwise queue a second one behind it), and the result is cached even if the first client left.
      let work = inflightSnapshots.get(cacheKey);
      if (!work) {
        const camKey = extractedCamId.toLowerCase();
        const slow = !!camKey && slowCams.has(camKey);
        const lane = slow ? withSlowSnapshotSlot : withSnapshotSlot;
        work = lane(async (): Promise<Buffer | null> => {
          let frame: Buffer | null = null;
          // Try ultra-fast direct RTSP first if we have a camId
          if (extractedCamId) {
            const encodedEmail = encodeURIComponent(email).replace(/@/g, '%40');
            const encodedPassword = encodeURIComponent(password);
            const rtspUrl = `rtsp://${encodedEmail}:${encodedPassword}@103.250.160.189:8554/stream/${camKey}`;
            const rtspTimeout = slow ? RTSP_SLOW_TIMEOUT_MS : RTSP_SNAPSHOT_TIMEOUT_MS;
            let rtsp = await extractFrameDetailed(rtspUrl, true, rtspTimeout);
            // The grid's RTSP port sometimes refuses a session outright ("Connection refused", or an immediate
            // EOF) within a few seconds, when several arrive together. That is transient, so retry after a short
            // pause rather than failing the tile for a full refresh cycle. Not for timeouts or 401s.
            for (let retry = 0; retry < 2 && !rtsp.buffer && rtsp.failure?.startsWith('exit') && rtsp.ms < 10_000
              && /Connection refused|Connection reset|after EOF|Server returned 5\d\d/i.test(rtsp.stderrTail)
              && !/401 Unauthorized|authorization failed/i.test(rtsp.stderrTail); retry++) {
              await new Promise((r) => setTimeout(r, 2_000 * (retry + 1) + Math.random() * 1_000));
              rtsp = await extractFrameDetailed(rtspUrl, true, rtspTimeout);
            }
            frame = rtsp.buffer;
            if (rtsp.buffer) clearGridBlock(email, password);
            else if (/401 Unauthorized|authorization failed/i.test(rtsp.stderrTail)) tripGridBlock(email, password, 'RTSP', 'RTSP 401 Unauthorized');
            // A camera that timed out, or needed over 12 s, is slow by nature: use the slow lane from now on.
            if (rtsp.failure === 'timeout' || (rtsp.buffer && rtsp.ms > 12_000)) slowCams.add(camKey);
            else if (rtsp.buffer) slowCams.delete(camKey);
            console.log(`[SNAPSHOT] ${tag} rtsp${slow ? ' (slow lane)' : ''} ${rtsp.buffer ? 'ok' : `FAILED (${rtsp.failure})`} in ${(rtsp.ms / 1000).toFixed(1)}s${rtsp.buffer ? '' : `: ${scrub(rtsp.stderrTail).slice(-300)}`}`);
          }

          // Grid cameras are RTSP-only here: the HLS route through ffmpeg is slow, burns the grid's per-account
          // limits and has failed every time ("not in allowed_segment_extensions"), so a failed RTSP grab just
          // fails and the tile retries later. Other camera URLs have no RTSP route and still use proxied HLS
          // (not while the grid's watch-time limit is active).
          if (!frame && targetUrl && !extractedCamId && !gridBlockedFor(email, password)) {
            const localProxyUrl = `http://localhost:${PORT}/api/proxy-hls?url=${encodeURIComponent(targetUrl)}&password=${encodeURIComponent(password)}&email=${encodeURIComponent(email)}`;
            const hlsFrame = await extractFrameDetailed(localProxyUrl, false, 15_000);
            frame = hlsFrame.buffer;
            console.log(`[SNAPSHOT] ${tag} hls fallback ${hlsFrame.buffer ? 'ok' : `FAILED (${hlsFrame.failure})`} in ${(hlsFrame.ms / 1000).toFixed(1)}s${hlsFrame.buffer ? '' : `: ${scrub(hlsFrame.stderrTail).slice(-300)}`}`);
          }
          if (frame && frame.length > 500) snapshotCache.set(cacheKey, { buffer: frame, timestamp: Date.now() });
          return frame;
        }).finally(() => { inflightSnapshots.delete(cacheKey); });
        inflightSnapshots.set(cacheKey, work);
      }
      const frameBuffer = await work;

      if (frameBuffer && frameBuffer.length > 500) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=10');
        res.status(200).send(frameBuffer);
      } else {
        const nowBlocked = gridBlockedFor(email, password);
        if (nowBlocked) sendGridBlocked(res, nowBlocked);
        else res.status(502).send('Failed to extract snapshot frame from camera stream');
      }
    } catch (err: unknown) {
      res.status(500).send(err instanceof Error ? err.message : 'Snapshot extraction failed');
    }
  });

  // WHEP (WebRTC) signaling proxy — the grid's raw origin (bypassing
  // Cloudflare/corp8.cloud entirely) runs MediaMTX and serves each camera at
  // http://103.250.160.189:8889/stream/<camId>/whep. Confirmed directly: an
  // RTSP client hitting 103.250.160.189:8554 loaded a camera in ~5s while
  // the same camera through the Cloudflare-fronted HLS path was taking
  // 20-45s even for a 16-byte key file — a fixed per-request penalty
  // Cloudflare applies regardless of resource size, which no User-Agent
  // change can fix since its bot scoring weighs TLS fingerprint/IP
  // reputation far more than headers. WHEP is the same bypass, but
  // browser-playable (native RTCPeerConnection, no ffmpeg needed).
  //
  // This proxy only relays the SDP signaling handshake, not media: the
  // actual audio/video flows directly between the browser and the origin
  // over WebRTC (ICE/DTLS/SRTP), which isn't subject to mixed-content
  // blocking. The signaling POST/DELETE themselves ARE plain http:// and
  // WOULD be blocked as mixed content if the browser called them directly
  // from our https:// page — hence proxying just that exchange server-side.
  const SENTINEL_GRID_HOST = '103.250.160.189';
  const WHEP_ORIGIN = `http://${SENTINEL_GRID_HOST}:8889`;
  // Was /^cam\d{1,3}$/ — too narrow once camera ids started coming from the
  // live catalogue (/api/sentinel-catalogue) instead of only the old
  // hardcoded "camNN" scheme; the catalogue's real id format isn't
  // something this code has been able to observe directly. Widened to
  // "alphanumeric plus dash/underscore, reasonable length" — permissive
  // enough for an id in any plausible scheme, still tight enough to block
  // path traversal or header/URL injection through this query param.
  const CAM_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

  app.post('/api/whep-proxy', express.text({ type: 'application/sdp', limit: '256kb' }), async (req, res) => {
    const camId = req.query.camId as string;
    if (!camId || !CAM_ID_RE.test(camId)) {
      res.status(400).send("Parameter 'camId' must look like camNN");
      return;
    }
    if (typeof req.body !== 'string' || !req.body.trim()) {
      res.status(400).send('Request body must be an SDP offer (Content-Type: application/sdp)');
      return;
    }
    // Per the grid's integrator guide: RTSP/WHEP on the raw origin now
    // authenticate every connection with the caller's *registered email*
    // and access password, embedded in the URL as
    // rtsp://email:password@host:port/... — i.e. HTTP Basic auth with the
    // email as username, not an empty one. An earlier fix here guessed
    // empty-username Basic auth (reusing the HLS path's password-only
    // scheme) since that was the only precedent available at the time —
    // confirmed wrong once the actual guide was obtained. Only attaches
    // auth when both are present: a partial credential (email with no
    // password, or vice versa) is guaranteed-wrong per the documented
    // format, so sending nothing is more honest than sending that.
    const { email, password } = streamCredentials(req);
    if (!email || !password) {
      res.status(401).send(MISSING_CREDENTIALS_MESSAGE);
      return;
    }
    const blockedWhep = gridBlockedFor(email, password);
    if (blockedWhep) { sendGridBlocked(res, blockedWhep); return; }
    const upstreamHeaders: Record<string, string> = { ...UPSTREAM_BROWSER_HEADERS, 'Content-Type': 'application/sdp' };
    if (email && password) upstreamHeaders['Authorization'] = 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64');

    try {
      const upstream = await fetchUpstream(`${WHEP_ORIGIN}/stream/${camId}/whep`, {
        method: 'POST',
        headers: upstreamHeaders,
        body: req.body,
      }, { timeoutMs: 15_000, retries: 0 });

      const answer = await upstream.text();
      if (!upstream.ok) {
        const isAuthError = upstream.status === 401 || upstream.status === 403;
        if (isAuthError) {
          console.info(`[WHEP PROXY] Upstream camera auth rejected for camId=${camId} -> ${upstream.status} (${email && password ? 'credentials sent' : 'no credentials sent'}). Body: ${answer.slice(0, 300)}`);
          const wwwAuth = upstream.headers.get('www-authenticate');
          if (wwwAuth) res.setHeader('WWW-Authenticate', wwwAuth);
          tripGridBlock(email, password, 'WHEP', `WHEP ${upstream.status} ${answer.slice(0, 80)}`);
        } else {
          console.warn(`[WHEP PROXY] Upstream rejected camId=${camId} -> ${upstream.status} (${email && password ? 'credentials sent' : 'no credentials sent'}). Body: ${answer.slice(0, 300)}`);
        }
        res.status(upstream.status).send(answer);
        return;
      }

      clearGridBlock(email, password);
      // MediaMTX answers with a Location header identifying this session's
      // resource (for later PATCH/DELETE) — usually a path relative to this
      // same origin. Resolve it to an absolute URL now so the client doesn't
      // need to know the upstream host, and hand it back as an opaque token
      // it can round-trip to the DELETE route below for cleanup.
      const location = upstream.headers.get('location');
      const resourceUrl = location ? new URL(location, WHEP_ORIGIN).toString() : null;
      if (resourceUrl) res.setHeader('X-Whep-Resource', encodeURIComponent(resourceUrl));
      res.setHeader('Content-Type', 'application/sdp');
      res.status(201).send(answer);
    } catch (err: unknown) {
      console.warn('[WHEP PROXY] Error negotiating session:', err instanceof Error ? err.message : String(err));
      res.status(502).send(err instanceof Error ? err.message : 'Error negotiating WHEP session');
    }
  });

  app.delete('/api/whep-proxy', async (req, res) => {
    const resourceParam = req.query.resource as string;
    if (!resourceParam) { res.status(204).end(); return; }
    try {
      const resourceUrl = new URL(decodeURIComponent(resourceParam));
      // Only ever forward this to the known camera grid origin — the token
      // round-trips through the client, so this guards against it being
      // tampered with into an SSRF vector against an arbitrary host.
      if (resourceUrl.origin !== WHEP_ORIGIN) {
        res.status(400).send('Invalid resource');
        return;
      }
      await fetchUpstream(resourceUrl.toString(), { method: 'DELETE' }, { timeoutMs: 8_000, retries: 0 });
    } catch (err) {
      // Best-effort cleanup — the origin will also time out an abandoned
      // session on its own once ICE disconnects, so a failure here isn't
      // fatal to anything.
      console.warn('[WHEP PROXY] Session cleanup failed (non-fatal):', err instanceof Error ? err.message : String(err));
    }
    res.status(204).end();
  });

  const FALLBACK_DEMO_CATALOGUE = [
    { id: 'cam01', name: '01 Chiman bhai Bridge', live: true },
    { id: 'cam02', name: '02 Janpath', live: true },
    { id: 'cam03', name: '03 O.N.G.C. Office', live: true },
    { id: 'cam04', name: '04 Paldi Circle', live: true },
    { id: 'cam05', name: '05 Visat teen Rasta', live: true },
    { id: 'cam06', name: '06 Timbavadi gate-Junagadh', live: true },
    { id: 'cam07', name: '07 hero-showroom-gir-somnath', live: true },
    { id: 'cam08', name: '08 majewadi-gate-junagadh', live: true },
    { id: 'cam09', name: '09 new-bypass-near-by-circle-junagadh-2', live: true },
    { id: 'cam10', name: '10 char-chowk-road-2-junagadh', live: true },
    { id: 'cam11', name: '11 dolatpara-junagadh', live: true },
    { id: 'cam12', name: '12 Tri Mandir Adalaj Tollnaka', live: true },
    { id: 'cam13', name: '13 CN Vidhyalaya', live: true },
    { id: 'cam14', name: '14 Delight RLVD', live: true },
    { id: 'cam15', name: '15 Suvidha park', live: true },
    { id: 'cam16', name: '16 Visat P2', live: true },
    { id: 'cam17', name: '17 Rajkot Bus Port CCTV', live: true },
    { id: 'cam18', name: '18 Rajkot CCTV', live: true },
    { id: 'cam19', name: '19 KHAPARIA GRAM PANCHAYAT , TALUKA GANDEVI, DISTRICT NAVSARI', live: true },
    { id: 'cam20', name: '20 Mohanpura', live: true },
    { id: 'cam21', name: '23 Patan Dethali Char Rasta', live: true },
    { id: 'cam22', name: '28 BK Mervada tran Rasta', live: true },
    { id: 'cam23', name: '30 kheram', live: true },
    { id: 'cam24', name: '33 dehgam', live: true },
    { id: 'cam25', name: '34 dhanori', live: true },
    { id: 'cam26', name: '35 TANKAL', live: true },
    { id: 'cam27', name: '36 bilimora', live: true },
    { id: 'cam28', name: '37 bilimora', live: true },
    { id: 'cam29', name: '38 bilimora', live: true },
    { id: 'cam30', name: 'Gandhidham Rambaugh p2', live: true },
  ];

  // The grid's own integrator guide: "Start from the catalogue rather than
  // hard-coding endpoints... camera ids and the set of available cameras
  // can change; the catalogue is the contract, the URL pattern is not."
  // It also carries each camera's own live status — reported failures for
  // a camera the origin itself already lists as down are expected, not a
  // proxy bug, and this is the only way to tell the difference.
  app.get('/api/camera-catalogue', async (req, res) => {
    const targetHost = req.query.host as string;
    const { email, password } = streamCredentials(req);
    if (!targetHost) {
      res.status(400).send("Parameter 'host' is required");
      return;
    }

    try {
      const base = `https://${targetHost}`;
      const buildHeaders = (cookie?: string | null): Record<string, string> => {
        const headers: Record<string, string> = { ...UPSTREAM_BROWSER_HEADERS };
        if (password) headers['Authorization'] = 'Basic ' + Buffer.from(`${email || ''}:${password}`).toString('base64');
        if (cookie) headers['Cookie'] = cookie;
        return headers;
      };

      const cacheKey = password ? `${targetHost}|${email || ''}|${password}` : null;
      const fetchCatalogue = async (path: string, forceFreshLogin = false) => {
        const cookie = password
          ? (forceFreshLogin ? null : sessionCookieCache.get(cacheKey!)) || (await loginForSessionCookie(`${base}${path}`, password, email))
          : null;
        return fetchUpstream(`${base}${path}`, { headers: buildHeaders(cookie), redirect: 'manual' }, { timeoutMs: 20_000, retries: 0 });
      };

      // /api/ingest is the catalogue the integrator guide names; /cameras.json is the older name, tried only on a 404.
      let upstream = await fetchCatalogue('/api/ingest');
      // A direct 401 (stale cached cookie, or loginForSessionCookie having
      // silently failed and left no cookie at all) or a 3xx redirect to a
      // login page both mean the session was invalid — retry once with a
      // guaranteed-fresh login before giving up. Same fix already applied
      // to /api/proxy-hls after a HAR showed exactly this failure mode
      // (401 on every request despite a correct password) — this route had
      // the identical gap, just never hit until the catalogue was actually
      // wired up to the right host.
      if (password && (upstream.status === 401 || (upstream.status >= 300 && upstream.status < 400))) {
        if (cacheKey) sessionCookieCache.delete(cacheKey);
        upstream = await fetchCatalogue('/api/ingest', true);
      }
      // Two documented names for the same idea across the two guide
      // revisions we were given: /api/ingest (current) and cameras.json
      // (older). The older one is tried only when the current one fails for a
      // reason other than auth (which the retry above already handles).
      if (!upstream.ok && upstream.status !== 401 && upstream.status !== 403) upstream = await fetchCatalogue('/cameras.json');

      if (!upstream.ok) {
        console.warn(`[CAMERA CATALOGUE] Upstream returned status ${upstream.status}, serving bundled fallback catalogue`);
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Catalogue-Source', 'bundled-fallback');
        res.status(200).json(FALLBACK_DEMO_CATALOGUE);
        return;
      }

      const data = await upstream.text();
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(data);
    } catch (err: unknown) {
      console.warn('[CAMERA CATALOGUE] Upstream fetch failed, serving bundled fallback catalogue:', err);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Catalogue-Source', 'bundled-fallback');
      res.status(200).json(FALLBACK_DEMO_CATALOGUE);
    }
  });

  app.post('/api/sheets/append', async (req, res) => {
    try {
      const { cameraName, summary, timestamp, counts } = req.body;
      const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;

      if (!spreadsheetId || !process.env.GOOGLE_SHEETS_CREDENTIALS) {
        return res.status(501).json({ error: 'Google Sheets not configured' });
      }

      const sheets = google.sheets({ version: 'v4', auth });
      
      // Ensure a sheet exists for this camera
      const sheetName = cameraName.replace(/[^a-zA-Z0-9]/g, '_');
      
      try {
        await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: `${sheetName}!A1`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[timestamp, summary, counts.people, counts.vehicles, counts.other]],
          },
        });
      } catch (appendError: unknown) {
        // If sheet doesn't exist, create it (this is a bit more complex, simplified for now)
        // Just append to Main if target sheet fails
        console.warn(`Fallback append for ${sheetName}:`, appendError);
        await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: 'A1',
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[timestamp, cameraName, summary, counts.people, counts.vehicles, counts.other]],
          },
        });
      }

      res.status(200).json({ status: 'ok' });
    } catch (error) {
      console.error('Sheets append error:', error);
      res.status(500).json({ error: 'Failed to append to sheet' });
    }
  });

  // ---- Registry spatial mirror (PostGIS) ----
  // Firestore stays the record. With REGISTRY_POSTGIS=true and DATABASE_URL a copy is kept in PostgreSQL + PostGIS for spatial queries; the registry
  // API reads it while it is healthy and falls back to Firestore on any problem. Off by default; a failure here never reaches the app (docs/registry-postgis.md).
  let registryMirror: RegistryMirror | null = null;
  if (process.env.REGISTRY_POSTGIS === 'true') {
    if (!process.env.DATABASE_URL || !registryDb) console.warn('[REGISTRY POSTGIS] REGISTRY_POSTGIS=true needs DATABASE_URL and FIREBASE_SERVICE_ACCOUNT; the mirror is off.');
    else {
      try {
        const { Pool } = await import('pg');
        const mirrorPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 8000, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
        mirrorPool.on('error', (e: Error) => console.warn('[REGISTRY POSTGIS] pool:', e.message));
        const m = createRegistryMirror(mirrorPool);
        // In the background: the server does not wait for the database to start serving.
        void m.init().then((okInit) => {
          if (!okInit) { console.warn('[REGISTRY POSTGIS] Could not prepare the table (is the PostGIS extension allowed?). The mirror is off; Firestore is used.'); return; }
          registryMirror = m;
          startRegistrySync(registryDb as never, m);
        });
      } catch (e) { console.warn('[REGISTRY POSTGIS] Could not start:', e instanceof Error ? e.message : e); }
    }
  }

  app.get('/api/registry/status', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    res.json({ postgis: registryMirror ? registryMirror.status() : { enabled: false, ready: false, mirrored: 0, lastSyncAt: null, errors: 0, lastError: process.env.REGISTRY_POSTGIS === 'true' ? 'starting or unavailable' : null } });
  });

  // Uncovered zones for one user's cameras, computed in the database (needs the mirror; 503 when it is not ready).
  app.get('/api/registry/gaps', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const userId = req.query.userId as string;
    if (!userId) return res.status(400).json({ error: "Query param 'userId' is required" });
    const radius = req.query.radius === undefined ? 300 : Number(req.query.radius);
    if (!Number.isFinite(radius) || radius < 20 || radius > 5000) return res.status(400).json({ error: "'radius' must be 20 to 5000 metres." });
    const department = typeof req.query.department === 'string' && req.query.department.trim() ? req.query.department.trim().slice(0, 200) : undefined;
    const g = registryMirror ? await registryMirror.gaps(userId, { radiusMeters: radius, department }) : null;
    if (!g) return res.status(503).json({ error: 'The spatial mirror is not available (REGISTRY_POSTGIS, DATABASE_URL, PostGIS). The Registry screen computes the same report in the browser.' });
    res.json(g);
  });

  // ---- Registry API (Model 1 — API-based camera onboarding) ----
  app.get('/api/registry/cameras', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const userId = req.query.userId as string;
    if (!userId) return res.status(400).json({ error: "Query param 'userId' is required" });
    try {
      // Optional search and filters (department, status, maintenance, type, text, bounding box, installed before) and output formats (json, geojson, csv).
      let filter;
      try { filter = parseFilter(req.query as Record<string, unknown>); } catch (e) { return res.status(400).json({ error: e instanceof Error ? e.message : 'Bad filter' }); }
      // From the PostGIS copy while it is healthy; otherwise (or on any error there) from Firestore, as before.
      let cameras: RegistryCamera[] | null = registryMirror ? await registryMirror.list(userId, filter) : null;
      if (!cameras) {
        const snapshot = await registryDb!.collection('cameras').where('userId', '==', userId).get();
        cameras = filterCameras(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as RegistryCamera[], filter);
      }
      const format = req.query.format === undefined ? 'json' : String(req.query.format);
      if (format === 'geojson') return res.status(200).type('application/geo+json').send(JSON.stringify(toGeoJson(cameras)));
      if (format === 'csv') return res.status(200).type('text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="cameras.csv"').send(toCsv(cameras));
      if (format !== 'json') return res.status(400).json({ error: "'format' must be json, geojson or csv." });
      res.status(200).json({ cameras, count: cameras.length });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list cameras' });
    }
  });

  app.post('/api/registry/cameras', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const { userId, name, ...fields } = req.body as { userId?: string; name?: string; [key: string]: unknown };
    if (!userId || !name) return res.status(400).json({ error: "'userId' and 'name' are required" });
    try {
      const docRef = await registryDb!.collection('cameras').add({
        userId, name, ...fields, onboardedVia: 'api',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await writeRegistryAudit(registryDb!, { cameraId: docRef.id, cameraName: name, action: 'create', source: 'api', userId });
      res.status(201).json({ id: docRef.id });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create camera' });
    }
  });

  app.patch('/api/registry/cameras/:id', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const { userId, ...updates } = req.body as { userId?: string; [key: string]: unknown };
    if (!userId) return res.status(400).json({ error: "'userId' is required" });
    try {
      const ref = registryDb!.collection('cameras').doc(req.params.id);
      const existing = await ref.get();
      if (!existing.exists || existing.data()?.userId !== userId) return res.status(404).json({ error: 'Camera not found for this userId' });
      await ref.update({ ...updates, updatedAt: FieldValue.serverTimestamp() });
      await writeRegistryAudit(registryDb!, { cameraId: ref.id, cameraName: (updates.name as string) || existing.data()?.name || ref.id, action: 'update', source: 'api', userId });
      res.status(200).json({ status: 'ok' });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update camera' });
    }
  });

  app.delete('/api/registry/cameras/:id', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const userId = req.query.userId as string;
    if (!userId) return res.status(400).json({ error: "Query param 'userId' is required" });
    try {
      const ref = registryDb!.collection('cameras').doc(req.params.id);
      const existing = await ref.get();
      if (!existing.exists || existing.data()?.userId !== userId) return res.status(404).json({ error: 'Camera not found for this userId' });
      await ref.delete();
      await writeRegistryAudit(registryDb!, { cameraId: ref.id, cameraName: existing.data()?.name || ref.id, action: 'delete', source: 'api', userId });
      res.status(200).json({ status: 'ok' });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete camera' });
    }
  });

  app.post('/api/gemini/analyze-frame', async (req, res) => {
    const { imageBase64, plateImageBase64, knownFaces, camera, watchlist } = req.body as Partial<FrameAnalysisInput>;

    if (!imageBase64) {
      res.status(400).json({ error: "Parameter 'imageBase64' is required" });
      return;
    }

    try {
      res.status(200).json(await analyzeFrame({ imageBase64, plateImageBase64, knownFaces, watchlist, camera }));
    } catch (err: unknown) {
      console.error('[GEMINI VISION ERROR]', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Frame analysis failed' });
    }
  });

  // Plates in one picture, for the boxes on the Feed tiles: the plate reader alone (no AI description). Nothing is stored.
  app.post('/api/anpr/read', async (req, res) => {
    const { imageBase64 } = req.body as { imageBase64?: string };
    if (!anprClient) { res.status(503).json({ error: 'No plate reader is configured: set ANPR_SERVICE_URL.' }); return; }
    if (!imageBase64) { res.status(400).json({ error: "Parameter 'imageBase64' is required" }); return; }
    try {
      const reads = await anprClient.detect(Buffer.from(imageBase64, 'base64'), { crops: true });
      res.status(200).json({ plate_reads: mergePlates([], { reads }).reads });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'The plate reader did not answer' });
    }
  });

  // Plate check: runs the plate reader on one picture and says whether plates can be read from this camera at all
  // (how many pixels each plate covers). The picture is whatever the caller sends, at its own resolution; nothing is stored.
  app.post('/api/anpr/diagnose', async (req, res) => {
    const { imageBase64 } = req.body as { imageBase64?: string };
    if (!anprClient) { res.status(503).json({ error: 'No plate reader is configured: set ANPR_SERVICE_URL to the ANPR service (docs/anpr-service.md).' }); return; }
    if (!imageBase64) { res.status(400).json({ error: "Parameter 'imageBase64' is required" }); return; }
    try {
      const seen = await anprClient.inspect(Buffer.from(imageBase64, 'base64'));
      const plates: DiagnosedPlate[] = seen.reads.map((r) => ({
        text: r.text, confidence: r.confidence, widthPx: r.widthPx ?? r.bbox[2] - r.bbox[0], heightPx: r.heightPx ?? r.bbox[3] - r.bbox[1],
        readability: readabilityOf(r.widthPx ?? r.bbox[2] - r.bbox[0]), box: boxFractions(r.bbox, seen.image.width, seen.image.height), ...(r.crop ? { crop: r.crop } : {}),
      }));
      res.status(200).json({ frame: seen.image, elapsedMs: seen.elapsedMs, device: seen.device ?? null, plates, verdict: assessFrame(seen.image, plates) });
    } catch (err: unknown) {
      console.error('[ANPR DIAGNOSE]', err);
      res.status(502).json({ error: `The plate reader did not answer: ${err instanceof Error ? err.message : 'unknown error'}` });
    }
  });

  app.post('/api/gemini/chat', async (req, res) => {
    const { prompt, history, cameraLogs, frames } = req.body;
    if (!prompt) {
      res.status(400).json({ error: "Parameter 'prompt' is required" });
      return;
    }

    try {
      interface CameraLog {
        cameraName?: string;
        summary?: string;
        timestamp?: string | number | Date;
        counts?: {
          people?: number;
          vehicles?: number;
          other?: number;
        };
      }

      interface ChatMessage {
        role?: string;
        text?: string;
      }

      interface ChatFrame {
        cameraName?: string;
        imageBase64?: string;
      }

      interface ContentPart {
        text?: string;
        inlineData?: { mimeType: string; data: string };
      }

      interface ContentItem {
        role: 'user' | 'model';
        parts: ContentPart[];
      }

      const framesList = (Array.isArray(frames) ? (frames as ChatFrame[]) : [])
        .filter((f): f is ChatFrame & { imageBase64: string } => !!f?.imageBase64)
        .slice(0, 4);

      console.log(`[GEMINI CHATBOT] Query: "${prompt}" (${framesList.length} live frame(s) attached)`);

      let contextLogsText = "No recent camera logs/summaries or observations available yet.";
      if (cameraLogs && Array.isArray(cameraLogs) && cameraLogs.length > 0) {
        contextLogsText = (cameraLogs as CameraLog[]).map((log) => {
          const timeStr = log.timestamp ? new Date(log.timestamp).toISOString() : 'Unknown';
          const cnts = log.counts ? `People: ${log.counts.people ?? 0}, Vehicles: ${log.counts.vehicles ?? 0}, Other: ${log.counts.other ?? 0}` : 'N/A';
          return `- [${timeStr}] Camera: "${log.cameraName ?? 'Unknown'}" | Analysis: ${log.summary ?? ''} | ${cnts}`;
        }).join("\n");
      }

      const systemInstruction = `You are OmniSee's AI-Vision Assistant Chatbot. Your role is to help users understand what their security cameras have detected.
You have access to the latest security surveillance summaries and detection logs below:

=== RECENT SURVEILLANCE LOGS ===
${contextLogsText}
================================
${framesList.length > 0 ? `
Live camera frame image(s) captured just now are attached to the user's latest message, one per camera, each preceded by a text label naming its camera. These are the actual current pixels of that camera's feed — use them directly to answer anything about what is literally visible right now (object counts, scenery, colors, text, anything not covered by the logs above), not just what the stored summaries happen to mention. The logs above only ever record people/vehicle/brand counts and security-relevant events, so a literal visual question (e.g. "how many trees are visible") will never be answered by them — look at the attached image instead.
` : ''}
Analyze this context to answer user queries:
- If asked about identified people, check the logs for their names (like "Jane", "John").
- If asked about vehicles, counting traffic, or specific times, analyze and calculate from public log timestamps.
- If they ask about anomalies, check logs that indicate unusual activity.
- If asked about literal visual content of a scene and a live frame is attached, describe/count directly from that image.
- If asked about something not present anywhere in the logs or attached frames, inform them kindly and offer general safety/operational tips.
- Maintain a helpful, vigilant, and highly knowledgeable security assistant persona. Be concise but descriptive.`;

      // Format history + prompt into contents
      const contentsList: ContentItem[] = [];
      if (history && Array.isArray(history)) {
        (history as ChatMessage[]).forEach((msg) => {
          contentsList.push({
            role: msg.role === 'user' ? 'user' : 'model',
            parts: [{ text: msg.text ?? '' }]
          });
        });
      }

      const userParts: ContentPart[] = [];
      for (const frame of framesList) {
        userParts.push({ text: `Camera: "${frame.cameraName ?? 'Unknown'}"` });
        userParts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: frame.imageBase64.includes(',') ? frame.imageBase64.split(',')[1] : frame.imageBase64,
          },
        });
      }
      userParts.push({ text: prompt });
      contentsList.push({ role: 'user', parts: userParts });

      // Vision-capable models only when frames are attached — the plain
      // chat models can't accept inlineData parts at all.
      const response = await generateContentWithFallback(framesList.length > 0 ? VISION_MODELS : CHAT_MODELS, {
        contents: contentsList,
        config: {
          systemInstruction,
          temperature: 0.7,
        }
      });

      const replyText = response.text || "I was unable to analyze your request. Please try again.";
      res.status(200).json({ text: replyText });
    } catch (err: unknown) {
      console.error("[GEMINI CHATBOT ERROR]", err);
      res.status(500).json({ error: err instanceof Error ? err.message : "Internal AI engine failure" });
    }
  });

  // ---- Events, alert rules and alerts (docs/analytics.md) ----
  // Every analyzer's findings become typed events; rules decide which become alerts and where they go (webhook, log).
  // ---- Who may do what (server/authz, docs/authz.md) ----
  // Roles come from Firebase custom claims (npm run set-role). Accounts without a claim fall back to the old self-set role on their
  // user document unless AUTHZ_LEGACY_ROLE=false. Refusals and sensitive uses are logged in memory and, with Firestore, in 'accessLog'.
  // The key that signs evidence manifests and audit exports (EVIDENCE_SIGNING_KEY) and the one that encrypts exports at rest (EVIDENCE_ENCRYPTION_KEY).
  // A key that is set but malformed is reported, and the feature stays off rather than silently running without it.
  const evidenceKey = (() => { try { return signingKeyFromEnv(process.env); } catch (e) { console.warn('[SECURITY]', e instanceof Error ? e.message : e); return null; } })();
  const evidenceSigningKey = () => evidenceKey;
  const evidenceMaster = (() => { try { return masterKeyFromEnv(process.env); } catch (e) { console.warn('[SECURITY]', e instanceof Error ? e.message : e); return null; } })();
  console.log(`[SECURITY] Evidence manifests and audit exports are ${evidenceKey ? `signed (key ${evidenceKey.keyId})` : 'not signed (EVIDENCE_SIGNING_KEY is not set)'}; exports are ${evidenceMaster ? 'encrypted at rest' : 'stored as plain files (EVIDENCE_ENCRYPTION_KEY is not set)'}.`);
  const accessRing = createRingLog(2000);
  const accessDurable = registryDb
    ? createBatchedLog(async (batch) => {
        const db = registryDb!, w = db.batch();
        for (const e of batch) w.set(db.collection('accessLog').doc(), { ...e, timestamp: FieldValue.serverTimestamp() });
        await w.commit();
      })
    : null;
  const authz = createAuthz({
    verify: async (idToken) => {
      const t = await getAuth().verifyIdToken(idToken, process.env.AUTHZ_CHECK_REVOKED === 'true');
      return { uid: t.uid, claims: t as unknown as Record<string, unknown> };
    },
    legacyProfile: process.env.AUTHZ_LEGACY_ROLE === 'false' || !registryDb ? undefined : async (uid) => (await registryDb!.collection('users').doc(uid).get()).data(),
    allowGuests: process.env.MEDIA_ALLOW_GUESTS === 'true',
    ready: () => !!registryDb,
    log: { record: (e: AccessLogEntry) => { accessRing.record(e); accessDurable?.record(e); } },
    warn: (m) => console.warn(m),
  });
  // ---- Users, departments and camera allotment (server/admin, docs/admin-users.md) ----
  // Administrators create username + password accounts, create departments and give cameras to them. Needs Firebase Admin.
  if (registryDb) {
    registerAdminRoutes(app, { directory: createFirebaseDirectory(getAuth(), registryDb), requireAdmin: async (req, res) => { const p = await authz.require(req, res, 'user.manage'); return p ? { uid: p.uid } : null; } });
  }
  // The access log as a sealed document for an auditor: hashed, and signed when EVIDENCE_SIGNING_KEY is set (server/security/auditExport.ts).
  app.get('/api/access-log/export', async (req, res) => {
    const p = await authz.require(req, res, 'audit.read');
    if (!p) return;
    try {
      const d = (v: unknown) => { const t = typeof v === 'string' ? new Date(v) : null; return t && !Number.isNaN(t.getTime()) ? t : undefined; };
      const filter = { from: d(req.query.from), to: d(req.query.to), uid: typeof req.query.uid === 'string' ? req.query.uid : undefined, allowed: req.query.allowed === 'false' ? false : req.query.allowed === 'true' ? true : undefined };
      let entries = accessRing.recent(2000);
      const caveats = [`Only the newest ${entries.length} entries kept in memory are included${registryDb ? ' plus the saved ones' : ''}.`];
      if (registryDb) {
        // The durable log has everything that was saved; read the period from it (newest first, at most 20,000).
        let q: FirebaseFirestore.Query = registryDb.collection('accessLog');
        if (filter.from) q = q.where('timestamp', '>=', filter.from);
        if (filter.to) q = q.where('timestamp', '<', filter.to);
        const snap = await q.orderBy('timestamp', 'desc').limit(20_000).get();
        entries = snap.docs.map((x) => { const { timestamp: _t, ...e } = x.data(); return e as unknown as AccessLogEntry; });
        caveats.length = 0;
        if (snap.size >= 20_000) caveats.push('The period has more than 20,000 entries: only the newest 20,000 are included.');
      }
      const out = buildAuditExport(entries, { filter, by: p.uid, signing: evidenceSigningKey(), caveats });
      res.setHeader('Cache-Control', 'no-store');
      if (req.query.format === 'csv') { res.type('text/csv; charset=utf-8').setHeader('Content-Disposition', 'attachment; filename="access-log.csv"'); res.send(auditCsv(out.entries)); return; }
      res.setHeader('Content-Disposition', 'attachment; filename="access-log.json"');
      res.json(out);
    } catch (e) { console.error('[AUDIT]', e instanceof Error ? e.message : e); res.status(500).json({ error: 'The export could not be made.' }); }
  });
  app.get('/api/access-log', async (req, res) => {
    if (!(await authz.require(req, res, 'audit.read'))) return;
    res.json({
      entries: accessRing.recent(Math.min(1000, Number(req.query.limit) || 200), { uid: typeof req.query.uid === 'string' ? req.query.uid : undefined, allowed: req.query.allowed === 'false' ? false : req.query.allowed === 'true' ? true : undefined }),
      droppedFromMemory: accessRing.dropped, droppedBeforeSaving: accessDurable?.dropped ?? 0, saved: !!accessDurable,
    });
  });

  // ---- Recording and playback (server/recording, docs/recording.md) ----
  // On when RECORDINGS_DIR is set and Firebase Admin is configured (camera ownership and departments are checked against the camera record).
  const recEnv = recordingEnv(process.env);
  // Late-bound: the recording block comes before the event bus exists, but the disk watch and the hold channel need both.
  const lateEmit: { fn: ((events: PlatformEvent[]) => Promise<unknown>) | null } = { fn: null };
  const clipGateways: { ready: boolean; central: GatewayCentral | null } = { ready: false, central: null };
  let recordingHolds: ReturnType<typeof createHoldStore> | null = null;
  if (recEnv && registryDb) {
    const db = registryDb;
    const recStore = createRecordingStore({
      hotDir: recEnv.dir, warmDir: recEnv.warmDir, nameTime: recEnv.nameTime,
      cold: recEnv.s3 ? createS3ColdTier(createS3Client(recEnv.s3)) : undefined, cacheDir: path.join(recEnv.dir, '.cold-cache'),
    });
    const recPolicies = createPolicyStore(recEnv.policyFile);
    const recHolds = createHoldStore(recEnv.holdsFile);
    recordingHolds = recHolds;
    // Clips cut at a regional gateway and sent here become evidence exports in the same folder; they need the gateway service, which is set up later.
    clipGateways.ready = true;
    const clipCtx: ClipRoutesContext = {
      store: createClipRequestStore({ file: path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'gateway-clips.json') }),
      exportsDir: recEnv.exportsDir, signing: evidenceKey, encryptionKey: evidenceMaster,
      access: async (req, res, permission, cameraId) => {
        const p = await authz.authenticate(req, res);
        if (!p) return null;
        let department: string | undefined, owner = true;
        if (cameraId) {
          const c = (await db.collection('cameras').doc(cameraId).get()).data();
          if (!c) { res.status(404).json({ error: 'No such camera.' }); return null; }
          owner = c.userId === p.uid;
          department = typeof c.departmentId === 'string' ? c.departmentId : typeof c.department === 'string' ? c.department : undefined;
        }
        if (!decide(p, permission, cameraId && !owner ? { department } : undefined).allowed) { res.status(403).json({ error: 'You cannot do that.' }); return null; }
        return { uid: p.uid };
      },
      gateways: {
        exists: async (id) => !!(await clipGateways.central?.list())?.some((g) => g.id === id),
        lookup: (id) => clipGateways.central?.lookup(id) ?? null,
        refresh: async () => { await clipGateways.central?.refresh(); },
      },
    };
    clipCtxRef.ctx = clipCtx;
    registerClipRoutes(app, clipCtx);
    console.log(`[RECORDING] Evidence manifests are ${evidenceKey ? `signed (key ${evidenceKey.keyId})` : 'not signed (EVIDENCE_SIGNING_KEY is not set)'}.`);
    registerRecordingRoutes(app, {
      store: recStore, policies: recPolicies, holds: recHolds, exportsDir: recEnv.exportsDir, hotDays: recEnv.hotDays, coldDays: recEnv.coldDays, signing: evidenceKey, encryptionKey: evidenceMaster,
      access: async (req, res, permission, cameraId) => {
        const p = await authz.authenticate(req, res);
        if (!p) return null;
        let department: string | undefined, owner = true;
        if (cameraId) {
          const c = (await db.collection('cameras').doc(cameraId).get()).data();
          if (!c) { res.status(404).json({ error: 'No such camera.' }); return null; }
          owner = c.userId === p.uid;
          department = typeof c.departmentId === 'string' ? c.departmentId : typeof c.department === 'string' ? c.department : undefined;
        }
        // The owner needs the role; anyone else also needs the camera's department among theirs.
        if (!authz.check(p, permission, cameraId && !owner ? { department } : undefined, req)) { res.status(403).json({ error: owner ? 'Your role cannot do that.' : 'That camera belongs to a department you do not work for.' }); return null; }
        return { uid: p.uid };
      },
    });
    // Retention runs hourly, and once shortly after start. It only deletes what policy and holds allow (docs/recording.md).
    const retentionTick = async () => {
      try {
        await recPolicies.load();
        const r = await runRetention({ store: recStore, policyFor: recPolicies.forCamera, holds: recHolds, hotDays: recEnv.hotDays, coldDays: recEnv.coldDays });
        if (r.deleted || r.moved || r.movedToCold || r.errors) console.log(`[RECORDING] retention: deleted ${r.deleted}, moved ${r.moved}, uploaded ${r.movedToCold}, kept for holds ${r.heldKept}, errors ${r.errors}.`);
      } catch (e) { console.warn('[RECORDING] retention run failed:', e instanceof Error ? e.message : e); }
    };
    setTimeout(retentionTick, 60_000).unref();
    setInterval(retentionTick, 3_600_000).unref();
    // The recording disk: one event when it gets low, one when it is nearly full, one when it recovers (docs/recording.md).
    const diskWatch = createDiskWatch({
      read: () => readDisk(recEnv.dir),
      lowPercent: Number(process.env.RECORDING_DISK_LOW_PERCENT) || 15, criticalPercent: Number(process.env.RECORDING_DISK_CRITICAL_PERCENT) || 5,
      emit: async (level, r) => {
        const pct = r.totalBytes > 0 ? Math.round((r.freeBytes / r.totalBytes) * 1000) / 10 : 100;
        const type = level === 'critical' ? 'recording.disk_critical' : level === 'low' ? 'recording.disk_low' : 'recording.disk_ok';
        console.warn(`[RECORDING] disk ${level}: ${pct}% free`);
        await lateEmit.fn?.([makeEvent({ type, summary: level === 'ok' ? `The recording disk has ${pct}% free again` : `The recording disk has ${pct}% free (${Math.round(r.freeBytes / 1e9)} GB)`, data: { freeBytes: r.freeBytes, totalBytes: r.totalBytes, percentFree: pct }, dedupeKey: `${level}:${Math.floor(Date.now() / 60_000)}` }, { source: 'recording-monitor', camera: { id: 'recorder', name: 'Recording disk', userId: 'system' }, ts: new Date() })]);
      },
    });
    setTimeout(() => void diskWatch.tick(), 30_000).unref();
    setInterval(() => void diskWatch.tick(), Math.max(10_000, Number(process.env.RECORDING_DISK_CHECK_MS) || 60_000)).unref();
    console.log(`[RECORDING] Playback is on; segments are read from ${recEnv.dir}${recEnv.warmDir ? ` and ${recEnv.warmDir}` : ''}.`);
  } else if (recEnv) console.warn('[RECORDING] RECORDINGS_DIR is set but Firebase Admin is not configured, so playback routes are off.');

  // Kept in Postgres when DATABASE_URL is set, else in memory (lost on restart). Each signed-in user sees only their own.
  let alertStore: AlertStore;
  let incidentStore: IncidentStore = createMemoryIncidentStore();
  if (process.env.DATABASE_URL) {
    const { Pool } = await import('pg');
    const alertPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
    alertStore = createPostgresAlertStore(alertPool);
    const pgIncidents = createPostgresIncidentStore(alertPool);
    try { await pgIncidents.ensureSchema(); incidentStore = pgIncidents; }
    catch (e) { console.warn('[INCIDENTS] Could not prepare the incident table, keeping incidents in memory:', e instanceof Error ? e.message : e); }
    try { await alertStore.ensureSchema(); }
    catch (e) { console.warn('[ALERTS] Could not prepare the alert tables, keeping alerts in memory:', e instanceof Error ? e.message : e); alertStore = createMemoryAlertStore(); }
  } else alertStore = createMemoryAlertStore();
  // Delivery channels. E-mail needs SMTP_URL (+ ALERT_EMAIL_FROM), SMS needs SMS_GATEWAY_URL (+ SMS_GATEWAY_TOKEN); a rule that names a channel this server does not have is refused with a sentence saying so.
  const alertChannels = createChannelRegistry([
    createWebhookChannel({ allowPrivate: process.env.ALERT_WEBHOOK_ALLOW_PRIVATE === 'true' }), createLogChannel(),
    ...(process.env.SMTP_URL ? [createEmailChannel({ send: createSmtpSender(process.env.SMTP_URL), from: process.env.ALERT_EMAIL_FROM || 'OmniSee <alerts@localhost>', allowedDomains: (process.env.ALERT_EMAIL_DOMAINS || '').split(',').map((d) => d.trim()).filter(Boolean), maxPerHour: Number(process.env.ALERT_EMAIL_MAX_PER_HOUR) || undefined })] : []),
    ...(process.env.SMS_GATEWAY_URL && process.env.SMS_GATEWAY_TOKEN ? [createSmsChannel({ gatewayUrl: process.env.SMS_GATEWAY_URL, token: process.env.SMS_GATEWAY_TOKEN, from: process.env.SMS_FROM || undefined, maxPerHour: Number(process.env.ALERT_SMS_MAX_PER_HOUR) || undefined })] : []),
    ...(recordingHolds ? [createRecordingHoldChannel({ holds: recordingHolds, emit: async (h) => { await lateEmit.fn?.([makeEvent({ type: 'recording.hold_placed', summary: `Footage of ${h.cameraName} kept from ${h.from.toISOString().slice(11, 16)} to ${h.to.toISOString().slice(11, 16)} UTC (alert ${h.alertId})`, data: { holdId: h.holdId, from: h.from.toISOString(), to: h.to.toISOString(), alertId: h.alertId }, dedupeKey: h.holdId }, { source: 'recording-hold', camera: { id: h.cameraId, name: h.cameraName, userId: h.userId, department: h.department }, ts: new Date() })]); } })] : []),
  ]);
  const alertEngine = createAlertEngine({ store: alertStore, channels: alertChannels });
  // Incidents: events that belong together (one plate on several cameras, a watchlist hit, two systems agreeing on a camera). Runs after the events are stored.
  const correlator = createCorrelator({ events: alertStore, store: incidentStore });
  const ingestAndCorrelate = async (events: PlatformEvent[]) => {
    const result = await alertEngine.ingest(events);
    try {
      const changed = await correlator.observe(events);
      // A new incident is announced once as an `incident.opened` event, so alert rules (and their e-mail, SMS and webhook channels) can tell people.
      if (changed.length) await announceIncidents({ store: incidentStore, incidents: changed, emit: (e) => alertEngine.ingest(e) });
    } catch (e) { console.warn('[INCIDENTS] Correlation failed:', e instanceof Error ? e.message : e); }
    return result;
  };
  console.log(`[INCIDENTS] Incident store: ${incidentStore.kind}.`);
  console.log(`[ALERTS] Alert store: ${alertStore.kind}.`);

  // ---- Outside systems: VAHAN, SARTHI, eGujCop (server/connectors, docs/connectors.md) ----
  // Only mock connectors exist; CONNECTORS=mock turns them on. Plate reads are then checked after they have been stored and alerted.
  const connectorHub = process.env.CONNECTORS === 'mock' ? createConnectorHub(createMockConnectors()) : null;
  const plateEnricher = connectorHub ? createPlateEnricher({ hub: connectorHub, emit: (events) => ingestAndCorrelate(events) }) : null;
  const emitEvents = plateEnricher
    ? plateEnricher.wrapEmit((events) => ingestAndCorrelate(events))
    : async (events: PlatformEvent[]) => { await ingestAndCorrelate(events); };
  if (connectorHub) {
    console.log('[CONNECTORS] Mock VAHAN / SARTHI / eGujCop are on: plate reads are checked and findings are marked [MOCK].');
    registerConnectorRoutes(app, { hub: connectorHub, allow: async (req, res, permission) => !!(await authz.require(req, res, permission)) });
  }

  // ---- The event bus (server/bus, server/events/pipeline.ts, docs/connectors-vms.md) ----
  // Every source of events publishes to it and one consumer turns them into stored events and alerts: the analysis worker, regional gateways,
  // the department-system runners and the webhook receiver. EVENT_BUS=redis uses REDIS_URL (shared by several servers), otherwise it is
  // in-process (lost on restart, one server). Delivery is at-least-once and the alert engine stores an event once by its id.
  let bus: EventBus;
  if (process.env.EVENT_BUS === 'redis' && process.env.REDIS_URL) {
    const { default: IORedis } = await import('ioredis');
    const connect = () => new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    bus = createRedisBus(connect(), connect);
  } else if (process.env.EVENT_BUS === 'kafka' && process.env.KAFKA_BROKERS) {
    // EVENT_BUS=kafka + KAFKA_BROKERS=host:9092,host2:9092 (KAFKA_SSL=true, KAFKA_SASL_MECHANISM/USERNAME/PASSWORD for a secured cluster, KAFKA_REPLICATION for a cluster).
    // NOT run against a real broker yet (server/bus/kafkaBus.ts says why): try it on a test cluster first.
    const { Kafka, logLevel } = await import('kafkajs');
    const mechanism = (process.env.KAFKA_SASL_MECHANISM || 'plain') as 'plain' | 'scram-sha-256' | 'scram-sha-512';
    const kafka = new Kafka({
      clientId: process.env.KAFKA_CLIENT_ID || 'omnisee', brokers: process.env.KAFKA_BROKERS.split(',').map((b) => b.trim()).filter(Boolean), logLevel: logLevel.WARN,
      ssl: process.env.KAFKA_SSL === 'true', ...(process.env.KAFKA_SASL_USERNAME ? { sasl: { mechanism, username: process.env.KAFKA_SASL_USERNAME, password: process.env.KAFKA_SASL_PASSWORD || '' } as never } : {}),
    });
    bus = createKafkaBus(kafka, { prefix: process.env.KAFKA_PREFIX || 'omnisee.', replicationFactor: Number(process.env.KAFKA_REPLICATION) || 1, retentionMs: Number(process.env.KAFKA_RETENTION_HOURS) > 0 ? Number(process.env.KAFKA_RETENTION_HOURS) * 3_600_000 : undefined });
  } else bus = createMemoryBus();
  // The grid guard's state is shared between server processes through Redis when it is configured (the worker that grabs and the
  // server that shows the Health tab are different processes); without Redis it lives in this process.
  if (process.env.REDIS_URL) {
    try {
      const { default: IORedis } = await import('ioredis');
      const redis = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 });
      redis.on('error', () => { /* the guard keeps working in this process */ });
      gridGuard.useStore(createRedisGridStore(redis));
    } catch (e) { console.warn('[GRID] Could not share the grid guard through Redis, keeping it in this process:', e instanceof Error ? e.message : e); }
  }
  const eventPipeline = await createEventPipeline({ bus, ingest: emitEvents });
  eventPipelineRef.pipeline = eventPipeline;
  const publishEvents = (events: PlatformEvent[]) => eventPipeline.publish(events);
  lateEmit.fn = publishEvents;
  // Unusual counts: the usual number of people and vehicles per camera and hour of the week is learned from the events, and a count far from it is
  // reported as `count.anomaly` (server/analytics/anomaly.ts). ANOMALY_DETECTION=off switches it off.
  if (process.env.ANOMALY_DETECTION !== 'off') {
    const anomaly = createAnomalyDetector({ stateFile: path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'anomaly-baseline.json'), sigma: Number(process.env.ANOMALY_SIGMA) || undefined });
    await anomaly.load();
    await bus.subscribe<PlatformEvent>(EVENT_TOPIC, 'anomaly', async (msgs) => { const found = anomaly.handle(msgs.map((m) => m.value)); if (found.length) await publishEvents(found); }, { from: 'latest' });
    setInterval(() => void anomaly.save(), 60_000).unref();
  }
  console.log(`[EVENTS] Events go through the ${bus.kind} bus to alerting.`);

  // ---- Webhook receiver: devices and systems that can only push (server/connectors/webhook, docs/connectors-vms.md) ----
  // Sources and their tokens are managed by administrators (/api/webhooks); WEBHOOK_ENABLED=false switches the receiver off.
  if (process.env.WEBHOOK_ENABLED !== 'false') {
    const webhookService = createWebhookService({ file: path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'webhook-sources.json'), emit: publishEvents });
    await webhookService.load();
    webhookRef.service = webhookService;
    registerWebhookAdminRoutes(app, { service: webhookService, allow: async (req, res, permission) => { const p = await authz.require(req, res, permission); return p ? { uid: p.uid } : null; } });
    console.log(`[WEBHOOK] Receiver on at /api/ingest/webhook/<source>; ${webhookService.list().length} source(s).`);
  }

  // ---- Federation service: department/connector identities, quotas, session caps (server/federation, docs/federation-service.md) ----
  // FEDERATION_STORE=redis (with REDIS_URL) shares quotas, session caps and wall sessions between server processes; otherwise they are per process.
  let usageStore: UsageStore | undefined;
  if (process.env.FEDERATION_STORE === 'redis' && process.env.REDIS_URL) {
    const { default: IORedis } = await import('ioredis');
    usageStore = createRedisUsageStore(new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 }));
  }
  if (process.env.FEDERATION_ENABLED !== 'false') {
    const sessionCap = Number(process.env.FEDERATION_DEPARTMENT_SESSION_CAP);
    const federation = createFederationService({
      file: path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'federation-clients.json'), emit: publishEvents,
      departmentSessionCap: Number.isInteger(sessionCap) && sessionCap > 0 ? sessionCap : undefined, store: usageStore,
    });
    await federation.load();
    federationRef.service = federation;
    registerFederationAdminRoutes(app, { service: federation, allow: async (req, res, permission) => { const p = await authz.require(req, res, permission); return p ? { uid: p.uid } : null; } });
    console.log(`[FEDERATION] Client API on at /api/federation/*; ${federation.count()} client(s), counters in ${federation.storeKind}.`);
  }

  // ---- Video walls: saved layouts, wall displays and who controls them (server/wall, docs/video-wall.md) ----
  if (process.env.WALL_ENABLED !== 'false') {
    const wallService = createWallService({ file: path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'walls.json'), store: usageStore });
    await wallService.load();
    registerWallRoutes(app, { service: wallService, allow: async (req, res, permission) => authz.require(req, res, permission) });
    console.log('[WALL] Video wall API on at /api/walls and /api/wall-layouts.');
  }

  // ---- Recorded snippets (server/snippets, docs/snippets.md) ----
  // Short clips taken from a camera's stream, kept as files in SNIPPETS_DIR with their metadata in PostgreSQL (DATABASE_URL) or, without it, a JSON file.
  // Needs Firebase Admin (who is asking, and the camera's record). SNIPPETS_ENABLED=false turns it off.
  if (process.env.SNIPPETS_ENABLED !== 'false' && registryDb) {
    const db = registryDb;
    const snippetsDir = process.env.SNIPPETS_DIR || path.join(process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data'), 'snippets');
    let snippetStore: SnippetStore = createFileSnippetStore(path.join(snippetsDir, 'snippets.json'));
    if (process.env.DATABASE_URL && process.env.SNIPPETS_STORE !== 'file') {
      try {
        const { Pool } = await import('pg');
        const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 8000, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
        pool.on('error', (e: Error) => console.warn('[SNIPPETS] pool:', e.message));
        const pg = createPostgresSnippetStore(pool);
        await pg.init();
        snippetStore = pg;
      } catch (e) { console.warn('[SNIPPETS] PostgreSQL is not usable, keeping the snippet list in a file instead:', e instanceof Error ? e.message : e); }
    }
    const cut = await snippetStore.failInterrupted('The server restarted while this was recording.', new Date()).catch(() => 0);
    if (cut) console.warn(`[SNIPPETS] ${cut} snippet(s) were cut off by the last restart and are marked failed.`);
    const mediaBase = (process.env.MEDIA_SERVER_URL || '').trim().replace(/\/+$/, '');
    registerSnippetRoutes(app, {
      store: snippetStore, dir: snippetsDir, gridRtspHost: `${SENTINEL_GRID_HOST}:8554`, localBaseUrl: `http://localhost:${PORT}`,
      maxSeconds: Number(process.env.SNIPPETS_MAX_SECONDS) || undefined, maxConcurrent: Number(process.env.SNIPPETS_MAX_CONCURRENT) || undefined,
      maxTotalBytes: Number(process.env.SNIPPETS_MAX_MB) ? Number(process.env.SNIPPETS_MAX_MB) * 1_000_000 : undefined,
      creds: (req) => streamCredentials(req),
      urlAllowed: (url) => isSafeCameraUrl(url) || (!!mediaBase && url.startsWith(mediaBase)),
      guard: (c) => { const b = c.email && c.password ? gridBlockedFor(c.email, c.password) : null; return b ? `The camera grid is refusing this account (${b.message}). Try again in ${b.retryAfterSec}s.` : null; },
      camera: async (id) => {
        const c = (await db.collection('cameras').doc(id).get()).data();
        if (!c) return null;
        return { id, name: String(c.name || id), url: typeof c.remoteStreamUrl === 'string' ? c.remoteStreamUrl : '', department: typeof c.departmentId === 'string' ? c.departmentId : typeof c.department === 'string' ? c.department : null };
      },
      access: async (req, res, permission, cameraId) => {
        const p = await authz.authenticate(req, res);
        if (!p) return null;
        let department: string | undefined, owner = true;
        if (cameraId) {
          const c = (await db.collection('cameras').doc(cameraId).get()).data();
          if (!c) { res.status(404).json({ error: 'No such camera.' }); return null; }
          owner = c.userId === p.uid;
          department = typeof c.departmentId === 'string' ? c.departmentId : typeof c.department === 'string' ? c.department : undefined;
        }
        if (!authz.check(p, permission, cameraId && !owner ? { department } : undefined, req)) { res.status(403).json({ error: owner ? 'Your role cannot do that.' : 'That camera belongs to a department you do not work for.' }); return null; }
        return { uid: p.uid, admin: authz.check(p, 'recording.manage', undefined, req) };
      },
    });
    console.log(`[SNIPPETS] Snippet recorder on at /api/snippets (${snippetStore.kind === 'postgres' ? 'metadata in PostgreSQL' : 'metadata in a file'}, videos in ${snippetsDir}).`);
  } else if (process.env.SNIPPETS_ENABLED !== 'false') console.warn('[SNIPPETS] Firebase Admin is not configured, so the snippet recorder is off.');

  // ---- Department systems (server/connectors/vms, docs/connectors-vms.md) ----
  // VMS_ENABLED=true starts one runner per configured department system (VMS_SYSTEMS_FILE, default .data/vms-systems.json); what they find
  // is published to the bus like everything else.
  if (process.env.VMS_ENABLED === 'true') {
    const dataDir = process.env.VMS_DATA_DIR || path.join(process.cwd(), '.data');
    const vms = createVmsService({
      types: createVmsConnectorTypes(), bus, systemsFile: process.env.VMS_SYSTEMS_FILE || path.join(dataDir, 'vms-systems.json'),
      cursors: createFileCursorStore(path.join(dataDir, 'vms-cursors.json')), allowPrivate: process.env.VMS_ALLOW_PRIVATE === 'true',
      // VMS_REGISTRY_SYNC=true: the cameras a department system reports become Registry cameras (event-only, no stream) under the id their events carry.
      onCameras: process.env.VMS_REGISTRY_SYNC === 'true' && registryDb ? (system, cameras) => createRegistrySync({ db: registryDb as never, timestamp: () => FieldValue.serverTimestamp() }).sync(system, cameras).then((r) => { if (r.created || r.updated || r.markedMissing) console.log(`[VMS] Registry: ${system.id}: ${r.created} added, ${r.updated} updated, ${r.markedMissing} no longer listed.`); }).catch((e) => console.warn(`[VMS] Registry sync for ${system.id} failed:`, e instanceof Error ? e.message : e)) : undefined,
      // Logins of department systems are sealed in the systems file when SOURCE_SECRET_KEY is set (a clear-text file is sealed on the next start).
      box: (() => { try { return secretBoxFromEnv(process.env); } catch (e) { console.warn('[VMS]', e instanceof Error ? e.message : e); return null; } })(),
    });
    registerVmsRoutes(app, { service: vms, allow: async (req, res, permission) => { const p = await authz.require(req, res, permission); return p ? { uid: p.uid } : null; } });
    await vms.load();
    console.log(`[VMS] ${vms.list().length} department system(s) configured; event bus: ${bus.kind}.`);
  }

  registerEventRoutes(app, {
    store: alertStore, engine: alertEngine, channels: alertChannels,
    requireUser: async (req, res, permission) => {
      const p = await authz.require(req, res, permission);
      if (p) res.locals.principal = p;
      return p?.uid ?? null;
    },
    // People whose role is a claim set by an administrator (not the old self-set field) see their departments' events, alerts and rules,
    // whoever owns the cameras; an organisation-wide administrator ('*') sees all of them. Everyone else sees their own, as before.
    departmentScope: async (req) => eventScope(req.res?.locals.principal as Principal | undefined),
  });

  registerIncidentRoutes(app, {
    store: incidentStore, events: alertStore,
    requireUser: async (req, res, permission) => {
      const p = await authz.require(req, res, permission);
      if (p) res.locals.principal = p;
      return p?.uid ?? null;
    },
    departmentScope: async (req) => eventScope(req.res?.locals.principal as Principal | undefined),
  });

  // ---- Federated analytics report (server/reports, docs/federated-report.md) ----
  registerReportRoutes(app, {
    events: alertStore, incidents: incidentStore,
    allow: async (req, res) => authz.require(req, res, 'event.view'),
    departments: registryDb ? async () => (await createFirebaseDirectory(getAuth(), registryDb).listDepartments()).map((d) => ({ name: d.name, retentionDays: d.retentionDays, storage: d.storage })) : undefined,
  });

  // ---- Statewide vehicle trail: one plate across every camera and department the viewer may see (server/trail, docs/vehicle-trail.md) ----
  registerTrailRoutes(app, {
    events: alertStore,
    allow: async (req, res) => authz.require(req, res, 'event.view'),
    departments: registryDb ? async () => (await createFirebaseDirectory(getAuth(), registryDb).listDepartments()).map((d) => ({ name: d.name })) : undefined,
  });

  // ---- Server-side analysis (replaces the browser-tab capture loop) ----
  // Opt-in: needs SERVER_ANALYSIS=true, the Admin SDK (FIREBASE_SERVICE_ACCOUNT)
  // and GEMINI_API_KEY. Cameras are picked up when their registry record has
  // `serverAnalysis: true`.
  let pgEvents: PostgresEventStore | null = null;
  // Events (logs, plate sightings): Postgres as the record when DATABASE_URL + EVENT_STORE=postgres, with Firestore kept as a bounded live feed
  // for the current UI (FIRESTORE_LOG_MODE: all|notable|none). Shared by this server's own analysis worker and by results sent in by regional gateways.
  let centralEventStoreP: Promise<EventStore | null> | null = null;
  function centralEventStore(): Promise<EventStore | null> {
    return (centralEventStoreP ??= (async () => {
      if (!registryDb) return null;
      const db = registryDb;
      if (process.env.EVENT_STORE === 'postgres') {
        if (!process.env.DATABASE_URL) throw new Error('EVENT_STORE=postgres needs DATABASE_URL.');
        const { Pool } = await import('pg');
        const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Math.max(4, Number(process.env.ANALYSIS_CONCURRENCY) || 4), ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
        pgEvents = createPostgresEventStore(pool);
        await pgEvents.ensureSchema();
        const mode = (['all', 'notable', 'none'].includes(process.env.FIRESTORE_LOG_MODE || '') ? process.env.FIRESTORE_LOG_MODE : 'notable') as FirestoreLogMode;
        return createTeeEventStore(pgEvents, [createFirestoreEventStore(db, mode)], (what, err) => console.warn(`[EVENTS] Mirror write failed (${what}):`, err));
      }
      return createFirestoreEventStore(db, 'all');
    })());
  }
  if (process.env.SERVER_ANALYSIS === 'true') {
    if (!registryDb || !aiConfigured()) {
      console.warn(`[ANALYSIS] SERVER_ANALYSIS=true but FIREBASE_SERVICE_ACCOUNT and/or ${aiKeyVar()} is missing — worker not started.`);
    } else {
      const db = registryDb;
      const creds = {
        email: process.env.STREAM_EMAIL || '',
        password: process.env.STREAM_PASSWORD || '',
      };
      if (!creds.email || !creds.password) {
        console.warn('[ANALYSIS] STREAM_EMAIL / STREAM_PASSWORD are not set, so server-side analysis cannot read grid cameras. Other camera URLs still work.');
      }
      // Several instances can share the work: set ANALYSIS_DISTRIBUTED=true and each camera is
      // claimed through a Firestore lease before it is analysed (see server/leaseStore.ts).
      const instanceId = randomUUID();

      // Roles: one process can do everything (default), or the work can be split across processes with a
      // shared Redis queue: ANALYSIS_ROLE=scheduler on one instance, ANALYSIS_ROLE=worker on as many as needed.
      let role = (process.env.ANALYSIS_ROLE || 'all') as 'all' | 'scheduler' | 'worker';
      if (!['all', 'scheduler', 'worker'].includes(role)) { console.warn(`[ANALYSIS] Unknown ANALYSIS_ROLE "${role}" — using "all".`); role = 'all'; }
      const concurrency = Math.max(1, Number(process.env.ANALYSIS_CONCURRENCY) || 4);
      let backend: JobBackend;
      if (process.env.REDIS_URL) {
        backend = await createBullBackend({ redisUrl: process.env.REDIS_URL, concurrency, produce: role !== 'worker', consume: role !== 'scheduler' });
      } else {
        if (role !== 'all') { console.warn(`[ANALYSIS] ANALYSIS_ROLE=${role} needs REDIS_URL to share a queue between processes — running as "all".`); role = 'all'; }
        backend = createLocalBackend({ concurrency });
      }

      const eventStore = (await centralEventStore())!;
      console.log(`[ANALYSIS] Event store: ${eventStore.kind}.`);

      // Skip the model call for scenes that haven't changed (ANALYSIS_GATE=off to analyse every frame).
      const gate = process.env.ANALYSIS_GATE === 'off' ? undefined : createMotionGate({
        ...(Number(process.env.ANALYSIS_GATE_CHANGED_FRACTION) > 0 ? { changedFraction: Number(process.env.ANALYSIS_GATE_CHANGED_FRACTION) } : {}),
        ...(Number(process.env.ANALYSIS_GATE_MAX_SKIP_S) > 0 ? { maxSkipMs: Number(process.env.ANALYSIS_GATE_MAX_SKIP_S) * 1000 } : {}),
      });

      const leases = process.env.ANALYSIS_DISTRIBUTED === 'true' ? createFirestoreLeases(db, instanceId) : null;
      analysisWorker = createAnalysisWorker({
        instanceId,
        backend,
        gate,
        claim: leases ? leases.claim : undefined,
        release: leases ? leases.release : undefined,
        now: () => Date.now(),
        log: console,
        subscribeCameras: (onChange, onError) =>
          db.collection('cameras').where('serverAnalysis', '==', true).onSnapshot((snap) => {
            const cameras: WorkerCamera[] = [];
            snap.forEach((d) => {
              const c = d.data();
              const url = typeof c.remoteStreamUrl === 'string' ? c.remoteStreamUrl : '';
              // Webcam / simulated cameras only exist in a browser, and unsafe URLs are never fetched.
              const sourceId = typeof c.sourceId === 'string' && c.sourceId ? c.sourceId : undefined;
              // A camera onboarded through an adapter keeps its real address in the sealed source record; its stream URL is only a media-server label.
              if (!c.useRemoteFeed || !url || (!sourceId && !isSafeCameraUrl(url)) || !c.userId) return;
              if (c.gatewayId) return; // a regional gateway analyses this camera, next to it
              cameras.push({
                id: d.id, userId: c.userId, name: c.name || 'Unnamed Camera', remoteStreamUrl: url,
                interval: c.interval ?? 60, sensitivity: c.sensitivity ?? 5,
                peopleThreshold: c.peopleThreshold ?? 5, vehicleThreshold: c.vehicleThreshold ?? 2,
                suspiciousRules: c.suspiciousRules || '', webhookUrl: c.webhookUrl || '',
                department: c.departmentId || c.department || undefined,
                departmentId: typeof c.departmentId === 'string' && c.departmentId ? c.departmentId : undefined,
                aiAnalysis: c.aiAnalysis === false ? false : undefined, analyzers: c.analyzers && typeof c.analyzers === 'object' ? c.analyzers : undefined, storedError: typeof c.lastAnalysisError === 'string' && c.lastAnalysisError ? c.lastAnalysisError : undefined,
                sourceId,
                location: c.location && typeof c.location.lat === 'number' && typeof c.location.lng === 'number' ? { lat: c.location.lat, lng: c.location.lng } : undefined,
              });
            });
            onChange(cameras);
          }, onError),
        loadUserContext: (userId, departmentId) => loadUserContext(db, userId, departmentId),
        grabFrame: async (camera) => {
          // Straight from the camera for one onboarded through an adapter (its stored address, login unsealed only for this call).
          let url = camera.remoteStreamUrl;
          if (camera.sourceId) {
            const store = await sourceStore();
            const rec = store ? await store.get(SOURCES_SITE, camera.sourceId) : null;
            if (!rec) throw new Error('This camera\'s stored source is missing.');
            url = openSourceAddress(rec, sourceBox).rtspUrl;
          }
          // A grid camera goes through the guard: grabs per minute are limited, and while the grid refuses the account nothing is asked of it.
          const viaGrid = !camera.sourceId && gridCameraId(url) !== null;
          if (viaGrid) await gridGuard.take();
          try {
            const frame = await grabFrame({ url, localBaseUrl: `http://localhost:${PORT}`, creds, gridRtspHost: `${SENTINEL_GRID_HOST}:8554` });
            if (viaGrid) void gridGuard.ok();
            return frame;
          } catch (err) {
            const blocked = viaGrid ? gridBlockedFor(creds.email, creds.password) : null;
            if (err instanceof GridRefusedError || blocked) {
              const why = err instanceof GridRefusedError ? err.message : blocked!.message;
              const secs = await gridGuard.trip(why, 'analysis');
              throw new PauseError(`The camera grid is refusing this account (${why}); not asking it again for ${secs}s.`, secs * 1000, `Paused: the camera grid is refusing this account (${why}). Analysis resumes by itself.`);
            }
            throw err;
          }
        },
        analyze: ({ imageBase64, camera, knownFaces, watchlist }) => analyzeFrame({ imageBase64, knownFaces, watchlist, camera }),
        writeLog: (doc) => eventStore.writeLog(doc),
        writeSightings: (userId, sightings) => eventStore.writeSightings(userId, sightings),
        emitEvents: publishEvents,
        updateCamera: async (cameraId, patch) => { await db.collection('cameras').doc(cameraId).update(patch); },
        sendWebhook: async (url, payload) => {
          const res = await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UPSTREAM_USER_AGENT },
            body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
        },
      }, {
        concurrency,
        role,
        ...(Number(process.env.ANALYSIS_LEASE_MS) > 0 ? { leaseMs: Number(process.env.ANALYSIS_LEASE_MS) } : {}),
      });
    }
  }

  // ---- Regional gateways (docs/regional-gateway.md) ----
  // Gateways run next to far-away cameras, analyse locally and send only results here. Cameras with a gatewayId are theirs; this server's own
  // worker skips them. Needs Firestore (the camera list and the gateway records live there).
  async function requireAdminUid(req: express.Request, res: express.Response): Promise<string | null> {
    return (await authz.require(req, res, 'gateway.manage'))?.uid ?? null;
  }
  if (registryDb) {
    const db = registryDb;
    const gatewayCentral = createGatewayCentral({
      docs: createFirestoreGatewayDocs(db),
      cameras: async (gatewayId) => {
        const snap = await db.collection('cameras').where('gatewayId', '==', gatewayId).get();
        const out: AssignedCamera[] = [];
        // A camera added through an adapter keeps its address, login included, sealed in the source store; the gateway is given it here, over its signed channel.
        const sealedUrls = new Map<string, string>();
        for (const d of snap.docs) {
          const sid = d.data().sourceId;
          if (typeof sid !== 'string' || !sid) continue;
          try { const store = await sourceStore(); const rec = store ? await store.get(SOURCES_SITE, sid) : null; if (rec) sealedUrls.set(sid, openSourceAddress(rec, sourceBox).rtspUrl); }
          catch (e) { console.warn(`[GATEWAY] cannot open the stored address of ${sid}:`, e instanceof Error ? e.message : e); }
        }
        snap.forEach((d) => {
          const c = d.data();
          const url = typeof c.sourceId === 'string' && sealedUrls.has(c.sourceId) ? sealedUrls.get(c.sourceId)! : typeof c.remoteStreamUrl === 'string' ? c.remoteStreamUrl : '';
          if (c.serverAnalysis !== true || !(c.useRemoteFeed || sealedUrls.has(c.sourceId)) || !url || !c.userId) return;
          out.push({
            id: d.id, userId: c.userId, name: c.name || 'Unnamed Camera', remoteStreamUrl: url, interval: c.interval ?? 60, sensitivity: c.sensitivity ?? 5,
            peopleThreshold: c.peopleThreshold ?? 5, vehicleThreshold: c.vehicleThreshold ?? 2, suspiciousRules: c.suspiciousRules || '', webhookUrl: c.webhookUrl || '',
            department: c.departmentId || c.department || undefined,
                departmentId: typeof c.departmentId === 'string' && c.departmentId ? c.departmentId : undefined,
            aiAnalysis: c.aiAnalysis === false ? false : undefined, analyzers: c.analyzers && typeof c.analyzers === 'object' ? c.analyzers : undefined, storedError: typeof c.lastAnalysisError === 'string' && c.lastAnalysisError ? c.lastAnalysisError : undefined,
            location: c.location && typeof c.location.lat === 'number' && typeof c.location.lng === 'number' ? { lat: c.location.lat, lng: c.location.lng } : undefined,
          });
        });
        return out;
      },
      userContext: (userId, departmentId) => loadUserContext(db, userId, departmentId),
      sinks: {
        writeLog: async (doc) => { const st = await centralEventStore(); if (!st) throw new Error('no event store'); await st.writeLog(doc); },
        writeSightings: async (userId, sightings) => { const st = await centralEventStore(); if (!st) throw new Error('no event store'); await st.writeSightings(userId, sightings); },
        emitEvents: publishEvents,
        updateCamera: async (cameraId, patch) => { await db.collection('cameras').doc(cameraId).update(patch); },
      },
      // A gateway going quiet, struggling or coming back is itself an event, so alert rules (webhook, ...) can watch for it like anything else.
      onTransition: (g, from) => {
        const type = g.state === 'offline' ? 'gateway.offline' : g.state === 'degraded' ? 'gateway.degraded' : g.state === 'online' && from !== 'never_seen' ? 'gateway.online' : null;
        if (!type) return;
        const silentFor = g.lastHeartbeatAt ? Math.round((Date.now() - new Date(g.lastHeartbeatAt).getTime()) / 1000) : null;
        void publishEvents([makeEvent({
          type, summary: type === 'gateway.offline' ? `Gateway ${g.name} (${g.region}) stopped reporting` : type === 'gateway.degraded' ? `Gateway ${g.name} (${g.region}) is degraded: ${g.problems.join('; ')}` : `Gateway ${g.name} (${g.region}) is reporting again`,
          data: { gatewayId: g.id, region: g.region, problems: g.problems, silentForS: silentFor }, dedupeKey: `${g.id}:${g.state}:${Math.floor(Date.now() / 60_000)}`,
        }, { source: 'gateway-monitor', camera: { id: g.id, name: `Gateway ${g.name}`, userId: g.ownerId }, ts: new Date() })]).catch((e) => console.warn('[GATEWAY] could not record a state change:', e));
      },
    });
    clipGateways.central = gatewayCentral;
    gatewayCentral.ready().catch((e) => console.warn('[GATEWAY] could not load the gateway list:', e instanceof Error ? e.message : e));
    setInterval(() => gatewayCentral.sweep(), 10_000).unref();
    registerGatewayRoutes(app, { central: gatewayCentral, requireAdmin: requireAdminUid });
  }

  // Lets the UI know whether the "Analyze on server" toggle can do anything.
  // Media server (media-server/): the app's browsers play the cameras from it directly, so video does not
  // have to pass through this server. This tells a signed-in browser where it is and how to log in. The
  // viewer password is only handed to a verified Firebase user (MEDIA_ALLOW_GUESTS=true skips that check,
  // for local demos only), so it is not simply public.
  // MEDIA_AUTH_MODE=token: each person gets a short-lived signed token instead of the shared password, and the media server asks this server whether that
  // person may read that path (server/media/streamAuth.ts). Needs MEDIA_TOKEN_SECRET (signs tokens), MEDIA_AUTH_SECRET (guards the callback), Firebase Admin,
  // and MediaMTX configured with authMethod http (media-server/entrypoint.sh: MEDIA_AUTH_URL). Not used in guest/demo mode (MEDIA_ALLOW_GUESTS).
  const mediaTokenMode = process.env.MEDIA_AUTH_MODE === 'token' && !!process.env.MEDIA_TOKEN_SECRET && !!process.env.MEDIA_AUTH_SECRET && !!registryDb && process.env.MEDIA_ALLOW_GUESTS !== 'true';
  if (process.env.MEDIA_AUTH_MODE === 'token' && !mediaTokenMode) console.warn('[MEDIA] MEDIA_AUTH_MODE=token needs MEDIA_TOKEN_SECRET, MEDIA_AUTH_SECRET and Firebase Admin, and is off in guest mode: using the shared viewer password instead.');
  const streamTokens = mediaTokenMode ? createStreamTokens({ secret: process.env.MEDIA_TOKEN_SECRET!, ttlMs: (Number(process.env.MEDIA_TOKEN_TTL_MIN) || 10) * 60_000 }) : null;
  if (streamTokens) {
    const db = registryDb!;
    const pathAccess = createPathAccess({ load: async () => (await db.collection('cameras').select('userId', 'departmentId', 'department', 'remoteStreamUrl').get()).docs.map((d) => ({ path: mediaPathId(String(d.get('remoteStreamUrl') ?? '')) ?? '', ownerUid: String(d.get('userId') ?? ''), department: typeof d.get('departmentId') === 'string' ? d.get('departmentId') : typeof d.get('department') === 'string' ? d.get('department') : null })) });
    registerMediaAuth(app, { tokens: streamTokens, access: pathAccess, secret: process.env.MEDIA_AUTH_SECRET!, internalIps: process.env.MEDIA_INTERNAL_IPS ? ((ip: string) => process.env.MEDIA_INTERNAL_IPS!.split(',').map((x) => x.trim()).includes(ip) || /^(::1|127\.|::ffff:127\.)/.test(ip)) : undefined });
    void pathAccess.refresh();
    console.log('[MEDIA] Per-user video access is on: tokens, and a callback for the media server at /api/media/auth.');
  }
  app.get('/api/media/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const base = (process.env.MEDIA_SERVER_URL || '').trim().replace(/\/+$/, '');
    if (streamTokens && base) {
      const p = await authz.authenticate(req, res);
      if (!p) return;
      const t = streamTokens.issue(p);
      res.json({ enabled: true, hlsUrl: base, user: 'viewer', password: t.token, tokenExpiresAt: t.expiresAt, maxLiveTiles: Math.max(1, Number(process.env.MEDIA_MAX_LIVE_TILES) || 12) });
      return;
    }
    const viewerPassword = process.env.MEDIA_VIEWER_PASSWORD || '';
    if (!base || !viewerPassword) { res.json({ enabled: false }); return; }
    if (process.env.MEDIA_ALLOW_GUESTS !== 'true') {
      const idToken = (req.header('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (!idToken || !registryDb) { res.json({ enabled: false, reason: 'sign-in required' }); return; }
      try { await getAuth().verifyIdToken(idToken); }
      catch { res.json({ enabled: false, reason: 'sign-in could not be verified' }); return; }
    }
    res.json({
      enabled: true,
      hlsUrl: base,
      user: 'viewer',
      password: viewerPassword,
      maxLiveTiles: Math.max(1, Number(process.env.MEDIA_MAX_LIVE_TILES) || 12),
    });
  });

  // History from the Postgres event store (only when EVENT_STORE=postgres). The caller is identified by their
  // Firebase ID token and can only read their own events.
  async function eventsUser(req: express.Request, res: express.Response): Promise<string | null> {
    if (!pgEvents) { res.status(501).json({ error: 'The Postgres event store is not enabled (EVENT_STORE=postgres).' }); return null; }
    return (await authz.require(req, res, 'event.view'))?.uid ?? null;
  }
  const asDate = (v: unknown) => { const d = typeof v === 'string' ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : undefined; };

  app.get('/api/events/logs', async (req, res) => {
    const userId = await eventsUser(req, res);
    if (!userId || !pgEvents) return;
    try {
      const rows = await pgEvents.queryLogs({
        userId,
        cameraId: typeof req.query.cameraId === 'string' ? req.query.cameraId : undefined,
        from: asDate(req.query.from), to: asDate(req.query.to), before: asDate(req.query.before),
        onlyNotable: req.query.notable === 'true',
        limit: Number(req.query.limit) || 100,
      });
      res.json({ logs: rows });
    } catch (err) { console.error('[EVENTS] log query failed:', err); res.status(500).json({ error: 'Could not read events.' }); }
  });

  app.get('/api/events/plates/:plate', async (req, res) => {
    const userId = await eventsUser(req, res);
    if (!userId || !pgEvents) return;
    try {
      const plate = String(req.params.plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!plate) { res.status(400).json({ error: 'Plate required.' }); return; }
      res.json({ sightings: await pgEvents.querySightings(userId, plate, Number(req.query.limit) || 200) });
    } catch (err) { console.error('[EVENTS] sighting query failed:', err); res.status(500).json({ error: 'Could not read events.' }); }
  });

  // The camera grid's state for the Health tab: is the account being refused, and how much of the grab allowance is used.
  app.get('/api/grid/status', async (req, res) => {
    if (!(await authz.require(req, res, 'event.view'))) return;
    res.status(200).json(await gridGuard.status());
  });

  app.get('/api/analysis/config', async (_req, res) => {
    // ffmpeg is what captures frames server-side; without it the worker and snapshot route cannot work.
    res.status(200).json({ enabled: analysisWorker !== null, anpr: anprClient !== null, ffmpeg: (await checkFfmpeg()).available });
  });

  app.get('/api/analysis/status', async (req, res) => {
    if (!requireRegistryAuth(req, res)) return;
    const workerStatus = analysisWorker ? { ...analysisWorker.status(), eventStore: pgEvents ? 'postgres' : 'firestore' } : { running: false, queue: { queued: 0, active: 0, concurrency: 0 }, cameras: [] };
    let anpr: { configured: boolean; healthy?: boolean; device?: string; error?: string } = { configured: anprClient !== null };
    if (anprClient) {
      try { const health = await anprClient.health(); await anprClient.probe(); anpr = { configured: true, healthy: true, device: health.device }; }
      catch (err) { anpr = { configured: true, healthy: false, error: err instanceof Error ? err.message : String(err) }; }
    }
    res.status(200).json({ ...workerStatus, anpr, ffmpeg: await checkFfmpeg() });
  });

  // ---- Playback profiles (docs/camera-onboarding-plan.md) ----
  // What each camera was measured to do, the playback recipe chosen for it, a manual override, and the actions the Registry's
  // "Playback profiles" panel offers: import saved probe runs, probe cameras, apply the recipes to the media server.
  // Profiles are kept in Postgres (DATABASE_URL). Admins only; MEDIA_ALLOW_GUESTS=true (local demo) skips the sign-in check, as for /api/media/config.
  const profileEncoder = (process.env.MEDIA_ENCODER === 'none' ? 'none' : 'qsv') as 'qsv' | 'none';
  const profileSlots = Math.max(1, Number(process.env.MEDIA_MAX_TRANSCODES) || 6);
  const siteName = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : 'grid');
  let pgPoolP: Promise<import('pg').Pool> | null = null;
  function pgPool(): Promise<import('pg').Pool> {
    pgPoolP ??= import('pg').then(({ Pool }) => new Pool({ connectionString: process.env.DATABASE_URL, max: 4, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined }));
    return pgPoolP;
  }
  let profileStoreP: Promise<ProfileStore> | null = null;
  async function profileStore(): Promise<ProfileStore | null> {
    if (!process.env.DATABASE_URL) return null;
    profileStoreP ??= (async () => {
      const store = createProfileStore(await pgPool());
      await store.ensureSchema();
      return store;
    })();
    try { return await profileStoreP; } catch (e) { profileStoreP = null; throw e; }
  }
  async function requireProfileAdmin(req: express.Request, res: express.Response): Promise<boolean> {
    return !!(await authz.require(req, res, 'profile.change'));
  }
  const requireAdapterAdmin = async (req: express.Request, res: express.Response) => !!(await authz.require(req, res, 'adapter.use'));
  const mediaApiUrl = (() => {
    if (process.env.MEDIA_API_URL) return process.env.MEDIA_API_URL.replace(/\/+$/, '');
    // The control API only listens on the media server's own machine, so it is reachable only when that is this machine.
    try { const h = new URL(process.env.MEDIA_SERVER_URL || '').hostname; if (h === 'localhost' || h === '127.0.0.1') return `http://127.0.0.1:${process.env.MEDIA_API_PORT || 9997}`; } catch { /* no media server URL */ }
    return '';
  })();

  /** What the Registry shows about self-healing, re-probing and running re-encodes. null when self-healing is off or has not started. */
  async function healView(store: ProfileStore, site: string, views: Array<{ cameraId: string; transcode: boolean }>): Promise<HealView | null> {
    if (!healer) return null;
    const s = healer.status();
    const rs = reprobe ? await reprobe.status() : null;
    let transcodes: HealView['transcodes'] = null;
    if (mediaApiUrl) {
      try {
        const r = runningTranscodes(await fetchActivePaths(mediaApiUrl), views.filter((v) => v.transcode).map((v) => v.cameraId), profileSlots);
        transcodes = { running: r.running, slots: r.slots, over: r.over };
      } catch { transcodes = null; }
    }
    return {
      mode: s.mode, listening: healTail !== null && healTail.error() === null, listenError: healTail?.error() ?? (healTail ? null : s.listenError ?? 'The media server is not on this machine, so its log is not followed.'),
      config: { failures: s.config.failures, windowMin: s.config.windowMs / 60_000, cooldownMin: s.config.cooldownMs / 60_000, promoteProbes: s.config.promoteProbes, promoteHours: s.config.promoteAfterMs / 3_600_000 },
      counters: s.counters, lastError: s.lastError,
      recent: (await store.changes(site, null, 8)).map((c) => ({ cameraId: c.cameraId, at: c.at, from: c.from as RecipeCode, to: c.to as RecipeCode, source: c.source, trigger: c.trigger })),
      reprobe: { enabled: rs?.enabled ?? false, lastRunAt: rs?.lastRunAt ?? null, lastIds: rs?.lastIds ?? [], startedLastHour: rs?.startedLastHour ?? 0, nextDue: (rs?.nextDue ?? []).map((d) => ({ cameraId: d.cameraId, cls: d.cls })), error: rs?.error ?? null },
      transcodes,
    };
  }

  let probeTarget: ProbeTarget | null = null;
  let probeStore: ProfileStore | null = null;
  let healer: SelfHealer | null = null;
  let healTail: LogTail | null = null;
  let reprobe: ReprobeScheduler | null = null;
  const healSite = siteName(process.env.MEDIA_HEAL_SITE);
  const probeJob = createProbeJob({
    probe: (id) => probeCamera(id, probeTarget!),
    save: async (report) => {
      const store = probeStore!;
      const prev = healer ? await store.getProfile(report.site, report.cameraId) : null;
      await saveReport(store, report, profileEncoder);
      if (healer && report.site === healSite) await healer.afterProbe(report, prev);
    },
  });

  /** Points the probe at a site and starts a run. Shared by the Registry button and the re-probe scheduler. */
  function beginProbe(store: ProfileStore, site: string, ids: string[], sampleSec: number): { ok: true } | { ok: false; status: number; error: string } {
    try { credentialResolver(site, process.env)(ids[0]); }
    catch (e) { return { ok: false, status: 400, error: e instanceof Error ? e.message : 'No camera login is set.' }; }
    const build = pathBuildOptionsFromEnv(site, process.env);
    probeTarget = { site, source: build.site, whepPort: Number(process.env.GRID_WHEP_PORT || 8889), credentials: build.credentials, sampleSec };
    probeStore = store;
    return probeJob.start(ids) ? { ok: true } : { ok: false, status: 409, error: 'A probe is already running.' };
  }

  // ---- Self-healing and scheduled re-probing (docs/camera-onboarding-plan.md section 7) ----
  // MEDIA_SELF_HEAL=dry (default) | on | off. It follows MediaMTX's log (MEDIA_LOG), so it only works when the media server runs on this machine.
  const healMode = healModeFromEnv(process.env);
  const healConfig = healConfigFromEnv(process.env);
  const mediaLogFile = process.env.MEDIA_LOG || path.join(process.cwd(), 'media-server', 'bin', 'mediamtx.log');
  const generatedPathsFile = () => process.env.MEDIA_PATHS_FILE || path.join(process.cwd(), 'media-server', 'bin', 'paths.generated.yml');
  async function initSelfHeal() {
    const store = await profileStore();
    if (!store || healMode === 'off') return;
    healer = createSelfHealer({
      store, site: healSite, encoder: profileEncoder, mode: healMode, cfg: healConfig, log: (m) => console.log(m),
      apply: async () => {
        if (!mediaApiUrl) return ["the media server's control API is not reachable from this server; run scripts/media-config.ts apply on its machine"];
        const build = pathBuildOptionsFromEnv(healSite, process.env);
        build.credentials('cam01');
        return (await applyToMedia(store, { site: healSite, encoder: profileEncoder, build, api: mediaApiUrl, dryRun: false, pathsFile: generatedPathsFile(), extra: await sourcesExtra() })).errors;
      },
    });
    if (mediaApiUrl) {
      const parser = createMediaLogParser();
      healTail = tailFile(mediaLogFile, (line) => { const ev = parser.feed(line); if (ev) void healer?.onEvent(ev); });
    }
    console.log('[HEAL] self-heal ' + healMode + '; ' + (mediaApiUrl ? 'following ' + mediaLogFile : 'the media server is not on this machine, so its log is not followed'));
    if (reprobeEnabledFromEnv(process.env)) {
      reprobe = createReprobeScheduler({
        list: () => store.listProfiles(healSite),
        busy: () => probeJob.status().state === 'running',
        start: (ids) => beginProbe(store, healSite, ids, 30).ok,
        cfg: reprobeConfigFromEnv(process.env), log: (m) => console.log(m),
      });
      reprobe.startTimer();
      console.log('[REPROBE] scheduled re-probing is on');
    }
  }
  void initSelfHeal().catch((e) => console.warn('[HEAL] could not start:', e instanceof Error ? e.message : e));

  type ProfileHandler = (store: ProfileStore, site: string, req: express.Request, res: express.Response) => Promise<void>;
  const profileRoute = (handler: ProfileHandler): express.RequestHandler => async (req, res) => {
    if (!(await requireProfileAdmin(req, res))) return;
    try {
      const store = await profileStore();
      if (!store) { res.status(501).json({ error: 'Playback profiles are kept in Postgres. Set DATABASE_URL on the server.' }); return; }
      await handler(store, siteName(req.body?.site ?? req.query.site), req, res);
    } catch (err) {
      console.error('[PROFILES]', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Playback profiles failed.' });
    }
  };

  app.get('/api/camera-profiles', profileRoute(async (store, site, _req, res) => {
    const views = await listViews(store, site, profileEncoder);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ views, heal: await healView(store, site, views), summary: summarize(views, profileSlots), probe: probeJob.status(), canApplyMedia: mediaApiUrl !== '', encoder: profileEncoder });
  }));

  app.post('/api/camera-profiles/import', profileRoute(async (store, site, _req, res) => {
    const files = profileFiles();
    if (files.length === 0) { res.status(404).json({ error: 'No saved probe runs found in .demo-logs. Run scripts/probe-cameras.ts, or use "Probe cameras".' }); return; }
    res.json({ imported: await importSaved(store, site, files, profileEncoder), files: files.length });
  }));

  app.post('/api/camera-profiles/probe', profileRoute(async (store, site, req, res) => {
    if (!(await checkFfmpeg()).available) { res.status(503).json({ error: 'ffmpeg is not installed on the server, so cameras cannot be probed.' }); return; }
    const raw = (req.body as { cameraIds?: unknown }).cameraIds;
    const ids = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)) : [];
    if (ids.length === 0) { res.status(400).json({ error: "'cameraIds' must list at least one camera id." }); return; }
    const sampleSec = Math.min(120, Math.max(5, Number((req.body as { sampleSec?: unknown }).sampleSec) || 30));
    const started = beginProbe(store, site, ids, sampleSec);
    if ('error' in started) { res.status(started.status).json({ error: started.error, probe: probeJob.status() }); return; }
    res.status(202).json({ probe: probeJob.status() });
  }));

  app.post('/api/camera-profiles/probe/stop', profileRoute(async (_store, _site, _req, res) => {
    probeJob.stop();
    res.json({ probe: probeJob.status() });
  }));

  app.post('/api/camera-profiles/override', profileRoute(async (store, site, req, res) => {
    const { cameraId, recipe, reason } = req.body as { cameraId?: unknown; recipe?: unknown; reason?: unknown };
    if (typeof cameraId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(cameraId)) { res.status(400).json({ error: "'cameraId' is required." }); return; }
    if (recipe !== null && (typeof recipe !== 'string' || !(RECIPES as readonly string[]).includes(recipe))) { res.status(400).json({ error: `'recipe' must be one of ${RECIPES.join(', ')}, or null to clear the override.` }); return; }
    if (recipe !== null && (typeof reason !== 'string' || !reason.trim())) { res.status(400).json({ error: 'An override needs a reason.' }); return; }
    await store.setOverride(site, cameraId, recipe as string | null, recipe === null ? null : String(reason).trim().slice(0, 300));
    res.json({ ok: true });
  }));

  app.get('/api/camera-profiles/changes', profileRoute(async (store, site, req, res) => {
    const id = typeof req.query.cameraId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(req.query.cameraId) ? req.query.cameraId : null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ changes: await store.changes(site, id, 50) });
  }));

  app.post('/api/camera-profiles/heal/reset', profileRoute(async (_store, _site, req, res) => {
    const { cameraId } = req.body as { cameraId?: unknown };
    if (typeof cameraId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(cameraId)) { res.status(400).json({ error: "'cameraId' is required." }); return; }
    if (!healer) { res.status(501).json({ error: 'Self-healing is off on this server (MEDIA_SELF_HEAL=off).' }); return; }
    res.json({ reset: await healer.reset(cameraId) });
  }));

  app.post('/api/camera-profiles/apply-media', profileRoute(async (store, site, req, res) => {
    if (!mediaApiUrl) { res.status(501).json({ error: "The media server's control API is not reachable from this server (it only listens on its own machine). Use scripts/media-config.ts on that machine." }); return; }
    let build;
    try { build = pathBuildOptionsFromEnv(site, process.env); build.credentials('cam01'); }
    catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : 'No camera login is set.' }); return; }
    const dryRun = (req.body as { dryRun?: unknown }).dryRun !== false;
    const pathsFile = process.env.MEDIA_PATHS_FILE || path.join(process.cwd(), 'media-server', 'bin', 'paths.generated.yml');
    res.json(await applyToMedia(store, { site, encoder: profileEncoder, build, api: mediaApiUrl, dryRun, pathsFile, extra: site === healSite ? await sourcesExtra() : undefined }));
  }));

  // ---- Source adapters: ONVIF discovery, direct RTSP/HTTP cameras, the grid (docs/adapters.md) ----
  const gridSource = pathBuildOptionsFromEnv(healSite, process.env).site;
  registerAdapterRoutes(app, {
    adapters: createDefaultAdapters({ site: healSite, source: gridSource, whepPort: Number(process.env.GRID_WHEP_PORT || 8889) }),
    requireAdmin: requireAdapterAdmin,
    allowPrivate: process.env.ADAPTERS_ALLOW_PRIVATE === 'true',
    save: async (report) => {
      const store = await profileStore();
      if (!store) throw new Error('Playback profiles are kept in Postgres. Set DATABASE_URL on the server.');
      await saveReport(store, report, profileEncoder);
    },
  });

  // ---- Cameras onboarded through adapters (server/sources; docs/adapters.md "Onboarding") ----
  // ONVIF devices, Hikvision/Dahua recorders and plain RTSP cameras become Registry cameras served through the media server. Needs Postgres
  // (profiles and sources), Firebase Admin (the Registry) and, for a camera that needs a login, SOURCE_SECRET_KEY (logins are stored sealed).
  const sourceBox = (() => { try { return secretBoxFromEnv(process.env); } catch (e) { console.warn('[SOURCES]', e instanceof Error ? e.message : e); return null; } })();
  let sourceStoreP: Promise<SourceStore> | null = null;
  async function sourceStore(): Promise<SourceStore | null> {
    if (!process.env.DATABASE_URL) return null;
    sourceStoreP ??= (async () => { const s = createPostgresSourceStore(await pgPool()); await s.ensureSchema(); return s; })();
    try { return await sourceStoreP; } catch (e) { sourceStoreP = null; throw e; }
  }
  /** The stores are created on first use (they need the database), so the parts that hold them get stand-ins that look them up per call. */
  const lazy = <T extends object>(get: () => Promise<T | null>, what: string): T => new Proxy({} as T, {
    get: (_t, prop) => {
      if (prop === 'kind') return 'lazy';
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      return async (...args: unknown[]) => {
        const real = await get();
        if (!real) throw new Error(`${what} need Postgres: set DATABASE_URL on the server.`);
        return (real as unknown as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
      };
    },
  });
  const sourcesMediaBase = () => (process.env.MEDIA_SERVER_URL || '').trim().replace(/\/+$/, '');
  const sourcesBuild = () => pathBuildOptionsFromEnv(SOURCES_SITE, process.env);
  /** The grid's own build options, or null when this server has no grid login (a department-only deployment). */
  const gridBuildOrNull = () => { try { const b = pathBuildOptionsFromEnv(healSite, process.env); b.credentials('cam01'); return b; } catch { return null; } };
  /** The sources' paths, to be merged into any apply of the grid so the generated file keeps them. undefined when sources are not in use. */
  async function sourcesExtra() {
    const [profiles, sources] = await Promise.all([profileStore(), sourceStore()]);
    if (!profiles || !sources) return undefined;
    return sourcesMediaPlan({ profiles, sources, box: sourceBox, encoder: profileEncoder, build: sourcesBuild() });
  }
  const sourcesOnboarding = createOnboarding({
    adapters: createDefaultAdapters({ site: healSite, source: gridSource, whepPort: Number(process.env.GRID_WHEP_PORT || 8889) }),
    profiles: lazy<ProfileStore>(profileStore, 'Playback profiles'),
    sources: lazy<SourceStore>(sourceStore, 'Camera sources'),
    registry: createFirestoreRegistryWriter({
      get db() { if (!registryDb) throw new Error('The Registry needs Firebase Admin (FIREBASE_SERVICE_ACCOUNT).'); return registryDb as never; },
      timestamp: () => FieldValue.serverTimestamp(),
      audit: async (e) => { if (registryDb) await writeRegistryAudit(registryDb, { ...e, source: 'api' }); },
    }),
    box: sourceBox, encoder: profileEncoder, mediaBase: sourcesMediaBase,
    gateways: { exists: async (id) => !!registryDb && !!(await createFirestoreGatewayDocs(registryDb).get(id)) },
  });
  registerSourceRoutes(app, {
    onboarding: sourcesOnboarding,
    sources: lazy<SourceStore>(sourceStore, 'Camera sources'),
    profileViews: async () => {
      const store = await profileStore();
      return store ? (await listViews(store, SOURCES_SITE, profileEncoder)).map((v) => ({ cameraId: v.cameraId, recipe: v.recipe, pathKind: v.pathKind, failure: v.failure, probedAt: v.probedAt })) : [];
    },
    requireAdmin: async (req, res) => (await authz.require(req, res, 'adapter.use'))?.uid ?? null,
    unavailable: async () => (!process.env.DATABASE_URL ? 'Onboarding cameras through adapters keeps them in Postgres. Set DATABASE_URL on the server.' : !registryDb ? 'The Registry needs Firebase Admin (FIREBASE_SERVICE_ACCOUNT).' : null),
    allowPrivate: process.env.ADAPTERS_ALLOW_PRIVATE === 'true',
    keyConfigured: !!sourceBox,
    applyMedia: mediaApiUrl ? async (dryRun) => {
      const [profiles, sources] = await Promise.all([profileStore(), sourceStore()]);
      if (!profiles || !sources) throw new Error('Onboarding cameras through adapters keeps them in Postgres. Set DATABASE_URL on the server.');
      const grid = gridBuildOrNull();
      return applySourcesMedia({
        profiles, sources, box: sourceBox, encoder: profileEncoder, sourcesBuild: sourcesBuild(), grid: grid ? { site: healSite, build: grid } : null,
        api: mediaApiUrl, pathsFile: generatedPathsFile(), dryRun,
      });
    } : undefined,
  });

  // ---- Background tracking across all cameras (Feed > Full Panel; server/tracking.ts) ----
  // Any signed-in user (a guest in the local demo, MEDIA_ALLOW_GUESTS=true) may start one job. TRACKING_FAKE_FRAMES_DIR replaces the
  // cameras with a folder of images (<camera id>.jpg) so the whole path can be tested without the grid.
  async function requireSignedIn(req: express.Request, res: express.Response): Promise<boolean> {
    return !!(await authz.require(req, res, 'tracking.run'));
  }
  const trackFakeDir = process.env.TRACKING_FAKE_FRAMES_DIR || '';
  registerTrackingRoutes(app, {
    generate: (params) => generateContentWithFallback(VISION_MODELS, params as never),
    anpr: anprClient ? { detect: (jpeg) => anprClient.detect(jpeg) } : null,
    grab: async (camera, creds) => {
      if (trackFakeDir) {
        const id = camera.id.toLowerCase();
        return readFile(path.join(trackFakeDir, `${id}.jpg`)).catch(() => readFile(path.join(trackFakeDir, 'default.jpg')));
      }
      return grabFrame({ url: camera.url, localBaseUrl: `http://localhost:${PORT}`, creds, gridRtspHost: `${SENTINEL_GRID_HOST}:8554` });
    },
    credentials: streamCredentials,
    requireUser: requireSignedIn,
    env: process.env,
    // A scene that has not changed is not sent to Gemini again, but every camera is still looked at least once a minute.
    gate: process.env.ANALYSIS_GATE === 'off' ? undefined : createMotionGate({ maxSkipMs: (Number(process.env.TRACK_GATE_MAX_SKIP_S) || 60) * 1000 }),
  });

  const server = http.createServer(app);

  // Vite middleware for development or static serving for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`OMNISEE INTEGRATION SERVER RUNNING ON PORT ${PORT}`);
    serverReady = true;
    analysisWorker?.start();
    checkFfmpeg().then((f) => {
      if (f.available) console.log(`[FFMPEG] ${f.version}`);
      else console.warn('[FFMPEG] ffmpeg was not found on this host — server-side frame capture and /api/camera-snapshot will fail. Install it or deploy with Docker.');
    });
  });
}

startServer();
