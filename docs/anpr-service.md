# ANPR service (plate detection + OCR)

Gemini reading plates off a frame is a general vision model guessing at small, blurry text; it can return plausible plates that are not there. `anpr-service/` replaces that with a dedicated plate **detector** (YOLOv9) and plate **OCR** model, via the open-source [`fast-alpr`](https://github.com/ankandrew/fast-alpr) library, run as a small separate HTTP service. The same code runs on CPU or NVIDIA GPU.

```
Node server ── POST JPEG ──▶ anpr-service ──▶ [{ text, confidence, bbox, ... }]
 (analyzeFrame)                (detector → OCR → Indian-plate correction)
```

## What it does

- `POST /v1/anpr` — body is a raw JPEG/PNG; returns every plate found with `text`, `raw_text`, OCR `confidence` (mean over the characters actually read) and `min_char_confidence`, detector confidence, `bbox`, `format_valid`, `corrected`.
- `GET /healthz` — status and the device in use (`cuda` / `cpu`), so you can confirm the GPU is really being used.
- **Indian plate correction** (`anpr_service/plates.py`): positional fix of look-alike characters (`GJO1AB1234` → `GJ01AB1234`). Conservative: only applied if the result fits the layout, has a real state code and needed ≤2 swaps; otherwise the raw text is returned untouched. `raw_text` is always kept.
- `ANPR_DEVICE=cuda` is **strict** — it refuses to start without a working CUDA provider rather than silently running on CPU. `auto` uses the GPU if available.

## How the Node server uses it

Set `ANPR_SERVICE_URL` (and `ANPR_API_KEY`). `analyzeFrame` — shared by the browser route and the server-side worker — then calls the ANPR service **in parallel** with Gemini:

| Situation | Plates reported |
|---|---|
| ANPR answered | ANPR's plates only, **even if none** (Gemini's guesses are ignored) |
| ANPR configured but failed/timed out | Gemini's plates, `plateSource: "gemini-fallback"` |
| ANPR not configured | Gemini's plates, as before |

Reads below `ANPR_MIN_CONFIDENCE` (default 0.6) are dropped. Each log now stores `plateReads` (plate, confidence, format_valid, corrected) and `plateSource`. The watchlist comparison ignores spaces/punctuation on both sides. `GET /api/analysis/status` reports the ANPR service's health and device.

## Running it

```bash
cd anpr-service
pip install -r requirements.txt            # CPU
# pip install -r requirements-gpu.txt      # NVIDIA GPU (CUDA 12 + cuDNN 9)
ANPR_API_KEY=choose-a-secret ANPR_DEVICE=auto uvicorn anpr_service.main:app --host 0.0.0.0 --port 8000
```

Model weights download on first start (needs outbound internet to GitHub). Docker: see the `Dockerfile` header for the GPU and CPU builds (GPU needs the NVIDIA container toolkit on the host).

Environment: `ANPR_DEVICE` (`auto`|`cuda`|`cpu`), `ANPR_API_KEY`, `ANPR_DETECTOR_MODEL` (default `yolo-v9-t-640-license-plate-end2end`), `ANPR_OCR_MODEL` (default `cct-s-v2-global-model`), `ANPR_DETECTOR_CONF` (0.4), `ANPR_MAX_IMAGE_BYTES`.

Then on the main server: `ANPR_SERVICE_URL=https://<where-it-runs>`, `ANPR_API_KEY=<same secret>`.

## Run it on your own computer (macOS or Linux, no GPU)

Two terminals. The service downloads its two small models (about 13 MB) the first time it starts.

```bash
cd anpr-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
ANPR_DEVICE=cpu uvicorn anpr_service.main:app --port 8000      # check: curl localhost:8000/healthz
```

```bash
# a second terminal, in the repository root
ANPR_SERVICE_URL=http://localhost:8000 npm run dev
```

Python 3.10 to 3.13 works. Verified on Linux x86 (CPU), including all service tests and a request through the Node server; **not tried on a Mac**, so on Apple Silicon expect `pip` to fetch the arm64 `onnxruntime` wheel and tell us if it does not. `ANPR_API_KEY` can stay unset on localhost.

## Can plates be read on this camera? (Plate check)

Plate OCR needs pixels. Rule of thumb used by the app: a plate **100+ px wide** reads reliably, **60 to 99 px** is borderline, **under 60 px** is not trustworthy; the detector also shrinks every picture to 640 px wide, so a plate has to survive that shrink to be found at all. These thresholds are guidance, not a measurement on your cameras (`server/plateReadability.ts`).

- **Full-screen camera view → Plate check** (top left): checks the picture on screen at full resolution and shows each plate it found boxed, with the plate cut out, its width in pixels, and a verdict (*readable / borderline / too small / none found*) with advice (for example "this looks like a low-resolution sub-stream").
- API: `POST /api/anpr/diagnose` with `{ "imageBase64": "<JPEG>" }` returns `frame`, `plates` (text, confidence, `widthPx`, `readability`, `box` as fractions of the picture, `crop`), `elapsedMs` and `verdict`. Nothing is stored. `503` when `ANPR_SERVICE_URL` is not set.

## Plates on screen

**Feed tiles (Focus, 1+5 Matrix, Wall Grid).** Every visible tile scans its own picture for plates and draws a box with the plate text (compact in small tiles; the Focus tile also lists the plates read). It uses the plate reader alone through `POST /api/anpr/read` (no AI description, nothing stored): every 3 s for the focused camera, every 6 s for the others, at most two requests at once, backing off when a tile fails. The **Plates** switch beside the view buttons turns it on or off (remembered in the browser); its dot is green when the plate reader answers and amber when it does not. If the server has no `ANPR_SERVICE_URL` the app stops asking for five minutes. A box is shown while its scan is recent, so it disappears once the vehicle has gone. Plates seen this way are **not** saved as sightings or checked against the watchlist; that still happens in the AI analysis (full-screen view with AI on, the analysis loop, or the server worker). Python 3.10 or newer is needed for the service (macOS's built-in 3.9 is too old).

With **AI on** in the full-screen view: a box with the plate text and confidence is drawn on the picture for 12 seconds after each read (green clear, amber borderline, red too small), and a **Plates read** list on the left shows each plate with its cropped image, confidence, pixel width and time.

Each stored plate read now also carries `box`, `widthPx`, `readability` and (for the three most confident reads of a frame) a small `crop` (JPEG, at most 240 px wide), so the same data can be shown anywhere the log is shown.

**Full-resolution frames for the plate reader.** The browser used to shrink every picture to 1024 px on the long side before analysis, which also shrank the plates (a plate 60 px wide in a 1080p stream became 32 px). The full-screen view now sends the scene description the small picture and the plate reader a second copy of up to 2560 px (`plateImageBase64` on `/api/gemini/analyze-frame`). The server-side worker already used the frame at the stream's own size. The main browser loop in `App.tsx` still shrinks to 1024 px; it is not changed yet.

## The API key (`ANPR_API_KEY`)

**It has nothing to do with the GPU.** It is a shared password that stops strangers from using your ANPR service (and its compute). You invent it — there is nothing to sign up for.

```bash
openssl rand -hex 32        # or any long random string
```

Set the **same value in two places**: on the ANPR service (`ANPR_API_KEY`) and on the main server (`ANPR_API_KEY`, next to `ANPR_SERVICE_URL`). It is sent as the `X-ANPR-Key` header.

| Situation | What happens |
|---|---|
| Key set on both, same value | Normal operation. |
| **No GPU** | Same as above — run the service on CPU (`ANPR_DEVICE=cpu`) and still set a key if it is reachable from the internet. |
| Service has **no key** (unset) | It accepts anyone and logs a warning at startup. Acceptable only on localhost / a private network. If it is reachable from the internet, anyone who finds the URL can use it. |
| Key set on the service, **missing or different on the main server** | Every ANPR call gets a 401. Analysis does **not** stop: plates silently fall back to Gemini (`plateSource: "gemini-fallback"`, shown as "unverified read" in vehicle tracking and in the CSV `Source` column). `GET /api/analysis/status` reports `anpr.healthy: false` with *"rejected the API key"* (it does a real authenticated test call; `/healthz` alone cannot detect this). |
| `ANPR_SERVICE_URL` **unset** (no ANPR service at all) | Gemini reads plates, exactly as before this feature. |

**Fallback plan, in order of preference:** (1) ANPR service on a GPU; (2) ANPR service on CPU — your laptop or any server; (3) no ANPR service — Gemini reads plates (less reliable; reads are labelled so they are not mistaken for dedicated-OCR reads).

## How a rented GPU connects to the app

A rented GPU is just **a remote computer that runs the ANPR service**. The app never "knows" about the GPU; it only calls a URL.

```
 camera feeds ──▶ main app / server (Render etc.) ──HTTPS + X-ANPR-Key──▶ ANPR service on the rented GPU
                          ▲                                                  (plate detector + OCR on the GPU)
                          └──────────── plates + confidence ─────────────────┘
```

**No application code changes are needed after you rent one — only configuration.** The same service code runs on CPU and GPU; `ANPR_DEVICE=cuda` selects the GPU, and the main app only needs two settings: `ANPR_SERVICE_URL` and `ANPR_API_KEY`.

### Step by step

1. **Rent a machine with an NVIDIA GPU and Docker** (a "GPU pod/instance" from a provider; pick any current card — the models are small, so a cheap one is plenty). Note its public address or the HTTPS URL the provider gives you for a port.
2. **Start the service on it** (it downloads the model weights on first start, so it needs outbound internet):
   ```bash
   git clone <your repo> && cd <repo>/anpr-service
   docker build -t omnisee-anpr-gpu .
   docker run -d --gpus all -p 8000:8000 \
     -e ANPR_DEVICE=cuda -e ANPR_API_KEY=<your secret> \
     -v anpr-models:/models omnisee-anpr-gpu
   ```
   `ANPR_DEVICE=cuda` is strict: if the GPU can't be used it **refuses to start with a clear error** instead of silently running slowly on CPU. If that happens (CUDA/driver mismatch), fix it or set `ANPR_DEVICE=auto`/`cpu` to carry on.
3. **Make port 8000 reachable** from the main app: open the port in the provider's console, or use the provider's HTTPS proxy URL, or a Cloudflare tunnel. Prefer HTTPS — the key travels in a header.
4. **Check it from your own machine** (no code changes, just this script):
   ```bash
   ANPR_SERVICE_URL=https://<host-or-url> ANPR_API_KEY=<your secret> \
     node scripts/check-anpr.mjs frame.jpg --cameras 50 --interval 60
   ```
   It reports the device actually in use, whether the key works, the speed on a **real frame** (use one from your cameras), and whether that is enough for your camera count.
5. **Point the main app at it:** set `ANPR_SERVICE_URL` and `ANPR_API_KEY` on the main server (e.g. Render) and redeploy. Confirm with `GET /api/analysis/status` → `anpr.healthy: true`, `anpr.device: "cuda"`.
6. **When you're done, stop or delete the rented machine** — it bills while it exists. After that, either unset `ANPR_SERVICE_URL`, or leave it: the app detects repeated failures, stops calling the dead service for a minute at a time (so frames aren't each delayed by the timeout), and reads plates with Gemini meanwhile (`plateSource: "gemini-fallback"`).

### Exposing the GPU machine with a Cloudflare Tunnel

A tunnel lets the main app reach the ANPR service over HTTPS **without opening any port** on the rented machine: `cloudflared` on the GPU machine makes an outbound connection to Cloudflare, and Cloudflare forwards requests to it.

**1. Start the service so only the tunnel can reach it** (bind to localhost, don't publish the port):

```bash
docker run -d --gpus all -p 127.0.0.1:8000:8000 \
  -e ANPR_DEVICE=cuda -e ANPR_API_KEY=<your secret> -v anpr-models:/models omnisee-anpr-gpu
curl http://127.0.0.1:8000/healthz        # on the GPU machine: should show "device": "cuda"
```

**2. Install `cloudflared` on the GPU machine** (Linux/Debian-based; see Cloudflare's docs if your distro differs):

```bash
curl -L -o cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared.deb        # no sudo/root? download the plain binary from the same releases page instead
cloudflared --version
```

**3a. Quick tunnel — fastest, no Cloudflare account, good for a demo:**

```bash
cloudflared tunnel --url http://localhost:8000
```

It prints a URL like `https://random-words.trycloudflare.com`. Keep that process running (`nohup … &` or `tmux`). **The URL changes every time you restart it**, so you must update `ANPR_SERVICE_URL` on the main server (and redeploy) each time. Cloudflare positions quick tunnels for testing, with no uptime guarantee.

**3b. Named tunnel — stable URL, needs a free Cloudflare account and a domain on Cloudflare:**

```bash
cloudflared tunnel login                              # opens a browser link to authorise
cloudflared tunnel create omnisee-anpr                # prints a tunnel ID and writes a credentials file
cloudflared tunnel route dns omnisee-anpr anpr.example.com
```

Create `~/.cloudflared/config.yml`:

```yaml
tunnel: <TUNNEL-ID>
credentials-file: /root/.cloudflared/<TUNNEL-ID>.json
ingress:
  - hostname: anpr.example.com
    service: http://localhost:8000
  - service: http_status:404
```

```bash
cloudflared tunnel run omnisee-anpr                   # or: sudo cloudflared service install  (runs at boot)
```

(Alternatively create the tunnel in the Cloudflare dashboard under *Zero Trust → Networks → Tunnels* and paste the install command it gives you; menu names change, so follow Cloudflare's current docs.)

**4. Test it from anywhere, then connect the app:**

```bash
curl https://<your-tunnel-url>/healthz
ANPR_SERVICE_URL=https://<your-tunnel-url> ANPR_API_KEY=<your secret> node scripts/check-anpr.mjs frame.jpg
```

Then set `ANPR_SERVICE_URL=https://<your-tunnel-url>` (no trailing path) and `ANPR_API_KEY` on the main server and redeploy.

Notes: the tunnel makes the service **public on the internet**, so `ANPR_API_KEY` is your only protection — always set it. The app sends only the `X-ANPR-Key` header, so Cloudflare Access service-token protection in front of the tunnel is not supported without a code change. If the machine or tunnel goes down the app falls back to Gemini after a few failures (see above).

### What I could and could not verify

- Verified: the service, the app's calls to it, the key handling, the failure fallback and the check script — all against a stand-in model on CPU.
- **Not verified:** the GPU Docker image, `onnxruntime-gpu` + CUDA/cuDNN compatibility on a real card, the real model weights, and real speed/accuracy. The first GPU run is where any of that would show up — `scripts/check-anpr.mjs` and the strict `ANPR_DEVICE=cuda` are there so a problem is visible immediately.

## Where to run it (GPU)

The main app on Render's free plan has no GPU, so this runs elsewhere and the Node server calls it over HTTPS. **Always set `ANPR_API_KEY` when the service is reachable from the internet.**

| Option | Cost | Notes |
|---|---|---|
| Your own machine (CPU, or an NVIDIA GPU if you have one) + a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:8000`) | Free, no account needed for quick tunnels | Good for demos; only up while your machine is on |
| Google Colab free tier (T4 GPU) + a tunnel | Free | GPU not guaranteed, sessions are cut off after a while, and serving through a tunnel may be restricted by Colab's terms. Short demos only |
| Hourly GPU rental (RunPod, Vast.ai, Lambda, etc.) | Paid; typically cents to under a dollar per hour for a T4/L4/RTX-class card — check current prices | Needs an account and payment method. Rent only for test/demo day |
| Serverless GPU (e.g. Modal) | Pay per second; some plans include monthly free credits — check current offers | Needs an account; cold starts add latency |
| Cloud VM with GPU (AWS/GCP/Azure) | Paid | GPU quota requests can take time |

You do not need a GPU to start: with the sampling interval this app uses (one frame per camera every few seconds to a minute) the models are small enough that a CPU may keep up for ~50 cameras. **This has not been measured** — every response includes `elapsed_ms`, so run it on your target machine against the real feeds and decide from that.

## Limits

- Accuracy depends on camera resolution, angle and lighting, and on the pretrained OCR model's coverage of Indian plates. It has **not** been evaluated on the hackathon feeds — measure on real footage and tune `ANPR_MIN_CONFIDENCE`.
- The service reads plates, it does not track vehicles; matching a plate across cameras and building routes is a separate step.
- Watchlist matching is exact (after normalisation). Near-miss matching is not implemented, deliberately, to avoid false alerts.
- The GPU Docker image and `onnxruntime-gpu`/CUDA compatibility are untested here; the provider selection is unit-tested and `ANPR_DEVICE=cuda` fails loudly if the GPU isn't usable.
