/* Accent Battle — концепт growth-фичи для Oki.
 * Что настоящее: распознавание речи (Web Speech API), оценка по словам,
 * поиск проблемных звуков, карточка для сторис, ссылка-вызов с результатом друга.
 * Что замокано: лидерборд друзей (статичные данные), оценка идёт по распознаванию,
 * а не по отдельной фонетической модели.
 */

/* ---------- Данные ---------- */

const PHRASES = [
  { text: "I think this weather is better than yesterday", level: "лёгкая · TH" },
  { text: "Three free throws through the window", level: "средняя · TH / R" },
  { text: "Which witch wished for the very worst wish", level: "сложная · W / V" },
  { text: "Red lorry, yellow lorry, rolling really well", level: "босс · R / L" },
];

// Проблемные звуки: шаблон в слове → подсказка
const SOUNDS = [
  { id: "th", test: (w) => w.includes("th"), name: "TH", tip: "Кончик языка между зубами, мягко выдыхай. Не «с» и не «ф»: <i>think</i>, а не «синк»." },
  { id: "w", test: (w) => w.startsWith("w") || w.startsWith("wh"), name: "W", tip: "Губы трубочкой, как будто говоришь «у», и сразу в гласную. Не «в»: <i>wish</i>, а не «виш»." },
  { id: "v", test: (w) => w.includes("v"), name: "V", tip: "Верхние зубы касаются нижней губы, голос звучит. <i>Very</i> — с вибрацией." },
  { id: "r", test: (w) => w.includes("r"), name: "R", tip: "Английский R не рычит: язык не касается нёба, чуть загнут назад. <i>Red</i> — мягко." },
  { id: "l", test: (w) => w.includes("l"), name: "L", tip: "Кончик языка упирается за верхние зубы. В конце слов L «тёмный»: <i>well</i>." },
  { id: "ng", test: (w) => w.endsWith("ng"), name: "NG", tip: "Не договаривай «г» в конце: <i>rolling</i> заканчивается носовым звуком." },
];

const RANKS = [
  { min: 90, title: "Звучишь как носитель 🔥" },
  { min: 75, title: "Почти лондонец 🇬🇧" },
  { min: 55, title: "Турист с хорошим акцентом ✈️" },
  { min: 35, title: "Акцент узнаётся за версту 😅" },
  { min: 0, title: "Время тренироваться 💪" },
];

// Мок: друзья на этой неделе
const MOCK_FRIENDS = [
  { name: "Алихан", score: 88 },
  { name: "Аружан", score: 79 },
  { name: "Дамир", score: 71 },
  { name: "Мадина", score: 64 },
];

/* ---------- Оценка (чистые функции) ---------- */

function normalize(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(s) {
  const n = normalize(s);
  return n ? n.split(" ") : [];
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length);
  return 1 - levenshtein(a, b) / max;
}

// Выравнивание слов: максимизируем сумму сходства, пропуски стоят 0.
function align(target, heard) {
  const n = target.length, m = heard.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sim = similarity(target[i - 1], heard[j - 1]);
      dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1] + (sim >= 0.34 ? sim : 0));
    }
  }
  // восстановление пары для каждого слова цели
  const sims = new Array(n).fill(0);
  const heardFor = new Array(n).fill(null);
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const sim = similarity(target[i - 1], heard[j - 1]);
    const diag = dp[i - 1][j - 1] + (sim >= 0.34 ? sim : 0);
    if (sim >= 0.34 && Math.abs(dp[i][j] - diag) < 1e-9) {
      sims[i - 1] = sim;
      heardFor[i - 1] = heard[j - 1];
      i--; j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return { sims, heardFor };
}

function scoreAttempt(targetText, heardText, confidence) {
  const target = words(targetText);
  const heard = words(heardText);
  const { sims, heardFor } = align(target, heard);

  const wordResults = target.map((w, k) => ({
    word: w,
    heard: heardFor[k],
    sim: sims[k],
    status: sims[k] >= 0.85 ? "ok" : sims[k] >= 0.5 ? "close" : "miss",
  }));

  // квадрат сходства: «почти» стоит заметно меньше, чем «чисто» — так игра честнее
  const avg = sims.reduce((a, b) => a + b * b, 0) / (target.length || 1);
  // лишние слова немного штрафуют
  const extra = Math.max(0, heard.length - target.length);
  let raw = Math.max(0, avg - extra * 0.03);
  // уверенность распознавателя (Chrome отдаёт 0..1, Safari часто 0) немного двигает оценку
  if (confidence && confidence > 0) raw = raw * (0.85 + 0.15 * confidence);
  const score = Math.max(0, Math.min(100, Math.round(raw * 100)));

  // проблемные звуки — в словах, сказанных не чисто
  const counts = {};
  wordResults.forEach((r) => {
    if (r.status === "ok") return;
    SOUNDS.forEach((s) => {
      if (s.test(r.word)) counts[s.id] = (counts[s.id] || 0) + 1;
    });
  });
  const worstId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const trouble = SOUNDS.find((s) => s.id === worstId) || null;

  return { score, wordResults, trouble };
}

function rankFor(score) {
  return RANKS.find((r) => score >= r.min).title;
}

/* ---------- Ссылка-вызов ---------- */

function encodeChallenge(obj) {
  const json = JSON.stringify(obj);
  return btoa(unescape(encodeURIComponent(json))).replace(/=+$/, "");
}

function decodeChallenge(str) {
  try {
    const json = decodeURIComponent(escape(atob(str)));
    const o = JSON.parse(json);
    if (typeof o.s === "number" && typeof o.p === "number" && PHRASES[o.p]) return o;
  } catch (e) { /* битая ссылка — игнорируем */ }
  return null;
}

// Экспорт для тестов в Node
if (typeof module !== "undefined" && module.exports) {
  module.exports = { scoreAttempt, align, similarity, words, encodeChallenge, decodeChallenge, rankFor, PHRASES };
}

/* ---------- Интерфейс ---------- */

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const state = { phrase: 0, challenge: null, result: null, listening: false };

  function show(name) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    $("screen-" + name).classList.add("active");
    window.scrollTo(0, 0);
  }
  document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => show(b.dataset.go)));

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // список фраз
  function renderPhrases() {
    const list = $("phrase-list");
    list.innerHTML = "";
    PHRASES.forEach((p, i) => {
      const b = document.createElement("button");
      b.className = "phrase" + (i === state.phrase ? " selected" : "");
      b.innerHTML = `<span>${escapeHtml(p.text)}</span><span class="lvl">${p.level}</span>`;
      b.onclick = () => { state.phrase = i; renderPhrases(); };
      list.appendChild(b);
    });
  }

  // вызов по ссылке
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get("c")) {
    const c = decodeChallenge(hash.get("c"));
    if (c) {
      state.challenge = c;
      state.phrase = c.p;
      const who = escapeHtml(c.n || "Друг");
      $("challenge-banner").innerHTML = `⚔️ ${who} набрал(а) <b>${c.s}/100</b> на фразе «${escapeHtml(PHRASES[c.p].text)}». Побьёшь?`;
      $("challenge-banner").classList.remove("hidden");
      $("btn-go").textContent = "Принять вызов 🎤";
    }
  }
  renderPhrases();

  $("btn-go").onclick = () => {
    $("target-phrase").textContent = PHRASES[state.phrase].text;
    $("live-transcript").textContent = "";
    $("mic-hint").textContent = "Нажми и говори";
    show("record");
  };

  /* --- распознавание речи --- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;

  if (!SR) {
    $("fallback").classList.remove("hidden");
    $("btn-mic").classList.add("hidden");
    $("mic-hint").classList.add("hidden");
  }

  function startListening() {
    rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.continuous = false;

    let finalText = "", finalConf = 0, alternatives = [];

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          alternatives = Array.from(r).map((a) => ({ t: a.transcript, c: a.confidence }));
          finalText += r[0].transcript + " ";
          finalConf = r[0].confidence;
        } else {
          interim += r[0].transcript;
        }
      }
      $("live-transcript").textContent = (finalText + interim).trim();
    };

    rec.onerror = (e) => {
      state.listening = false;
      $("btn-mic").classList.remove("listening");
      const msg = {
        "not-allowed": "Разреши доступ к микрофону и попробуй снова",
        "no-speech": "Ничего не услышал — попробуй ещё раз",
      }[e.error] || "Ошибка распознавания: " + e.error;
      $("mic-hint").textContent = msg;
    };

    rec.onend = () => {
      state.listening = false;
      $("btn-mic").classList.remove("listening");
      if (!finalText.trim()) return;
      // берём вариант распознавания, ближайший к фразе (честно: лучший из того, что реально услышали)
      const target = PHRASES[state.phrase].text;
      let best = scoreAttempt(target, finalText, finalConf);
      alternatives.forEach((a) => {
        const r = scoreAttempt(target, a.t, a.c);
        if (r.score > best.score) best = r;
      });
      showResult(best);
    };

    rec.start();
    state.listening = true;
    $("btn-mic").classList.add("listening");
    $("mic-hint").textContent = "Слушаю… нажми ещё раз, чтобы закончить";
  }

  $("btn-mic").onclick = () => {
    if (!SR) return;
    if (state.listening && rec) { rec.stop(); return; }
    startListening();
  };

  $("btn-fallback").onclick = () => {
    const t = $("fallback-input").value.trim();
    if (!t) return;
    showResult(scoreAttempt(PHRASES[state.phrase].text, t, 0));
  };

  /* --- результат --- */
  function showResult(res) {
    state.result = res;
    show("result");

    // анимация кольца и счёта
    const circ = 2 * Math.PI * 52;
    const fg = $("ring-fg");
    fg.style.strokeDasharray = circ;
    fg.style.strokeDashoffset = circ;
    fg.style.stroke = res.score >= 75 ? "var(--ok)" : res.score >= 50 ? "var(--close)" : "var(--miss)";
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fg.style.strokeDashoffset = circ * (1 - res.score / 100);
    }));
    let n = 0;
    const step = Math.max(1, Math.round(res.score / 40));
    const timer = setInterval(() => {
      n = Math.min(res.score, n + step);
      $("score").textContent = n;
      if (n >= res.score) clearInterval(timer);
    }, 25);

    $("rank").textContent = rankFor(res.score);

    $("word-map").innerHTML = res.wordResults
      .map((r) => `<span class="w ${r.status}" title="${r.heard ? "услышал: " + escapeHtml(r.heard) : "не услышал"}">${escapeHtml(r.word)}</span>`)
      .join(" ");

    const allMissed = res.wordResults.every((r) => r.status === "miss");
    $("tip").innerHTML = allMissed
      ? `Похоже, я не расслышал фразу. Говори ближе к микрофону и чуть медленнее.`
      : res.trouble
      ?`Твой звук-враг: <b>${res.trouble.name}</b><br>${res.trouble.tip}`
      : `Ни одного проблемного звука. <b>Чисто!</b> Попробуй фразу посложнее.`;

    // против друга
    const v = $("versus");
    v.className = "versus hidden";
    if (state.challenge && state.challenge.p === state.phrase) {
      const diff = res.score - state.challenge.s;
      const who = escapeHtml(state.challenge.n || "друга");
      v.classList.remove("hidden");
      if (diff > 0) { v.classList.add("win"); v.innerHTML = `🏆 Ты обошёл(ла) ${who} на ${diff} очк.! Отправь ответный вызов.`; }
      else if (diff === 0) { v.innerHTML = `🤝 Ничья с ${who}. Ещё попытка?`; }
      else { v.classList.add("lose"); v.innerHTML = `${who} впереди на ${-diff} очк. Ещё попытка?`; }
    }

    renderBoard(res.score);
    $("share-status").textContent = "";
  }

  function renderBoard(myScore) {
    const name = $("name-input").value.trim() || "Ты";
    const rows = MOCK_FRIENDS.map((f) => ({ ...f }));
    if (state.challenge) rows.push({ name: state.challenge.n || "Друг", score: state.challenge.s });
    rows.push({ name, score: myScore, me: true });
    rows.sort((a, b) => b.score - a.score);
    $("leaderboard").innerHTML = rows
      .map((r, i) => `<li class="${r.me ? "me" : ""}"><span>${i + 1}. ${escapeHtml(r.name)}</span><span>${r.score}</span></li>`)
      .join("");
  }
  $("name-input").addEventListener("input", () => state.result && renderBoard(state.result.score));

  $("btn-retry").onclick = () => $("btn-go").onclick();

  /* --- вызов другу --- */
  function challengeUrl() {
    const n = $("name-input").value.trim() || "Друг";
    const code = encodeChallenge({ n, s: state.result.score, p: state.phrase });
    return `${location.origin}${location.pathname}#c=${code}`;
  }

  $("btn-share").onclick = async () => {
    if (!state.result) return;
    const url = challengeUrl();
    const text = `Мой акцент — ${state.result.score}/100 на «${PHRASES[state.phrase].text}». Побьёшь? ⚔️`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Accent Battle", text, url });
        $("share-status").textContent = "Вызов отправлен 🔥";
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        $("share-status").textContent = "Ссылка скопирована — отправь другу";
      }
    } catch (e) {
      if (e && e.name !== "AbortError") $("share-status").textContent = url;
    }
  };

  /* --- карточка для сторис --- */
  function drawCard() {
    const c = $("card-canvas");
    const g = c.getContext("2d");
    const W = c.width, H = c.height;
    const res = state.result;

    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#2b1d5c");
    bg.addColorStop(1, "#120d24");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    g.textAlign = "center";
    g.fillStyle = "#a99fd0";
    g.font = "600 48px -apple-system, Segoe UI, Roboto, Arial";
    g.fillText("ACCENT BATTLE", W / 2, 260);

    // кольцо
    const cx = W / 2, cy = 720, r = 300;
    g.lineWidth = 40;
    g.strokeStyle = "#2f2457";
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    const grad = g.createLinearGradient(cx - r, cy, cx + r, cy);
    grad.addColorStop(0, "#ff6a88"); grad.addColorStop(1, "#ffb13b");
    g.strokeStyle = grad;
    g.lineCap = "round";
    g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (res.score / 100)); g.stroke();

    g.fillStyle = "#f4f1ff";
    g.font = "800 260px -apple-system, Segoe UI, Roboto, Arial";
    g.fillText(String(res.score), cx, cy + 90);

    g.font = "700 64px -apple-system, Segoe UI, Roboto, Arial";
    g.fillText(rankFor(res.score), W / 2, 1160);

    // фраза с переносом
    g.font = "italic 52px -apple-system, Segoe UI, Roboto, Arial";
    g.fillStyle = "#cfc6f5";
    wrap(g, `«${PHRASES[state.phrase].text}»`, W / 2, 1300, 880, 70);

    if (res.trouble) {
      g.font = "600 50px -apple-system, Segoe UI, Roboto, Arial";
      g.fillStyle = "#ffb13b";
      g.fillText(`Мой звук-враг: ${res.trouble.name}`, W / 2, 1530);
    }

    g.fillStyle = "#f4f1ff";
    g.font = "800 72px -apple-system, Segoe UI, Roboto, Arial";
    g.fillText("Побьёшь? ⚔️", W / 2, 1700);
    g.fillStyle = "#a99fd0";
    g.font = "500 40px -apple-system, Segoe UI, Roboto, Arial";
    g.fillText(location.host || "accent battle", W / 2, 1790);
    return c;
  }

  function wrap(g, text, x, y, maxW, lh) {
    const ws = text.split(" ");
    let line = "";
    for (const w of ws) {
      const test = line ? line + " " + w : w;
      if (g.measureText(test).width > maxW && line) {
        g.fillText(line, x, y); line = w; y += lh;
      } else line = test;
    }
    g.fillText(line, x, y);
  }

  $("btn-card").onclick = () => {
    if (!state.result) return;
    const c = drawCard();
    c.toBlob(async (blob) => {
      const file = new File([blob], "accent-battle.png", { type: "image/png" });
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "Accent Battle" });
          return;
        }
      } catch (e) { if (e && e.name === "AbortError") return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "accent-battle.png";
      a.click();
      $("share-status").textContent = "Карточка сохранена — выкладывай в сторис";
    }, "image/png");
  };
}
