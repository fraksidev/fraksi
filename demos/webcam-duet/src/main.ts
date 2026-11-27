import "./style.css";
import { RoomClient } from "./network/client";
import { HandTracker, type TrackedHand } from "./tracking/handTracker";
import { HandMapper } from "./control/handMapper";
import { SyntheticInput } from "./control/synthetic";
import { StageRenderer } from "./render/stage";
import type { PuppetId, ServerMessage } from "./shared/protocol";

const app=document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML=`<section class="stage"><canvas aria-label="The shared shadow-puppet stage"></canvas><header class="topbar"><span class="brand">Fraksi · Webcam Duet</span><span class="status"><i></i><span>Connecting…</span></span></header><video class="preview hidden" muted playsinline></video><div class="controls"><button data-action="camera">Start camera</button><button data-action="arm-mode">Arms: aperture</button><button data-action="reverse">Reverse arms</button><button data-action="calibrate">Recalibrate</button><button data-action="rods">Hide rods</button><button data-action="reveal">Reveal</button><button data-action="preview">Preview</button><button data-action="fullscreen">Fullscreen</button><button data-action="hide">Hide UI</button><button data-action="leave">Leave</button></div><div class="toast"></div><div class="join"><div class="card"><span class="eyebrow">A shared lamp-lit stage</span><h1>Choose your shadow.</h1><p>Move together from separate webcams. The first two guests perform; everyone else has the best seat in the house.</p><div class="choices"><button class="choice" data-id="ember"><strong>Ember</strong><span>Warm red · Performer 1</span></button><button class="choice" data-id="tide"><strong>Tide</strong><span>Blue green · Performer 2</span></button></div><div class="mode-row"><button data-action="solo">Solo · both hands</button><button data-action="viewer">Enter as viewer</button><button data-action="synthetic">Test with keyboard</button></div><div class="help">Solo maps your left hand to Ember and right hand to Tide. Synthetic controls: arrows move · Q/E lean · W/A/S/D move arms · R reveal · U hide interface</div></div></div></section>`;
app.querySelector(".preview")!.insertAdjacentHTML("afterend",`<div class="audience-preview hidden"><canvas aria-label="Audience-side mirrored preview"></canvas><span>Audience side</span></div>`);
app.querySelector("[data-action=rods]")!.insertAdjacentHTML("afterend",`<button data-action="audience">Audience view</button>`);
const stage=app.querySelector<HTMLElement>(".stage")!, canvas=app.querySelector<HTMLCanvasElement>(".stage>canvas")!, audiencePreview=app.querySelector<HTMLElement>(".audience-preview")!,audienceCanvas=audiencePreview.querySelector<HTMLCanvasElement>("canvas")!, video=app.querySelector<HTMLVideoElement>("video")!, join=app.querySelector<HTMLElement>(".join")!, status=app.querySelector<HTMLElement>(".status")!, toast=app.querySelector<HTMLElement>(".toast")!;
const room=new RoomClient(), renderer=new StageRenderer(canvas,audienceCanvas), tracker=new HandTracker(), mappers:Record<PuppetId,HandMapper>={ember:new HandMapper(),tide:new HandMapper()}, synthetic=new SyntheticInput();
let puppetId:PuppetId|undefined, soloMode=false, syntheticMode=false, hands:TrackedHand[]=[], camera=false, reverse=false, independentArms=false;
const lastSend:Record<PuppetId,number>={ember:0,tide:0};
const wsProtocol = location.protocol === "https:" ? "wss:" : "ws:";
const wsHost = import.meta.env.DEV ? `${location.hostname}:8899` : location.host;
room.connect(`${wsProtocol}//${wsHost}${import.meta.env.BASE_URL}ws`);
renderer.draw();
const say=(text:string)=>{toast.textContent=text;toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),1800)};
room.addEventListener("status", () => {
  status.classList.toggle("online", room.connected);
  status.querySelector("span")!.textContent = room.connected ? "Connected · viewer" : "Reconnecting…";
  if (!room.connected && (puppetId || soloMode)) {
    puppetId = undefined;
    soloMode = false;
    join.classList.remove("hidden");
    say("Connection lost. Choose a puppet again once reconnected.");
  }
});
room.addEventListener("message",(event)=>{const m=(event as CustomEvent<ServerMessage>).detail;if(m.type==="session.welcome"||m.type==="scene.snapshot"){renderer.update(m.scene);for(const id of ["ember","tide"] as PuppetId[]){const b=join.querySelector<HTMLButtonElement>(`[data-id=${id}]`)!;const owner=m.scene.puppets[id].ownerId;b.disabled=!!owner&&owner!==room.clientId;b.querySelector("span")!.textContent=owner?"Currently performing":"Available";}join.querySelector<HTMLButtonElement>("[data-action=solo]")!.disabled=Boolean(m.scene.puppets.ember.ownerId||m.scene.puppets.tide.ownerId);status.querySelector("span")!.textContent=`${room.connected?"Connected":"Offline"} · ${soloMode?"solo":puppetId??"viewer"} · ${m.scene.audience} here`;}if(m.type==="puppet.claimed"){puppetId=m.puppetId;soloMode=false;join.classList.add("hidden");say(`You are performing ${m.puppetId}.`);}if(m.type==="solo.claimed"){soloMode=true;puppetId=undefined;join.classList.add("hidden");say("Solo mode: left hand Ember, right hand Tide.");}if(m.type==="claim.rejected")say(m.reason);});
join.querySelectorAll<HTMLButtonElement>(".choice").forEach((b)=>b.onclick=()=>room.claim(b.dataset.id as PuppetId));
app.querySelector<HTMLButtonElement>("[data-action=viewer]")!.onclick=()=>join.classList.add("hidden");
app.querySelector<HTMLButtonElement>("[data-action=solo]")!.onclick=()=>room.claimSolo();
app.querySelector<HTMLButtonElement>("[data-action=synthetic]")!.onclick=()=>{syntheticMode=true;join.classList.add("hidden");if(!puppetId){const available=(room.scene&&(["ember","tide"] as PuppetId[]).find(id=>!room.scene!.puppets[id].ownerId));if(available)room.claim(available);else say("Both puppets are claimed; viewing for now.");}};
app.querySelector<HTMLButtonElement>("[data-action=camera]")!.onclick=async()=>{try{await tracker.start(video);camera=true;video.classList.remove("hidden");say("Camera ready. Hold one or two hands in view.");}catch{say("Camera unavailable — keyboard mode still works.");}};
app.querySelector<HTMLButtonElement>("[data-action=reverse]")!.onclick=()=>{reverse=!reverse;Object.values(mappers).forEach(mapper=>mapper.setReversed(reverse));say(reverse?"Arm assignment reversed":"Standard arm assignment")};
app.querySelector<HTMLButtonElement>("[data-action=arm-mode]")!.onclick=(event)=>{independentArms=!independentArms;Object.values(mappers).forEach(mapper=>mapper.setArmMode(independentArms?"independent":"aperture"));(event.currentTarget as HTMLButtonElement).textContent=independentArms?"Arms: independent":"Arms: aperture";say(independentArms?"Thumb and index control one arm each":"Restored pinch-and-spread arm control")};
app.querySelector<HTMLButtonElement>("[data-action=calibrate]")!.onclick=()=>{if(soloMode){mappers.ember.recalibrate(handFor("Left")?.landmarks);mappers.tide.recalibrate(handFor("Right")?.landmarks);}else if(puppetId)mappers[puppetId].recalibrate(hands[0]?.landmarks);say("Depth and lean recalibrated")};
app.querySelector<HTMLButtonElement>("[data-action=rods]")!.onclick=(event)=>{renderer.rods=!renderer.rods;(event.currentTarget as HTMLButtonElement).textContent=renderer.rods?"Hide rods":"Show rods"};
app.querySelector<HTMLButtonElement>("[data-action=audience]")!.onclick=(event)=>{audiencePreview.classList.toggle("hidden");(event.currentTarget as HTMLButtonElement).textContent=audiencePreview.classList.contains("hidden")?"Audience view":"Hide audience"};
app.querySelector<HTMLButtonElement>("[data-action=reveal]")!.onclick=()=>renderer.reveal=!renderer.reveal;
app.querySelector<HTMLButtonElement>("[data-action=preview]")!.onclick=()=>video.classList.toggle("hidden");
app.querySelector<HTMLButtonElement>("[data-action=fullscreen]")!.onclick=()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen();
app.querySelector<HTMLButtonElement>("[data-action=hide]")!.onclick=()=>stage.classList.toggle("ui-hidden");
app.querySelector<HTMLButtonElement>("[data-action=leave]")!.onclick=()=>{room.leave();puppetId=undefined;soloMode=false;join.classList.remove("hidden")};
addEventListener("keydown",e=>{if(e.key.toLowerCase()==="r")renderer.reveal=!renderer.reveal;if(e.key.toLowerCase()==="u")stage.classList.toggle("ui-hidden")});
function handFor(label:"Left"|"Right"){return hands.find(hand=>hand.handedness.toLowerCase()===label.toLowerCase())}
function perform(id:PuppetId,hand:TrackedHand|undefined,now:number){const mapper=mappers[id],frame=hand?mapper.map(hand.landmarks,room.clientId,id,now):mapper.duringLoss(now);if(!frame)return;if(room.scene){room.scene.puppets[id].frame=frame;renderer.update(room.scene);}if(now-lastSend[id]>=33){room.send({type:"control.frame",frame});lastSend[id]=now;}}
function tick(now:number){if(room.clientId){if(camera)hands=tracker.detect(video,now);if(soloMode){perform("ember",handFor("Left"),now);perform("tide",handFor("Right"),now);}else if(puppetId){if(syntheticMode){const frame=synthetic.sample(room.clientId,puppetId,now);if(room.scene){room.scene.puppets[puppetId].frame=frame;renderer.update(room.scene);}if(now-lastSend[puppetId]>=33){room.send({type:"control.frame",frame});lastSend[puppetId]=now;}}else if(camera)perform(puppetId,hands[0],now);}}requestAnimationFrame(tick)}requestAnimationFrame(tick);
addEventListener("beforeunload",()=>tracker.stop());
