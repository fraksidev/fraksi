# Fraksi Webcam Duet

A self-contained two-performer webcam shadow-puppetry demo. It uses an
authoritative WebSocket room, normalized control frames, MediaPipe Tasks Vision
in the browser, and a Canvas 2D articulated puppet renderer. Webcam pixels stay
local unless the performer opts into sharing; raw landmarks are never sent.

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
body; pinching and spreading your thumb and index finger controls the arms.
**Preview** cycles through **Camera**, **Hands**, **All**, and **Off**. Hands
shows only the mirrored dots and lines; All overlays them on the mirrored camera
feed. Previews are local by default. The panel is 300 px wide on desktop and up
to 220 px on phones.

Use the pop-out icon in the top-right corner of the performer preview
to open it in a resizable window. Drag it beside the stage or onto another
monitor. Use **Dock preview** in the pop-out or close it to restore the inline
preview. Keep the stage tab visible during performance. The pop-out shares the
camera stream and existing hand tracking, and displays only one preview at a time.

When both puppet slots are occupied by separate performers, each can opt in
with **Share preview**. Only the other performer sees your selected mode:
**Camera** sends a small mirrored feed, **Hands** sends just the rendered
dots and lines, **All** sends both as one video, and **Off** stops your outgoing
video while allowing you to see theirs. **Stop sharing** or leaving closes the
private connection and both performers must opt in again. Hide UI only hides
the panels on your screen. It does not stop an active share. No microphone or
raw landmarks go over this connection; use your separate Zoom call for voices
and music.

The preview is a 320×240, up-to-15 fps WebRTC video stream, separate from
WebSocket motion. Use it only once your friend has claimed the other puppet.
This first release uses direct connections with STUN, without a TURN relay;
some network pairs may be unable to connect. Puppet motion continues in
that case. The server can turn off the feature with
`WEBCAM_DUET_PARTNER_PREVIEWS=off`.

Either anatomical hand can operate either puppet. Palm lean is calibrated in
mirrored screen space, so left/right movement does not change with handedness
or with the puppet's facing direction.

The puppets start facing each other. Flick your pinky up toward the fingers to
switch that head's facing. Ember looks left when turned out and Tide looks
right. The head stays turned when the pinky lowers or leaves the frame. Briefly
relax the pinky in view, then flick it again to switch back.

Adaptive static friction holds very small position, lean, depth, and finger-
aperture fluctuations at rest. The friction radius collapses during deliberate
movement, preserving quick bounces and turns without adding smoothing delay.

- `R`: toggle the reveal overlay and performer identities
- **Hide UI** clears the stage controls. Use **Show UI** in the lower-right
  corner or press `U` to toggle the controls back.
- **Rods: front/back** moves all control rods to the chosen side of the cast.
  **Fullscreen** and **Preview** are independent toggles.
- **Audience view** opens a small front-of-screen monitor. It shows the same
  mirrored opening that viewers see. Use its top-right pop-out icon to move the
  monitor to a resizable window. Use **Dock audience** or close it to restore the
  inline monitor. The **Stage Left** and **Stage Right** guides appear only
  backstage. An arm or head can peek through the opening before the rest of
  the puppet enters.
- **Tracking loss** defaults to **Return home**. Choose **Hold pose** before
  parking a puppet in a wing. The last control target stays in place and arm
  springs may finish settling. Bring your hand back near where it left to
  avoid a jump when direct tracking resumes. In solo mode, each hand can
  disappear independently.

Performers use a webcam. Viewers can enter without giving camera permission.

## Verification

```bash
npm test
npm run build
npm run test:room # while npm run dev is running
```

For the optional browser smoke test, install `playwright-core` without saving
it to the project and use a local Chrome installation. Run Vite on
127.0.0.1:15191 and a separate room on 127.0.0.1:18899
(`WEBCAM_DUET_WS_PORT=18899 WEBCAM_DUET_WS_HOST=127.0.0.1 node src/server/main.ts`),
then run `npm run test:preview`. It uses three isolated browser contexts and
synthetic camera frames; it does not open a physical camera or need MediaPipe
model downloads.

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
