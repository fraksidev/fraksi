# Fraksi Webcam Duet

A self-contained two-performer webcam shadow-puppetry demo. It uses an
authoritative WebSocket room, normalized control frames, MediaPipe Tasks Vision
in the browser, and a Canvas 2D articulated puppet renderer. Webcam pixels and
raw landmarks never leave the performer browser.

## Run locally

Requires Node.js 20+.

```bash
cd /Users/brianstokes/Development/fraksi/demos/webcam-duet
npm install
npm run dev
```

Open `http://localhost:5191` in separate browser sessions. The room server uses
port `8899`; these intentionally differ from `fraksi-prototype` (`5173` and
`8787`) so both can run together. Camera access works on localhost or HTTPS.

The first two guests claim Ember and Tide. Later guests select **Enter as
viewer**. Disconnecting or **Leave** releases the puppet while retaining its
last pose, so a handoff never jumps.

Choose **Solo · both hands** while both puppets are free to claim them
atomically. MediaPipe tracks two hands: the anatomical left hand performs Ember
on the left and the anatomical right hand performs Tide on the right. Leaving
solo mode releases both puppets together.

## Camera and recording

Select a puppet, choose **Start camera**, hold one hand in frame, and press
**Recalibrate** at a comfortable neutral depth. The palm moves and leans the
body; thumb and index control the arms. Reverse the assignment in settings.
The preview is optional and never appears behind the stage.

**Arms: aperture** is the default pinch-above-head and full-spread controller.
The experimental **Arms: independent** mapping remains available from the same
toggle for comparison.

Either anatomical hand can operate either puppet. Palm lean is calibrated in
mirrored screen space, so left/right movement does not change with handedness
or with the puppet's facing direction.

Adaptive static friction holds very small position, lean, depth, and finger-
aperture fluctuations at rest. The friction radius collapses during deliberate
movement, preserving quick bounces and turns without adding smoothing delay.

- `R`: toggle the reveal overlay and performer identities
- `U`: remove/restore all recording UI in one key
- **Show rods**, **Fullscreen**, and **Preview** are independent toggles
- **Audience view** mirrors the completed stage into a silhouette-treated
  front-of-screen preview in the same animation frame; it does not run another
  tracking or network pass.

Choose **Test with keyboard** to avoid camera permission. Arrow keys move the
body, Q/E lean, and W/A/S/D exercise the arms.

## Verification

```bash
npm test
npm run build
npm run test:room # while npm run dev is running
```

## Run the production build locally

Production uses Node.js 24. It serves the stage at `/duet/`, the room at
`/duet/ws`, and health at `/health` on port 8080 by default. The root
temporarily redirects to the duet until there is a demos index.

```bash
npm ci
npm run build
npm start
```

Open `http://localhost:8080/duet/`. In a second terminal, on an empty room:

```bash
WEBCAM_DUET_TEST_WS_URL=ws://127.0.0.1:8080/duet/ws npm run test:room
```

Set `PORT` to override the port. `WEBCAM_DUET_ORIGINS` is a comma-separated
allowlist of page origins for production WebSocket upgrades. It defaults to
localhost and 127.0.0.1 on the chosen port.

## Deploy to Fly.io and Cloudflare

From `demos/webcam-duet`, sign in to the intended Fly organization and create
the app once. The name must match `fly.toml`; if you change it, also update the
allowed `.fly.dev` origin.

```bash
fly auth login
fly apps create fraksi-webcam-duet
fly deploy --remote-only --ha=false
fly status
curl -fsS https://fraksi-webcam-duet.fly.dev/health
WEBCAM_DUET_TEST_WS_URL=wss://fraksi-webcam-duet.fly.dev/duet/ws npm run test:room
```

Confirm Fly shows exactly one Machine and run the smoke test on an empty room.
Every Machine would have its own copy of the in-memory room. The Fly config
disables autostop. Restarting or deploying resets the room and closes existing
sockets. Deploy between sessions.

Once the Fly address works, register the public hostname with Fly:

```bash
fly certs add demos.fraksilabs.com
fly certs setup demos.fraksilabs.com
fly certs check demos.fraksilabs.com
```

In Cloudflare's `fraksilabs.com` DNS zone, add the records Fly prints for
`demos.fraksilabs.com` as **DNS only**. The subdomain can use the CNAME target Fly
shows, plus any verification record it requests. Run `fly certs check` again
after adding the DNS records. Verify `https://demos.fraksilabs.com/duet/` and
repeat the room smoke with `wss://demos.fraksilabs.com/duet/ws`. Rehearse from two
networks with a real webcam solo performer, then two separate performers and
two viewers. Viewers can join without granting camera access.

Puppet claims are first come, first served. The room caps connections and
message traffic. There are no accounts or reserved performer slots.

Temporary silhouette policy and replacement notes are in `assets/README.md`.
The implementation/reuse boundary is documented in `PLAN.md`.
