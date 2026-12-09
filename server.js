const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const multer = require("multer");
const unzipper = require("unzipper");
const { Server } = require("socket.io");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const http = require("http");

const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.HOSTING_PASSWORD;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const BOT_DIR = path.join(DATA_DIR, "bot");
const MAX_UPLOAD = 100 * 1024 * 1024;

if (!PASSWORD) {
  console.error("Set HOSTING_PASSWORD in your hosting environment before starting.");
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);
const io = new Server(server);
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || require("crypto").randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 12 * 60 * 60 * 1000 }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);

const INDEX_HTML = "<!doctype html>\n<html lang=\"ru\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>TFP WhatsApp Hosting</title>\n<style>\n*{box-sizing:border-box}body{margin:0;background:#0b1020;color:#eef2ff;font:15px system-ui,Arial;min-height:100vh}\n.wrap{max-width:760px;margin:auto;padding:28px 16px}.brand{font-size:25px;font-weight:800;letter-spacing:.3px}.sub{color:#9ca9c8;margin:5px 0 22px}\n.card{background:#141c32;border:1px solid #263451;border-radius:18px;padding:18px;margin:14px 0}\nh2{font-size:17px;margin:0 0 14px}.muted{color:#9ca9c8;font-size:13px;line-height:1.5}\ninput,button{font:inherit;border-radius:11px;padding:12px;border:1px solid #344563}\ninput{width:100%;background:#0c1428;color:white;margin:7px 0 12px}\nbutton{background:#7c5cff;color:white;border:0;font-weight:700;cursor:pointer;margin:5px 5px 5px 0}\nbutton.secondary{background:#263451}button.danger{background:#b83b55}button:disabled{opacity:.45}\n.status{display:inline-block;padding:6px 10px;border-radius:30px;background:#263451;font-size:13px}\n#logs{height:260px;overflow:auto;background:#080d19;border-radius:12px;padding:12px;font:12px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere;color:#c6d4f5}\n.notice{background:#302817;border:1px solid #66512a;padding:12px;border-radius:12px;color:#f5d99b;font-size:13px;line-height:1.5}\n.hidden{display:none}.file{padding:12px;border:1px dashed #465777;border-radius:12px;margin:8px 0}\n</style>\n</head>\n<body><main class=\"wrap\">\n<div class=\"brand\">⚡ TFP WhatsApp Hosting</div><div class=\"sub\">Загружай, запускай и управляй своими WhatsApp-ботами.</div>\n<section id=\"login\" class=\"card\"><h2>Вход в панель</h2><input id=\"password\" type=\"password\" placeholder=\"Пароль панели\"><button onclick=\"login()\">Войти</button><div id=\"loginError\" class=\"muted\"></div></section>\n<div id=\"panel\" class=\"hidden\">\n<div class=\"card\"><h2>Статус бота</h2><span class=\"status\" id=\"status\">Остановлен</span>\n<div style=\"margin-top:12px\"><button onclick=\"startBot()\">▶ Запустить</button><button class=\"secondary\" onclick=\"restartBot()\">↻ Перезапустить</button><button class=\"danger\" onclick=\"stopBot()\">■ Остановить</button><button class=\"secondary\" onclick=\"logout()\">Выйти</button></div></div>\n<div class=\"card\"><h2>Загрузить бота</h2><div class=\"muted\">Можно загрузить ZIP целиком или выбрать файлы проекта отдельно. В проекте обязательно должен быть package.json.</div>\n<form id=\"uploadForm\">\n<label class=\"file\">📦 ZIP-архив<input type=\"file\" name=\"zip\" id=\"zip\" accept=\".zip\"></label>\n<div class=\"muted\" style=\"text-align:center\">или</div>\n<label class=\"file\">📄 Файлы проекта<input type=\"file\" name=\"files\" id=\"files\" multiple></label>\n<button type=\"submit\">Загрузить файлы</button>\n</form><div id=\"uploadMsg\" class=\"muted\"></div></div>\n<div class=\"card\"><h2>Консоль и подключение</h2><div class=\"muted\" style=\"margin-bottom:10px\">QR-код или pairing code появится здесь, только если сам бот выводит его в консоль.</div><div id=\"logs\">Ожидание логов...</div><button class=\"secondary\" onclick=\"clearLogs()\">Очистить экран</button></div>\n<div class=\"notice\">Загружай только свои файлы и доверенные проекты: загруженный Node.js-код выполняется на сервере. Для сохранения WhatsApp-сессии после перезапуска Render нужен постоянный диск (Persistent Disk) или другое постоянное хранилище.</div>\n</div></main>\n<script src=\"/socket.io/socket.io.js\"></script>\n<script>\nconst $=id=>document.getElementById(id);let socket;\nasync function api(url,opts={}){const r=await fetch(url,{...opts,headers:{...(opts.body instanceof FormData?{}:{'Content-Type':'application/json'}),...(opts.headers||{})}});let d={};try{d=await r.json()}catch{}if(!r.ok)throw Error(d.error||'Ошибка запроса');return d}\nfunction showPanel(){ $('login').classList.add('hidden');$('panel').classList.remove('hidden');connect();loadState()}\nfunction connect(){if(socket)socket.disconnect();socket=io();socket.on('history',a=>{$('logs').textContent=a.join('\\n')||'Логов пока нет';scrollLogs()});socket.on('log',l=>addLog(l));socket.on('status',s=>setStatus(s));}\nasync function login(){try{await api('/api/login',{method:'POST',body:JSON.stringify({password:$('password').value})});$('loginError').textContent='';showPanel()}catch(e){$('loginError').textContent=e.message}}\nasync function loadState(){try{const d=await api('/api/state');setStatus(d.status);$('logs').textContent=d.logs.join('\\n')||'Логов пока нет'}catch{ $('panel').classList.add('hidden');$('login').classList.remove('hidden')}}\nfunction setStatus(s){const names={stopped:'Остановлен',installing:'Установка зависимостей…',running:'Работает',error:'Ошибка'};$('status').textContent=names[s]||s}\nfunction addLog(l){$('logs').textContent+='\\n'+l;scrollLogs()}\nfunction scrollLogs(){$('logs').scrollTop=$('logs').scrollHeight}\nfunction clearLogs(){$('logs').textContent=''}\n$('uploadForm').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData();if($('zip').files[0])fd.append('zip',$('zip').files[0]);else for(const f of $('files').files)fd.append('files',f,f.webkitRelativePath||f.name);try{await api('/api/upload',{method:'POST',body:fd});$('uploadMsg').textContent='Файлы загружены. Теперь нажми «Запустить».'}catch(e){$('uploadMsg').textContent=e.message}});\nasync function startBot(){try{await api('/api/start',{method:'POST',body:'{}'})}catch(e){addLog('Ошибка: '+e.message)}}\nasync function stopBot(){try{await api('/api/stop',{method:'POST',body:'{}'})}catch(e){addLog(e.message)}}\nasync function restartBot(){try{await api('/api/restart',{method:'POST',body:'{}'})}catch(e){addLog(e.message)}}\nasync function logout(){try{await api('/api/logout',{method:'POST',body:'{}'})}finally{if(socket)socket.disconnect();$('panel').classList.add('hidden');$('login').classList.remove('hidden')}}\napi('/api/state').then(showPanel).catch(()=>{});\n</script></body></html>";
app.get("/", (req, res) => res.type("html").send(INDEX_HTML));

let botProcess = null;
let botStatus = "stopped";
let botLogs = [];
let botStarting = false;

function log(message) {
  const line = `[${new Date().toLocaleTimeString()}] ${String(message).replace(/\x1b\[[0-9;]*m/g, "")}`;
  botLogs.push(line);
  if (botLogs.length > 500) botLogs.shift();
  io.to("panel").emit("log", line);
}
function setStatus(status) {
  botStatus = status;
  io.to("panel").emit("status", status);
}
function requireAuth(req, res, next) {
  if (req.session && req.session.authenticated) return next();
  res.status(401).json({ error: "Сначала войдите в панель." });
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD, files: 40 }
});

app.post("/api/login", (req, res) => {
  const password = req.body && req.body.password;
  if (typeof password !== "string" || password !== PASSWORD) {
    return res.status(401).json({ error: "Неверный пароль." });
  }
  req.session.authenticated = true;
  res.json({ ok: true });
});
app.post("/api/logout", requireAuth, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
app.get("/api/state", requireAuth, (req, res) => {
  res.json({ status: botStatus, logs: botLogs });
});

function safeName(name) {
  const normalized = String(name || "").replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || normalized.split("/").some(p => p === ".." || p === "")) {
    throw new Error("В архиве найден небезопасный путь.");
  }
  return normalized;
}
async function clearBotFolder() {
  await fs.promises.rm(BOT_DIR, { recursive: true, force: true });
  await fs.promises.mkdir(BOT_DIR, { recursive: true });
}
async function extractZip(buffer) {
  await clearBotFolder();
  const directory = await unzipper.Open.buffer(buffer);
  let extracted = 0;
  for (const entry of directory.files) {
    if (entry.type !== "File") continue;
    const rel = safeName(entry.path);
    const target = path.resolve(BOT_DIR, rel);
    if (!target.startsWith(path.resolve(BOT_DIR) + path.sep)) throw new Error("Недопустимый путь в ZIP.");
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await new Promise((resolve, reject) => {
      entry.stream().pipe(fs.createWriteStream(target))
        .on("finish", resolve).on("error", reject);
    });
    extracted++;
  }
  if (!extracted) throw new Error("ZIP пустой.");
}
async function saveSeparateFiles(files) {
  await clearBotFolder();
  for (const file of files) {
    const name = safeName(file.originalname);
    const target = path.resolve(BOT_DIR, name);
    if (!target.startsWith(path.resolve(BOT_DIR) + path.sep)) throw new Error("Недопустимое имя файла.");
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, file.buffer);
  }
}
function findPackageRoot(dir) {
  if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  const children = fs.readdirSync(dir, { withFileTypes: true }).filter(x => x.isDirectory() && !x.name.startsWith("."));
  if (children.length === 1) {
    const nested = path.join(dir, children[0].name);
    if (fs.existsSync(path.join(nested, "package.json"))) return nested;
  }
  return dir;
}
async function startBot() {
  if (botProcess || botStarting) throw new Error("Бот уже запущен или запускается.");
  botStarting = true;
  try {
    const root = findPackageRoot(BOT_DIR);
    const packagePath = path.join(root, "package.json");
    if (!fs.existsSync(packagePath)) throw new Error("Не найден package.json. Загрузи Node.js-проект с package.json.");
    const pkg = JSON.parse(await fs.promises.readFile(packagePath, "utf8"));
    const entry = ["bot.js", "index.js", "server.js", "main.js"].find(f => fs.existsSync(path.join(root, f)));
    if (!pkg.scripts?.start && !entry) throw new Error("Не найден scripts.start и файл bot.js/index.js/server.js/main.js.");

    setStatus("installing");
    log("Устанавливаю зависимости...");
    const install = spawn("npm", ["install", "--omit=dev", "--no-audit", "--no-fund"], { cwd: root, env: process.env });
    await new Promise((resolve, reject) => {
      install.stdout.on("data", d => log(d.toString().trim()));
      install.stderr.on("data", d => log(d.toString().trim()));
      install.on("error", reject);
      install.on("close", code => code === 0 ? resolve() : reject(new Error(`npm install завершился с кодом ${code}`)));
    });

    log("Запускаю WhatsApp-бота...");
    const command = pkg.scripts?.start ? ["run", "start"] : [entry];
    botProcess = spawn("npm", command, {
      cwd: root,
      env: { ...process.env, PORT: process.env.BOT_PORT || "3001" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    botProcess.stdout.on("data", d => log(d.toString().trimEnd()));
    botProcess.stderr.on("data", d => log(d.toString().trimEnd()));
    botProcess.on("error", err => log(`Ошибка запуска: ${err.message}`));
    botProcess.on("close", code => {
      botProcess = null;
      botStarting = false;
      setStatus("stopped");
      log(`Процесс бота завершился. Код: ${code}`);
    });
    setStatus("running");
    log("Процесс бота запущен. Ищи QR/код подключения в логах ниже.");
  } catch (err) {
    botStarting = false;
    setStatus("error");
    log(`ОШИБКА: ${err.message}`);
    throw err;
  } finally {
    botStarting = false;
  }
}
app.post("/api/upload", requireAuth, upload.fields([{ name: "zip", maxCount: 1 }, { name: "files", maxCount: 40 }]), async (req, res) => {
  try {
    if (botProcess || botStarting) return res.status(409).json({ error: "Сначала останови текущего бота." });
    const zip = req.files?.zip?.[0];
    const files = req.files?.files || [];
    if (zip) {
      if (!zip.originalname.toLowerCase().endsWith(".zip")) return res.status(400).json({ error: "Нужен ZIP-архив." });
      await extractZip(zip.buffer);
    } else if (files.length) {
      await saveSeparateFiles(files);
    } else {
      return res.status(400).json({ error: "Выбери ZIP или файлы бота." });
    }
    log("Файлы бота загружены.");
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post("/api/start", requireAuth, async (req, res) => {
  try { await startBot(); res.json({ ok: true }); }
  catch (err) { res.status(400).json({ error: err.message }); }
});
app.post("/api/stop", requireAuth, (req, res) => {
  if (!botProcess) return res.json({ ok: true });
  const p = botProcess;
  botProcess = null;
  p.kill("SIGTERM");
  setStatus("stopped");
  log("Бот остановлен.");
  res.json({ ok: true });
});
app.post("/api/restart", requireAuth, async (req, res) => {
  if (botProcess) { botProcess.kill("SIGTERM"); botProcess = null; }
  setStatus("stopped");
  try { await startBot(); res.json({ ok: true }); }
  catch (err) { res.status(400).json({ error: err.message }); }
});

io.on("connection", socket => {
  if (!socket.request.session?.authenticated) return socket.disconnect(true);
  socket.join("panel");
  socket.emit("history", botLogs);
  socket.emit("status", botStatus);
});

server.listen(PORT, "0.0.0.0", () => console.log(`TFP Hosting listening on ${PORT}`));
