const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const port = 5000;
const file = path.join(__dirname, "data.json");

let targets = [];
let checks = [];

if (fs.existsSync(file)) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    targets = data.targets || [];
    checks = data.checks || [];
}

function saveData() {
    fs.writeFileSync(file, JSON.stringify({ targets, checks }, null, 2));
}

function send(res, code, data, type = "application/json") {
    res.writeHead(code, { "Content-Type": type });
    res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
}

function ping(host, callback) {
    let args = process.platform === "win32"
        ? ["-n", "1", "-w", "2000", host]
        : ["-c", "1", "-W", "2", host];

    const start = Date.now();

    execFile("ping", args, { timeout: 3500 }, function (error) {
        callback(!error, error ? null : Date.now() - start);
    });
}

function checkTarget(target) {
    ping(target.host, function (online, time) {
        checks.push({
            id: target.id,
            date: new Date().toISOString(),
            online: online,
            time: time
        });

        const limit = Date.now() - 24 * 60 * 60 * 1000;
        checks = checks.filter(function (item) {
            return new Date(item.date).getTime() > limit;
        });

        target.online = online;
        target.time = time;
        target.lastCheck = new Date().toISOString();
        saveData();
    });
}

function getTargets() {
    return targets.map(function (target) {
        const history = checks.filter(function (item) {
            return item.id === target.id;
        });
        const onlineCount = history.filter(function (item) {
            return item.online;
        }).length;

        let percent = 0;

if (history.length > 0) {
    percent = Math.round(onlineCount / history.length * 100);
}

return {
    id: target.id,
    host: target.host,
    online: target.online,
    time: target.time,
    history: history,
    percent: percent
};
    });
}

const server = http.createServer(function (req, res) {
    if (req.method === "GET" && req.url === "/") {
        const html = fs.readFileSync(path.join(__dirname, "public", "index.html"));
        send(res, 200, html, "text/html; charset=utf-8");
        return;
    }

    if (req.method === "GET" && req.url === "/targets") {
        send(res, 200, getTargets());
        return;
    }

    if (req.method === "POST" && req.url === "/targets") {
        let body = "";

        req.on("data", function (part) {
            body += part;
        });

        req.on("end", function () {
            let host;

            try {
                host = JSON.parse(body).host.trim();
            } catch {
                send(res, 400, { error: "Невалиден адрес." });
                return;
            }

            if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) {
                send(res, 400, { error: "Въведете валиден IP адрес или домейн." });
                return;
            }

            if (targets.some(function (target) { return target.host === host; })) {
                send(res, 400, { error: "Този адрес вече е добавен." });
                return;
            }

            const target = {
                id: Date.now().toString(),
                host: host,
                online: null,
                time: null
            };

            targets.push(target);
            saveData();
            checkTarget(target);
            send(res, 200, { ok: true });
        });

        return;
    }

    if (req.method === "DELETE" && req.url.startsWith("/targets/")) {
        const id = req.url.split("/")[2];
        targets = targets.filter(function (target) { return target.id !== id; });
        checks = checks.filter(function (item) { return item.id !== id; });
        saveData();
        send(res, 200, { ok: true });
        return;
    }

    send(res, 404, { error: "Not found" });
});

server.listen(port, function () {
    console.log("Приложението работи на http://localhost:" + port);

    setInterval(function () {
        targets.forEach(function (target) {
            checkTarget(target);
        });
    }, 60000);
});
