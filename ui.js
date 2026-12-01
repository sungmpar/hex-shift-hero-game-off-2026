(() => {
  "use strict";

  const strings = {
    en: {
      left: "Left", right: "Right", flip: "Flip", wave: "Wave", score: "Score",
      hull: "Hull", best: "Best", guide: "How to play", rotate: "Rotate one lane",
      opposite: "Flip to opposite lane", objective: "Collect three seals to open the rift. Guard six lanes and reflect 10 shots from the Crown.",
      waves: ["First Light", "Crosscurrent", "The Crown"],
      ready: ["Guard the core.", "Turn to block shards. Flip to face the opposite lane.", "Play"],
      paused: ["On hold.", "Your run is paused.", "Resume"],
      lost: ["Core breached.", "Wave {wave}/{total} · {blocks} reflected · Best chain {chain}.", "Retry"],
      won: ["Rift opened.", "3/3 seals · {score} points · Best chain {chain}.", "Play again"],
      pause: "Pause", mute: "Mute sound", unmute: "Enable sound", stage: "Game",
      touch: "Tap either side of the arena to turn. Tap the middle to flip.", controls: "Shield controls", arena: "Six-lane shield arena", turnLeft: "Rotate shield left",
      turnRight: "Rotate shield right", flipLabel: "Flip shield to opposite lane", hullLabel: "{lives} hull remaining",
    },
    ko: {
      left: "왼쪽", right: "오른쪽", flip: "반전", wave: "웨이브", score: "점수",
      hull: "내구도", best: "최고 점수", guide: "게임 방법", rotate: "한 칸 회전",
      opposite: "반대편으로 반전", objective: "세 봉인을 모아 균열을 여세요. 여섯 방향을 지키고 마지막에 왕관의 공격을 10번 튕겨내세요.",
      waves: ["첫 번째 빛", "교차 파동", "왕관"],
      ready: ["코어를 지켜요.", "방패를 돌려 파편을 막으세요. 반전을 누르면 반대편을 지켜요.", "시작"],
      paused: ["잠시 멈춤", "준비되면 이어서 플레이하세요.", "계속"],
      lost: ["코어 파손", "웨이브 {wave}/{total} · 반사 {blocks}회 · 최대 연속 {chain}회", "재도전"],
      won: ["균열 개방!", "봉인 3/3 · {score}점 · 최대 연속 {chain}회", "다시 도전"],
      pause: "일시정지", mute: "소리 끄기", unmute: "소리 켜기", stage: "게임",
      touch: "경기장 양옆을 누르면 회전하고 가운데를 누르면 반전해요.", controls: "방패 조작", arena: "여섯 방향 방패 경기장", turnLeft: "방패를 왼쪽으로 한 칸 회전",
      turnRight: "방패를 오른쪽으로 한 칸 회전", flipLabel: "방패를 반대편으로 반전", hullLabel: "남은 내구도 {lives}",
    },
  };

  const byId = id => document.getElementById(id);
  const canvas = byId("arena");
  const overlay = byId("overlay");
  const mute = byId("sound");
  const pause = byId("pause");
  const locale = byId("language");
  const announcement = byId("announcement");
  let language = "en";
  try {
    if (localStorage.getItem("hex-shift-ui-language") === "ko") language = "ko";
  } catch { /* Storage can be disabled inside embedded games. */ }

  let state = {phase:"ready",score:0,lives:3,wave:1,totalWaves:3,best:0,muted:false};
  let lastAnnounced = "";
  const text = (id, value) => {
    const target = byId(id);
    if (target.textContent !== value) target.textContent = value;
  };
  function render(next) {
    if (next) state = {...state, ...next};
    const words = strings[language];
    const wave = Math.min(Math.max(state.wave || 1, 1), 3);
    const phase = state.phase;
    const score = Math.round(Number(state.score) || 0);
    const best = Math.round(Number(state.best) || 0);
    const total = state.totalWaves || 3;
    const lives = Math.max(0, Number(state.lives) || 0);
    text("wave-count", String(wave).padStart(2,"0") + " / " + String(total).padStart(2,"0"));
    text("wave-name", words.waves[wave-1]);
    text("score", String(score).padStart(5,"0"));
    text("best", String(best).padStart(5,"0"));
    document.querySelectorAll(".progress i").forEach((mark, i) => mark.classList.toggle("on", i<wave));
    document.querySelectorAll("#lives i").forEach((mark, i) => mark.classList.toggle("on", i<lives));
    byId("lives").setAttribute("aria-label", words.hullLabel.replace("{lives}", lives));
    mute.setAttribute("aria-pressed", String(Boolean(state.muted)));
    mute.setAttribute("aria-label", state.muted ? words.unmute : words.mute);
    mute.title = state.muted ? words.unmute : words.mute;
    pause.hidden = phase !== "playing";
    pause.setAttribute("aria-label", words.pause);
    pause.title = words.pause + " (P)";
    overlay.hidden = phase === "playing";
    overlay.dataset.phase = phase;
    if (words[phase]) {
      const [heading, description, action] = words[phase];
      text("overlay-heading", heading);
      text("overlay-desc", description.replace("{score}", String(score)).replace("{wave}", wave).replace("{total}", total).replace("{blocks}", state.blocked || 0).replace("{chain}", state.longest || 0));
      text("action-label", action);
    }
    const signature = language + "/" + phase + "/" + wave;
    if (signature !== lastAnnounced) {
      announcement.textContent = words[phase]?.[0] || (words.wave + " " + wave + " · " + words.waves[wave-1]);
      lastAnnounced = signature;
    }
  }
  function localize() {
    const words = strings[language];
    document.documentElement.lang = language;
    const other = language === "en" ? "ko" : "en";
    locale.lang = other;
    locale.querySelector(".lang-long").textContent = other === "ko" ? "한국어" : "English";
    locale.querySelector(".lang-short").textContent = other.toUpperCase();
    locale.setAttribute("aria-label",other === "ko" ? "한국어로 전환" : "Switch to English");
    document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = words[el.dataset.i18n]; });
    canvas.setAttribute("aria-label", words.arena);
    document.querySelector(".stage").setAttribute("aria-label", words.stage);
    document.querySelector(".controls").setAttribute("aria-label", words.controls);
    byId("left").setAttribute("aria-label", words.turnLeft);
    byId("right").setAttribute("aria-label", words.turnRight);
    byId("flip").setAttribute("aria-label", words.flipLabel);
    render();
  }
  function action() {
    switch (state.phase) {
      case "ready": window.HexShift?.start(); break;
      case "lost":
      case "won": window.HexShift?.retry(); break;
      case "paused": window.HexShift?.pause(); break;
      default: return;
    }
    canvas.focus({preventScroll:true});
  }
  window.addEventListener("hexshift:state", event => render(event.detail));
  byId("action").addEventListener("click", action);
  pause.addEventListener("click", () => {
    window.HexShift?.pause();
    if (state.phase === "paused") byId("action").focus({preventScroll:true});
  });
  mute.addEventListener("click", () => window.HexShift?.mute());
  locale.addEventListener("click", () => {
    language = language === "en" ? "ko" : "en";
    try { localStorage.setItem("hex-shift-ui-language", language); } catch {}
    localize();
  });
  // Native click activation also works for keyboard-only and assistive input.
  for (const [id, move] of [["left", () => window.HexShift?.turn(-1)], ["flip", () => window.HexShift?.shift()], ["right", () => window.HexShift?.turn(1)]]) {
    byId(id).addEventListener("click", () => {
      if (state.phase !== "playing") return;
      move();
      canvas.focus({preventScroll:true});
    });
  }
  document.addEventListener("keydown", event => {
    if (event.repeat || event.defaultPrevented || event.key !== "Enter") return;
    if (event.target === canvas || event.target.closest?.("button,input,textarea,select,a")) return;
    if (state.phase !== "playing") {
      event.preventDefault();
      action();
    }
  });
  localize();
  render(window.HexShift?.snapshot());
})();
