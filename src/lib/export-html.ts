import type { FullQuizBundle } from '@/types/quiz';

function escapeJsonForScriptTag(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates and downloads a single self-contained offline HTML quiz file
 * with embedded diagrams, +4/-1 scoring, timer, CBT palette, NCERT & Hinglish explanations,
 * and live scorecard that works 100% offline in any phone/laptop browser.
 */
export function downloadOfflineHtmlQuiz(bundle: FullQuizBundle): void {
  const safeTitle = escapeHtml(bundle.meta.title);
  const payloadJson = escapeJsonForScriptTag({
    title: bundle.meta.title,
    subject: bundle.meta.subject,
    questions: bundle.questions.map((q) => ({
      qNum: q.qNum,
      topic: q.topic,
      year: q.year || '',
      code: q.code || '',
      question: q.question,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation || '',
      hinglishExplanation: q.hinglishExplanation || '',
      memoryTrick: q.memoryTrick || '',
      imageDataUri: q.imageDataUri || '',
    })),
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle} — Offline NEET Quiz</title>
<style>
  :root {
    --bg:#F8FAFC;--surface:#FFFFFF;--border:#E2E8F0;--ink:#0F172A;--muted:#475569;
    --accent:#059669;--ok-bg:#ECFDF5;--ok-b:#059669;--ok-t:#065F46;
    --bad-bg:#FFF1F2;--bad-b:#E11D48;--bad-t:#9F1239;--amber-bg:#FFFBEB;--amber-t:#B45309;
  }
  .dark {
    --bg:#0B0F17;--surface:#111827;--border:#1F2937;--ink:#F8FAFC;--muted:#94A3B8;
    --accent:#10B981;--ok-bg:#064E3B;--ok-b:#34D399;--ok-t:#A7F3D0;
    --bad-bg:#4C0519;--bad-b:#FB7185;--bad-t:#FECDD3;--amber-bg:#451A03;--amber-t:#FBBF24;
  }
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,system-ui,sans-serif;line-height:1.55}
  header{position:sticky;top:0;z-index:10;background:var(--surface);border-bottom:1px solid var(--border);padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .brand{font-weight:700;font-size:15px}.brand span{color:var(--accent)}
  .row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .btn{border:1px solid var(--border);background:var(--surface);color:var(--ink);padding:7px 12px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer}
  .btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
  .pill{font-family:ui-monospace,monospace;font-size:12px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg)}
  main{max-width:860px;margin:20px auto;padding:0 14px 40px}
  .card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:22px}
  .badge{font-size:11px;font-weight:600;padding:3px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg)}
  .badge-topic{color:var(--accent);border-color:rgba(5,150,105,.3);background:var(--ok-bg)}
  .badge-pyq{color:var(--amber-t);background:var(--amber-bg);border-color:rgba(217,119,6,.35)}
  .stem{font-size:16px;font-weight:500;margin:14px 0 18px;white-space:pre-line}
  .diagram{max-width:100%;max-height:320px;display:block;margin:12px auto 18px;background:#fff;padding:8px;border-radius:10px;border:1px solid var(--border)}
  .opts{display:grid;gap:10px;grid-template-columns:1fr}
  @media(min-width:640px){.opts{grid-template-columns:1fr 1fr}}
  .opt{display:flex;gap:10px;align-items:flex-start;text-align:left;padding:12px 14px;border-radius:12px;border:1px solid var(--border);background:var(--bg);color:var(--ink);font-size:14px;cursor:pointer}
  .opt .num{width:26px;height:26px;flex:0 0 26px;border-radius:7px;border:1px solid var(--border);display:grid;place-items:center;font-family:ui-monospace,monospace;font-weight:700;font-size:12px;background:var(--surface)}
  .opt.correct{background:var(--ok-bg);border-color:var(--ok-b);color:var(--ok-t)}
  .opt.correct .num{background:var(--accent);color:#fff;border-color:var(--accent)}
  .opt.wrong{background:var(--bad-bg);border-color:var(--bad-b);color:var(--bad-t)}
  .opt.wrong .num{background:#E11D48;color:#fff;border-color:#E11D48}
  .exp{margin-top:16px;padding:14px;border-radius:12px;border:1px solid rgba(5,150,105,.3);background:var(--ok-bg);font-size:14px}
  .hinglish{margin-top:10px;padding:12px;border-radius:12px;border:1px solid rgba(217,119,6,.35);background:var(--amber-bg);color:var(--ink);font-size:14px}
  .nav{display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:10px}
  .palette{position:fixed;inset:0;background:rgba(0,0,0,.45);display:none;justify-content:flex-end;z-index:30}
  .palette.open{display:flex}
  .drawer{width:300px;max-width:90vw;background:var(--surface);height:100%;padding:16px;overflow-y:auto;border-left:1px solid var(--border)}
  .grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:14px}
  .cell{height:38px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--ink);font-family:ui-monospace,monospace;font-weight:700;cursor:pointer}
  .cell.ok{background:var(--ok-bg);border-color:var(--ok-b);color:var(--ok-t)}
  .cell.bad{background:var(--bad-bg);border-color:var(--bad-b);color:var(--bad-t)}
  .cell.cur{outline:2px solid var(--accent);outline-offset:2px}
  .score-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:16px 0}
  @media(min-width:640px){.score-grid{grid-template-columns:repeat(4,1fr)}}
  .kpi{border:1px solid var(--border);background:var(--bg);border-radius:12px;padding:12px;text-align:center}
  .kpi b{display:block;font-family:ui-monospace,monospace;font-size:22px;margin-top:4px}
</style>
</head>
<body>
<header>
  <div class="brand">NEETSlide <span>Offline</span></div>
  <div class="row">
    <span class="pill" id="timer">00:00</span>
    <span class="pill" id="scorePill">0 / 0</span>
    <button class="btn" onclick="togglePalette()">Palette</button>
    <button class="btn" onclick="document.documentElement.classList.toggle('dark')">Theme</button>
    <button class="btn btn-primary" onclick="showScorecard()">Scorecard</button>
  </div>
</header>
<main id="app"></main>
<div class="palette" id="palette" onclick="if(event.target===this)togglePalette()">
  <div class="drawer">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <b>CBT Palette</b>
      <button class="btn" onclick="togglePalette()">Close</button>
    </div>
    <div class="grid" id="paletteGrid"></div>
  </div>
</div>
<script id="quiz-data" type="application/json">${payloadJson}</script>
<script>
const DATA = JSON.parse(document.getElementById('quiz-data').textContent);
let idx = 0, answers = {}, showExp = false, sec = 0, view = 'quiz';
setInterval(() => { sec++; const m = String(Math.floor(sec/60)).padStart(2,'0'), s = String(sec%60).padStart(2,'0'); document.getElementById('timer').textContent = m+':'+s; }, 1000);
function calc() {
  let att=0, ok=0, bad=0;
  DATA.questions.forEach((q,i)=>{ const a=answers[i]; if(!a)return; att++; if(a===q.answer)ok++; else bad++; });
  return {att, ok, bad, score: ok*4 - bad, max: DATA.questions.length*4};
}
function esc(t){ return String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function togglePalette(){ const el=document.getElementById('palette'); el.classList.toggle('open'); if(el.classList.contains('open')) renderPalette(); }
function renderPalette(){
  const g=document.getElementById('paletteGrid');
  g.innerHTML = DATA.questions.map((q,i)=>{
    const a=answers[i]; const cls = a ? (a===q.answer?'ok':'bad') : '';
    return '<button class="cell '+cls+(i===idx?' cur':'')+'" onclick="idx='+i+';view=\\'quiz\\';showExp=false;togglePalette();render()">'+q.qNum+'</button>';
  }).join('');
}
function pick(opt){
  if(answers[idx]) return;
  answers[idx]=opt;
  render();
}
function showScorecard(){ view='score'; render(); }
function resetAll(){ answers={}; idx=0; sec=0; showExp=false; view='quiz'; render(); }
function render(){
  const st = calc();
  document.getElementById('scorePill').textContent = st.score + ' / ' + st.max;
  const app = document.getElementById('app');
  if(view==='score'){
    const acc = st.att ? Math.round((st.ok/st.att)*100) : 0;
    app.innerHTML = '<div class="card"><h2 style="margin:0 0 6px">'+esc(DATA.title)+' — Scorecard</h2><p style="margin:0;color:var(--muted);font-size:13px">Official NEET +4 / -1 Offline Summary</p>'
      +'<div class="score-grid">'
      +'<div class="kpi">Score<b>'+st.score+'/'+st.max+'</b></div>'
      +'<div class="kpi" style="color:var(--ok-t)">Correct (+4)<b>'+st.ok+'</b></div>'
      +'<div class="kpi" style="color:var(--bad-t)">Wrong (-1)<b>'+st.bad+'</b></div>'
      +'<div class="kpi">Accuracy<b>'+acc+'%</b></div>'
      +'</div>'
      +'<div class="row"><button class="btn btn-primary" onclick="view=\\'quiz\\';render()">Back to Quiz</button><button class="btn" onclick="resetAll()">Reset All</button></div></div>';
    return;
  }
  const q = DATA.questions[idx];
  const picked = answers[idx];
  const optsHtml = q.options.map((o,i)=>{
    const n=i+1; let cls='';
    if(picked){ if(n===q.answer)cls='correct'; else if(n===picked)cls='wrong'; }
    return '<button class="opt '+cls+'" '+(picked?'disabled':'')+' onclick="pick('+n+')"><span class="num">'+n+'</span><span>'+esc(o)+'</span></button>';
  }).join('');
  app.innerHTML = '<div class="card">'
    +'<div class="row"><span class="badge">Slide '+(idx+1)+' / '+DATA.questions.length+'</span>'
    +'<span class="badge badge-topic">'+esc(q.topic)+'</span>'
    +(q.year?'<span class="badge badge-pyq">'+esc(q.year)+'</span>':'')+'</div>'
    +'<div class="stem"><b>Q'+q.qNum+'.</b> '+esc(q.question)+'</div>'
    +(q.imageDataUri?'<img class="diagram" src="'+q.imageDataUri+'" alt="Diagram"/>':'')
    +'<div class="opts">'+optsHtml+'</div>'
    +'<div style="margin-top:16px"><button class="btn" onclick="showExp=!showExp;render()">'+(showExp?'Hide Explanation':'Show Answer Key & Explanation')+'</button></div>'
    +(showExp?'<div class="exp"><b>Official Answer: Option ('+q.answer+')</b><div style="margin-top:6px">'+esc(q.explanation||'No explanation.')+'</div>'
      +(q.hinglishExplanation?'<div class="hinglish"><b>Hinglish + Trick:</b> '+esc(q.hinglishExplanation)+(q.memoryTrick?'<div style="margin-top:6px"><b>Trick:</b> '+esc(q.memoryTrick)+'</div>':'')+'</div>':'')+'</div>':'')
    +'</div>'
    +'<div class="nav"><button class="btn" '+(idx===0?'disabled':'')+' onclick="idx--;showExp=false;render()">← Previous</button>'
    +'<button class="btn btn-primary" onclick="'+(idx<DATA.questions.length-1?'idx++;showExp=false;render()':'showScorecard()')+'">'+(idx<DATA.questions.length-1?'Next Slide →':'Finish & Scorecard')+'</button></div>';
}
document.addEventListener('keydown', e=>{
  if(view!=='quiz')return;
  if(e.key==='ArrowRight'&&idx<DATA.questions.length-1){idx++;showExp=false;render();}
  if(e.key==='ArrowLeft'&&idx>0){idx--;showExp=false;render();}
  if(['1','2','3','4'].includes(e.key))pick(Number(e.key));
  if(e.key.toLowerCase()==='h'){showExp=!showExp;render();}
});
render();
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = bundle.meta.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  a.href = url;
  a.download = `${slug || 'neet-quiz'}-offline.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
