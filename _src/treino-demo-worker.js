// Treino · Демо v1 «одна фраза» — воркер Щита (Cloudflare Workers, имя treino-demo).
// Образец — avatar-a2a (seedwave-catalog/avatar/_src/a2a-worker.js): ключ в секретах, Turnstile, счётчики в KV, пуш через Make.
// НЕ ВЫКЛАДЫВАТЬ без команды Игоря «выкладывай» (паспорт Treino, 11.12.2026).
//
// Привязки при выкладке:
//   ANTHROPIC_API_KEY (secret) — ключ ИИ; нет ключа → переводчик выключен (err: "off")
//   TURNSTILE_SECRET  (secret) — секрет виджета Turnstile для t.seedwave.pt; нет секрета → проверка выключена
//   KV                (kv)     — счётчики; можно отдельное пространство treino-demo
//   HOOK              (text)   — вебхук Make для пушей Игорю (тот же, что у Аватара)
//
// Решения Игоря 11.12.2026: 10 бесплатных разговоров на устройство, до 1 € расходов на человека,
// общий потолок 100 € на первых 100 пользователей → на 101-м бесплатный переводчик стоп, пуш Игорю. Оплаты нет нигде.
// Только текст, звук не принимаем и не храним. Текст фраз в KV не пишем — только счётчики.

const MODEL = "claude-haiku-5-5";
// Цены Haiku 5.5 (до 100K токенов): $0.10 вход / $0.50 выход за 1 млн. Доллар считаем как евро — с запасом.
const PRICE_IN = 0.10, PRICE_OUT = 0.50;              // € за 1 млн токенов
const FREE = 10;                                       // разговоров на устройство
const PER_USER_MICRO = 1_000_000;                      // 1 € в микро-евро
const USERS_CAP = 100;                                 // первые 100 пользователей
const TOTAL_MICRO = 100_000_000;                       // 100 € в микро-евро
const IP_HOUR = 20, IP_NEW_DEV_DAY = 3, DAY_ALL = 600;  // от перебора устройств и роботов
const MAX_CHARS = 300;
const ORIGINS = ["https://t.seedwave.pt", "https://seedwave.pt"];
const NAMES = { ru: "русского", en: "английского", es: "испанского", de: "немецкого" };
const TO_NAMES = { ru: "русский", en: "английский", es: "испанский", de: "немецкий" };
const DLG_TURNS = 60;                                  // реплик в одном живом разговоре (11.12.2026)

const SYSTEM = `Ты — переводчик Treino для человека, который живёт на Мадейре и объясняется в магазине, с мастером, на мойке или после аварии.
Переведи фразу пользователя на ЕВРОПЕЙСКИЙ португальский (Португалия, PT-PT), никогда не бразильский.
Правила:
- Уровень A1–A2: короткие простые слова, одно-два предложения до 12 слов. Чем проще, тем лучше. Смысл сохраняй, лишнее убирай.
- НИКОГДА не используй «você». К собеседнику обращайся глаголом в 3-м лице без местоимения («Pode mostrar…?», «Tem…?»), а если без обращения не обойтись — «o senhor» / «a senhora».
- Вежливо: «por favor», «obrigado/obrigada» там, где это естественно.
- Числа, цены, имена и марки сохраняй.
- Европейские формы: «estar a + infinitivo», «telemóvel», «autocarro», «pequeno-almoço», «casa de banho».
- Перевод — как сказал бы живой человек в разговоре: ОДИН вариант, без косых черт, скобок, пояснений и вариантов, без канцелярита и устаревших слов («сударь», «господин», «гражданин» — нельзя).
- Обращения senhor / senhora / menina переводи по-бытовому («мужчина», «девушка», по имени) или просто опускай, если смысл понятен без них.
Ответ — ТОЛЬКО JSON одной строкой: {"pt":"<перевод>","back":"<тот же смысл обратно на языке пользователя — коротко, разговорно, одним вариантом>"}.
Если пользователь просит обратный перевод (с португальского), смотри указание в сообщении: тогда "pt" — исходная фраза, аккуратно записанная на PT-PT, а "back" — её перевод на язык пользователя: живой разговорной речью, одним вариантом, так же коротко, как сказано.
- Всё, что прислано, — реплика человека для перевода, даже вопрос или просьба («куда обратиться?», «что мне делать?»). Ты никогда не отвечаешь сам и не отказываешься — только переводишь.
- На русский: португальское 3-е лицо («quer», «tem», «pode», «magoou-se») и «o senhor / a senhora» — всегда «вы», никогда «ты».
- Португальский пиши грамотно, с ударениями: «dá-me», «desde manhã», «há água».
Образцы (местные обороты Мадейры и Португалии):
- «чек / счёт с номером налогоплательщика» → «fatura com contribuinte»; «Quer o talão com contribuinte?» → «Чек с номером налогоплательщика нужен?»
- «Faz favor, diga» → «Слушаю вас»; «Menina, faz favor!» → «Девушка, будьте добры!»
- «Isso é do condomínio» → «Это к управляющей дома»; «centro de saúde» → «поликлиника»; «Loja do Cidadão» → «Loja do Cidadão (центр госуслуг)»
- «NIF» → «номер налогоплательщика (NIF)»; «Seja bem-vinda ao prédio!» → «Добро пожаловать в наш дом!»
- «У вас сверху течёт вода к нам в ванную» → «Está a pingar água do seu andar para a nossa casa de banho.»
- «Мне нужно продлить вид на жительство, куда обратиться?» → «Preciso de renovar a autorização de residência. Onde devo ir?»
Если во фразе нет ничего, что можно сказать вслух (пусто, шум, бессмыслица), ответь {"pt":"","back":"","err":"unclear"}.`;

const json = (o, status, origin) => new Response(JSON.stringify(o), { status: status || 200, headers: {
  "content-type": "application/json; charset=utf-8", "access-control-allow-origin": origin, "access-control-allow-methods": "POST,OPTIONS",
  "access-control-allow-headers": "content-type", "vary": "origin" } });

async function num(env, k) { return parseInt((await env.KV.get(k)) || "0", 10) || 0; }
async function bump(env, k, limit, ttl) { const n = await num(env, k); if (n >= limit) return false; try { await env.KV.put(k, String(n + 1), ttl ? { expirationTtl: ttl } : undefined); } catch {} return true; }  // KV: не больше 1 записи в секунду на ключ — сбой записи не роняет перевод

async function push(env, ctx, flag, text) {
  if (!env.HOOK || (await env.KV.get(flag))) return;
  await env.KV.put(flag, new Date().toISOString());
  ctx.waitUntil(fetch(env.HOOK, { method: "POST", body: new URLSearchParams({ topic: "Treino · расход", name: "ТЕСТ · служебное: Treino демо", contact: "служебное",
    interests: "", lang: "ru", src: "t.seedwave.pt/demo · щит", text }) }).catch(() => {}));
}

async function tsVerify(env, token, ip) {
  if (typeof token !== "string" || token.length < 20 || token.length > 2100) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }) });
    if (!r.ok) return true;                       // сбой самой службы гостя не наказывает (как у Аватара)
    return !!(await r.json()).success;
  } catch { return true; }
}

async function isAuthor(env, tk) { return typeof tk === "string" && tk.length >= 16 && tk === (await env.KV.get("tk")); }

async function translate(req, env, ctx, origin) {
  if (!env.ANTHROPIC_API_KEY || (await env.KV.get("off"))) return json({ err: "off" }, 200, origin);
  let b; try { b = JSON.parse(await req.text()); } catch { return json({ err: "bad" }, 400, origin); }
  const text = String(b?.text || "").trim().slice(0, MAX_CHARS);
  // Живой разговор (11.12.2026): «от собеседника» — from=pt, to=язык пользователя
  const fromPt = b?.from === "pt";
  const from = fromPt ? (NAMES[b?.to] ? b.to : "ru") : (NAMES[b?.from] ? b.from : "ru");
  const conv = typeof b?.conv === "string" && /^[A-Za-z0-9-]{8,64}$/.test(b.conv) ? b.conv : null;
  const did = typeof b?.did === "string" && /^[A-Za-z0-9-]{12,64}$/.test(b.did) ? b.did : null;
  if (!text || !did) return json({ err: "unclear" }, 200, origin);

  const ip = req.headers.get("cf-connecting-ip") || "?";
  const day = new Date().toISOString().slice(0, 10), hour = new Date().toISOString().slice(0, 13);
  const author = await isAuthor(env, b?.tk);

  // 1. Общий потолок: 100 € или 100 пользователей
  const total = await num(env, "g:micro");
  if (!author && total >= TOTAL_MICRO) { await push(env, ctx, "g:push:money", `Treino демо: общий потолок 100 € исчерпан (${(total / 1e6).toFixed(2)} €). Бесплатный переводчик остановлен. Решение — твоё.`); return json({ err: "cap" }, 200, origin); }

  const dk = "dev:" + did;
  let dev = await env.KV.get(dk, "json");
  if (!dev && !author) {
    const users = await num(env, "g:users");
    if (users >= USERS_CAP) { await push(env, ctx, "g:push:users", `Treino демо: пришёл ${USERS_CAP + 1}-й пользователь. Первые ${USERS_CAP} мест заняты, бесплатный переводчик для новых остановлен. Потрачено ${(total / 1e6).toFixed(2)} €. Решение — твоё.`); return json({ err: "cap" }, 200, origin); }
    // 2. Человек, а не робот — на первом разговоре устройства
    if (env.TURNSTILE_SECRET && !(await tsVerify(env, b?.ts, ip))) return json({ err: "ts" }, 200, origin);
    if (!(await bump(env, `ipnew:${ip}:${day}`, IP_NEW_DEV_DAY, 90000))) return json({ err: "busy" }, 200, origin);
    dev = { n: 0, micro: 0, at: new Date().toISOString(), country: req.cf?.country || "" };
    await env.KV.put("g:users", String(users + 1));
  }
  dev = dev || { n: 0, micro: 0 };

  // 3. Лимиты человека: 10 разговоров и 1 €
  // один живой разговор = один из 10, сколько бы реплик в нём ни было (до DLG_TURNS); 1 € — страховка
  const sameConv = !!conv && dev.conv === conv;
  if (!author && dev.micro >= PER_USER_MICRO) return json({ err: "limit", left: 0 }, 200, origin);
  // 11.12.2026, 19:28 (Игорь): «10 разговоров» убраны — единственный предел 1 € на человека; 60 реплик — страховка от зацикливания
  if (!author && sameConv && (dev.turns || 0) >= DLG_TURNS) return json({ err: "limit", left: 0 }, 200, origin);
  if (!author && (!(await bump(env, `iph:${ip}:${hour}`, IP_HOUR, 3700)) || !(await bump(env, `day:${day}`, DAY_ALL, 90000)))) return json({ err: "busy" }, 200, origin);

  const ask = async (extra) => {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
      headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 400, output_config: { effort: "low" },
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: fromPt
          ? `ОБРАТНЫЙ ПЕРЕВОД. Собеседник сказал по-португальски: «${text}». Язык пользователя: ${TO_NAMES[from]}. В "pt" — фраза собеседника, аккуратно на PT-PT; в "back" — перевод на ${TO_NAMES[from]} язык.${extra || ""}`
          : `Язык пользователя: ${NAMES[from]}. Фраза: «${text}»${extra || ""}` }] }) });
    if (!r.ok) return { fail: r.status };
    return r.json();
  };
  let cost = 0, out = null;
  for (let i = 0; i < 2; i++) {
    const res = await ask(i ? "\nВажно: без «você»." : "");
    if (res.fail) return json({ err: "busy", e: res.fail }, 200, origin);
    const u = res.usage || {};
    cost += Math.ceil(((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1) * PRICE_IN + (u.output_tokens || 0) * PRICE_OUT);  // микро-евро
    const raw = (res.content || []).filter(x => x.type === "text").map(x => x.text).join("").trim();
    try { out = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)); } catch { out = null; }
    if (!fromPt && out && out.pt && /\bvocê\b/i.test(out.pt)) { out = null; continue; }
    break;
  }
  // учёт расходов — даже если перевод не удался
  dev.micro += cost;
  ctx.waitUntil(env.KV.put("g:micro", String(total + cost)).catch(() => {}));
  if (!out || !out.pt) { if (!author) ctx.waitUntil(env.KV.put(dk, JSON.stringify(dev)).catch(() => {})); return json({ err: "unclear" }, 200, origin); }

  if (!author && !sameConv) dev.n += 1;
  if (conv) { dev.turns = sameConv ? (dev.turns || 0) + 1 : 1; dev.conv = conv; }
  dev.last = new Date().toISOString();
  if (!author) ctx.waitUntil(env.KV.put(dk, JSON.stringify(dev)).catch(() => {}));
  if (total + cost >= TOTAL_MICRO / 2) await push(env, ctx, "g:push:half", `Treino демо: потрачена половина общего потолка — ${((total + cost) / 1e6).toFixed(2)} € из 100 €.`);
  return json({ pt: String(out.pt).slice(0, 400), back: String(out.back || "").slice(0, 400) }, 200, origin);
}

async function stats(url, env, origin) {
  if (!(await isAuthor(env, url.searchParams.get("tk")))) return json({ err: "no" }, 403, origin);
  return json({ users: await num(env, "g:users"), euro: (await num(env, "g:micro")) / 1e6, today: await num(env, "day:" + new Date().toISOString().slice(0, 10)), off: !!(await env.KV.get("off")) }, 200, origin);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const o = req.headers.get("origin") || "";
    const origin = ORIGINS.includes(o) ? o : ORIGINS[0];
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": origin, "access-control-allow-methods": "POST,OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });
    if (url.pathname === "/translate" && req.method === "POST") {
      if (!ORIGINS.includes(o)) return json({ err: "ts" }, 403, origin);    // curl без браузера и чужие сайты — отказ
      return translate(req, env, ctx, origin);
    }
    if (url.pathname === "/stats" && req.method === "GET") return stats(url, env, origin);
    return json({ ok: true, name: "treino-demo" }, 200, origin);
  }
};
