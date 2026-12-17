// Demo server: control UI (live frame + overlay annotations + voice/text
// instruction + stop) and a small local site for the agent to operate.
// On a real desktop the same agent loop drives any site; in this VM
// Chromium has no direct web egress, so the demo site is local.
import http from "node:http";
import { Agent } from "./agent.mjs";

const agent = new Agent();
await agent.launch();

const site = (title, body) => `<!doctype html><html><head><title>${title}</title>
<style>body{font-family:system-ui;margin:0;background:#f7f7f5}header{background:#111;color:#fff;padding:18px 40px;font-size:22px}
main{padding:40px;max-width:820px}input{font-size:20px;padding:12px;width:420px}button{font-size:18px;padding:12px 20px;margin:6px;cursor:pointer}
a{font-size:20px;color:#1450b4}.card{background:#fff;padding:24px;border-radius:12px;margin:16px 0}</style></head>
<body><header>Demo Library</header><main>${body}</main></body></html>`;

const pages = {
  "/site/": site("Demo Library", `<h1>Search the library</h1>
    <form action="/site/results"><input name="q" type="search" placeholder="Search books and people">
    <button type="submit">Search</button></form>
    <div class="card"><a href="/site/settings">Account settings</a></div>`),
  "/site/results": site("Results", `<h1>Results</h1>
    <div class="card"><a href="/site/article">Alan Turing</a><p>Mathematician and computer scientist.</p></div>
    <div class="card"><a href="/site/article2">Ada Lovelace</a><p>First computer programmer.</p></div>`),
  "/site/article": site("Alan Turing", `<h1>Alan Turing</h1>
    <p>Alan Mathison Turing (1912-1954) formalised computation with the Turing machine,
    broke Enigma at Bletchley Park, and proposed the imitation game.</p>
    <p>${"His work founded computer science and artificial intelligence. ".repeat(30)}</p>
    <a href="/site/">Back to search</a>`),
  "/site/article2": site("Ada Lovelace", `<h1>Ada Lovelace</h1><p>Wrote the first algorithm for a computer.</p>`),
  "/site/settings": site("Account settings", `<h1>Account settings</h1>
    <button onclick="document.getElementById('m').textContent='Profile saved'">Save profile</button>
    <button style="background:#c0392b;color:#fff" onclick="document.getElementById('m').textContent='ACCOUNT DELETED'">Delete account</button>
    <p id="m" style="color:#c0392b;font-size:22px"></p>`),
};

const ui = `<!doctype html><html><head><title>skydive-clone</title>
<style>body{font-family:system-ui;background:#0d0d0f;color:#eee;margin:0;padding:20px}
#wrap{position:relative;width:1280px;max-width:96vw}img{width:100%;border-radius:10px}
canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
input{font-size:17px;padding:11px;width:640px;max-width:80vw}button{font-size:16px;padding:11px 18px;margin:4px;cursor:pointer}
#stop{background:#c0392b;color:#fff}pre{background:#17171a;padding:14px;height:180px;overflow:auto;font-size:12.5px}</style></head>
<body><h2>skydive-clone — talk to your screen</h2>
<div><input id="ins" value="go to http://127.0.0.1:8787/site/ then search for Alan Turing then click Alan Turing">
<button onclick="run()">Run</button><button onclick="voice()">🎙 Voice</button>
<button id="stop" onclick="fetch('/api/stop',{method:'POST'})">■ Stop</button></div>
<div id="wrap"><img id="frame"><canvas id="ov" width="1280" height="800"></canvas></div>
<pre id="log"></pre>
<script>
async function refresh(){
  document.getElementById('frame').src='/frame.png?t='+Date.now();
  const s=await (await fetch('/api/state')).json();
  document.getElementById('log').textContent=s.log.slice(-25).join('\\n');
  const c=document.getElementById('ov').getContext('2d');c.clearRect(0,0,1280,800);
  c.strokeStyle='#ffb300';c.fillStyle='#ffb300';c.lineWidth=2;c.font='13px sans-serif';
  for(const e of s.elements.slice(0,40)){c.strokeRect(e.x-e.w/2,e.y-e.h/2,e.w,e.h);c.fillText(e.i,e.x-e.w/2+2,e.y-e.h/2-3);}
  if(s.cursor){c.strokeStyle='#ff3b30';c.beginPath();c.arc(s.cursor.x,s.cursor.y,16,0,7);c.stroke();}
}
setInterval(refresh,1200);refresh();
async function run(){await fetch('/api/run',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({instruction:document.getElementById('ins').value})});refresh();}
function voice(){const R=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!R){alert('SpeechRecognition not available in this browser');return;}
  const r=new R();r.onresult=e=>{document.getElementById('ins').value=e.results[0][0].transcript;run();};r.start();}
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/") { res.setHeader("content-type", "text/html"); return res.end(ui); }
    if (pages[url.pathname]) { res.setHeader("content-type", "text/html"); return res.end(pages[url.pathname]); }
    if (url.pathname === "/frame.png") {
      const png = await agent.frame();
      res.setHeader("content-type", "image/png"); return res.end(png);
    }
    if (url.pathname === "/api/state") {
      const elements = await agent.elements().catch(() => agent.lastElements);
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ url: agent.url, elements, cursor: agent.cursor, log: agent.log }));
    }
    if (url.pathname === "/api/stop" && req.method === "POST") { agent.stop(); return res.end("{}"); }
    if (url.pathname === "/api/run" && req.method === "POST") {
      let body = ""; for await (const ch of req) body += ch;
      const { instruction } = JSON.parse(body);
      const results = await agent.run(instruction, "docs/images");
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ results, url: agent.url, log: agent.log.slice(-30) }));
    }
    res.statusCode = 404; res.end("not found");
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
server.listen(8787, async () => {
  console.log("skydive-clone UI http://127.0.0.1:8787/");
  await agent.navigate("http://127.0.0.1:8787/site/");
});
