// Starts Stremio's streaming server (server.js, next to this file) inside the app
"use strict";
const net = require("net");
const path = require("path");

// only this device may reach the server: it has no password. Its usual ports (11470 to 11474) belong to Stremio's own app
const first = Number(process.env.ENHANCED_PORT);
const own = (port) => (port >= 11470 && port <= 11474 ? port - 11470 + first : port);
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
    const done = args.find((a) => typeof a === "function");
    if (args[0] !== null && typeof args[0] === "object") {
        return listen.call(this, { ...args[0], port: own(Number(args[0].port) || 0), host: "127.0.0.1" }, done);
    }
    if (args[0] === undefined || typeof args[0] === "function" || /^\d+$/.test(String(args[0]))) {
        return listen.call(this, { port: own(Number(args[0]) || 0), host: "127.0.0.1" }, done);
    }
    return listen.apply(this, args);
};

// a log with the time, and without what Stremio asks every few seconds
const { format } = require("util");
const NOISE = /^-> (OPTIONS|HEAD|GET \/(settings|casting|network-info|device-info|heartbeat|LINUX\/downloader\S*|\S*stats\.json))\b|^enginefs: 404 Cannot parse path/;
let last = "";
for (const level of ["log", "info", "warn", "error"]) {
    const write = console[level].bind(console);
    console[level] = (...args) => {
        const text = format(...args).trim();
        if (!text || text === last || NOISE.test(text)) return;
        last = text;
        write(`${new Date().toTimeString().slice(0, 8)} ${text}`);
    };
}

// a broken peer or stream shouldn't take the server down
process.on("uncaughtException", (e) => console.error("uncaught:", e && e.stack));
process.on("unhandledRejection", (e) => console.error("unhandled:", e && e.stack));

require(path.join(__dirname, "server.js"));
